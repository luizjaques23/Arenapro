import LZString from 'lz-string';
import { upgradeLegacyOpen12TeamTournament } from '../engine/tournamentEngine';
import type { Tournament } from '../types/tournament';
import { getFirebaseDatabaseUrl, isFirebaseConfigured } from './firebaseConfig';
import { getStoredTournamentPinHash } from './pinAuth';
import {
  isTournamentExpired,
  loadDeletedTournamentIds,
  loadTournaments,
  markTournamentDeleted,
  TOURNAMENT_EXPIRATION_MS,
} from './storage';
import { isSupabaseConfigured, supabaseConfig } from './supabaseConfig';

const CHANNEL_NAME = 'arenapro_live_sync_v1';
const GLOBAL_DISCOVERY_TOPIC = 'arenapro_global_tournaments_v1';
const RELAY_BASE_URL = 'https://ntfy.sh';
const purgedRemoteIds = new Set<string>();

export interface PublicRouteParams {
  tournamentId: string;
  token: string | null;
}

export function parsePublicRouteFromLocation(): PublicRouteParams | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const queryId =
    params.get('compartilhar') || params.get('torneio') || params.get('acompanhar');
  const token = params.get('token');

  if (queryId && queryId.trim()) {
    return { tournamentId: queryId.trim(), token };
  }

  const match = window.location.pathname.match(/\/acompanhar\/([^/]+)/);
  if (match && match[1]) {
    return { tournamentId: decodeURIComponent(match[1]), token };
  }

  return null;
}

function stripSensitiveFields(tournament: Tournament): Tournament {
  const sanitized = { ...tournament };
  delete sanitized.pinHash;
  return sanitized;
}

function normalizeTournamentData(raw: Tournament | null | undefined): Tournament | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;

  const normalizeMatches = (
    matches:
      | (Tournament['bracket'] extends undefined
        ? never
        : NonNullable<Tournament['bracket']>['winnersRounds'][number]['matches'])
      | undefined,
  ) =>
    (Array.isArray(matches) ? matches : []).map((m) => ({
      ...m,
      teamAId: m.teamAId ?? null,
      teamBId: m.teamBId ?? null,
      sets: Array.isArray(m.sets) ? m.sets : [],
      events: Array.isArray(m.events) ? m.events : [],
    }));

  const normalizeRounds = (
    rounds: NonNullable<Tournament['bracket']>['winnersRounds'] | undefined,
  ) =>
    (Array.isArray(rounds) ? rounds : []).map((r) => ({
      ...r,
      matches: normalizeMatches(r.matches),
    }));

  const normalized: Tournament = {
    ...raw,
    sport: {
      ...raw.sport,
      extraStatsEnabled: Array.isArray(raw.sport?.extraStatsEnabled)
        ? raw.sport.extraStatsEnabled
        : [],
    },
    teams: (Array.isArray(raw.teams) ? raw.teams : []).map((t) => ({
      ...t,
      players: Array.isArray(t.players) ? t.players : [],
    })),
    bracket: raw.bracket
      ? {
        ...raw.bracket,
        winnersRounds: normalizeRounds(raw.bracket.winnersRounds),
        losersRounds: normalizeRounds(raw.bracket.losersRounds),
        finalsRounds: normalizeRounds(raw.bracket.finalsRounds),
        losersAdvancingPool: Array.isArray(raw.bracket.losersAdvancingPool)
          ? raw.bracket.losersAdvancingPool
          : [],
        losersStagingPool: Array.isArray(raw.bracket.losersStagingPool)
          ? raw.bracket.losersStagingPool
          : [],
        byeHistoryTeamIds: Array.isArray(raw.bracket.byeHistoryTeamIds)
          ? raw.bracket.byeHistoryTeamIds
          : [],
        eliminated: Array.isArray(raw.bracket.eliminated) ? raw.bracket.eliminated : [],
      }
      : undefined,
    kingOfCourt: raw.kingOfCourt
      ? {
        ...raw.kingOfCourt,
        courtTeamAId: raw.kingOfCourt.courtTeamAId ?? null,
        courtTeamBId: raw.kingOfCourt.courtTeamBId ?? null,
        currentMatchId: raw.kingOfCourt.currentMatchId ?? null,
        currentKingTeamId: raw.kingOfCourt.currentKingTeamId ?? null,
        queue: Array.isArray(raw.kingOfCourt.queue) ? raw.kingOfCourt.queue : [],
        matches: normalizeMatches(raw.kingOfCourt.matches),
        bestStreakByTeam: raw.kingOfCourt.bestStreakByTeam ?? {},
      }
      : undefined,
  };

  return stripSensitiveFields(normalized);
}

export function encodeSnapshot(tournament: Tournament): string {
  try {
    const json = JSON.stringify(stripSensitiveFields(tournament));
    return LZString.compressToEncodedURIComponent(json);
  } catch {
    return '';
  }
}

export function decodeCompressedSnapshot(raw: string): Tournament | null {
  if (!raw) return null;
  try {
    const decompressed = LZString.decompressFromEncodedURIComponent(raw);
    if (decompressed) {
      return normalizeTournamentData(JSON.parse(decompressed) as Tournament);
    }

    const base64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return normalizeTournamentData(JSON.parse(json) as Tournament);
  } catch {
    return null;
  }
}

export function decodeSnapshotFromHash(rawHash?: string): Tournament | null {
  try {
    let raw = '';
    const hash = rawHash ?? (typeof window !== 'undefined' ? window.location.hash : '');
    if (hash) {
      const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
      raw = hashParams.get('d') || hashParams.get('s') || '';
    }
    if (!raw && typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      raw = searchParams.get('d') || searchParams.get('s') || '';
    }
    if (!raw) return null;
    return decodeCompressedSnapshot(raw);
  } catch {
    return null;
  }
}

export function buildShareTournamentUrl(
  tournament: Tournament,
  baseOrigin?: string,
): string {
  const origin =
    baseOrigin ??
    (typeof window !== 'undefined' ? window.location.href : 'https://arenapro.local/');
  const url = new URL(origin);
  const cleanedPath = url.pathname.replace(/\/acompanhar\/[^/]+\/?$/, '/');
  url.pathname = cleanedPath || '/';
  url.search = '';
  url.hash = '';
  url.searchParams.set('compartilhar', tournament.id);
  if (tournament.publicToken) {
    url.searchParams.set('token', tournament.publicToken);
  }

  const snap = encodeSnapshot(tournament);
  if (snap) {
    url.hash = `d=${snap}`;
  }
  return url.toString();
}

export function buildPublicWatchUrl(tournament: Tournament, baseOrigin?: string): string {
  const origin =
    baseOrigin ??
    (typeof window !== 'undefined' ? window.location.href : 'https://arenapro.local/');
  const url = new URL(origin);
  const cleanedPath = url.pathname.replace(/\/acompanhar\/[^/]+\/?$/, '/');
  url.pathname = cleanedPath || '/';
  url.search = '';
  url.hash = '';
  url.searchParams.set('torneio', tournament.id);
  if (tournament.publicToken) {
    url.searchParams.set('token', tournament.publicToken);
  }

  const snap = encodeSnapshot(tournament);
  if (snap) {
    url.hash = `d=${snap}`;
  }
  return url.toString();
}

function getRelayTopic(tournamentId: string): string {
  const safeId = tournamentId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `arenapro_t_${safeId}`;
}

function getFirebaseTournamentEndpoint(tournamentId: string): string | null {
  const baseUrl = getFirebaseDatabaseUrl();
  if (!baseUrl) return null;
  const safeId = encodeURIComponent(tournamentId.replace(/[.#$[\]/]/g, '_'));
  return `${baseUrl}/tournaments/${safeId}.json`;
}

export async function purgeExpiredTournamentFromSync(
  tournamentId: string,
): Promise<void> {
  if (!tournamentId || purgedRemoteIds.has(tournamentId)) return;
  purgedRemoteIds.add(tournamentId);

  if (isSupabaseConfigured()) {
    const baseUrl = supabaseConfig.url.replace(/\/+$/, '');
    try {
      await fetch(
        `${baseUrl}/rest/v1/tournaments?id=eq.${encodeURIComponent(tournamentId)}`,
        {
          method: 'DELETE',
          headers: {
            apikey: supabaseConfig.anonKey,
            Authorization: `Bearer ${supabaseConfig.anonKey}`,
          },
        },
      );
    } catch {
      // Ignora falhas temporárias de rede
    }
  }

  if (isFirebaseConfigured()) {
    const fbEndpoint = getFirebaseTournamentEndpoint(tournamentId);
    if (fbEndpoint) {
      try {
        await fetch(fbEndpoint, { method: 'DELETE' });
      } catch {
        // Ignora
      }
    }
  }
}

export async function publishTournamentLive(tournament: Tournament): Promise<void> {
  if (isTournamentExpired(tournament)) {
    void purgeExpiredTournamentFromSync(tournament.id);
    return;
  }

  const isFinished =
    tournament.status === 'finished' || tournament.publicStatus === 'encerrado';
  const resolvedPinHash =
    tournament.pinHash && tournament.pinHash !== '__REMOTE_LOCKED__'
      ? tournament.pinHash
      : getStoredTournamentPinHash(tournament.id) ?? undefined;

  const publicTournament: Tournament = stripSensitiveFields({
    ...tournament,
    publicStatus: isFinished ? 'encerrado' : 'ativo',
  });

  // Para listagem protegida entre dispositivos, preserva apenas o hash da senha (nunca a senha em texto)
  const syncRecord: Tournament = {
    ...publicTournament,
    ...(resolvedPinHash ? { pinHash: resolvedPinHash } : {}),
  };

  // 1. Broadcast local para abas no mesmo aparelho
  if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'TOURNAMENT_SYNC', tournament: publicTournament });
      ch.close();
    } catch {
      // Ignore
    }
  }

  // 2. Se o banco SQL (Supabase) estiver configurado, salva na tabela public.tournaments
  if (isSupabaseConfigured()) {
    try {
      const baseUrl = supabaseConfig.url.replace(/\/+$/, '');
      await fetch(`${baseUrl}/rest/v1/tournaments?on_conflict=id`, {
        method: 'POST',
        headers: {
          apikey: supabaseConfig.anonKey,
          Authorization: `Bearer ${supabaseConfig.anonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          id: tournament.id,
          public_token: tournament.publicToken ?? null,
          public_status: publicTournament.publicStatus,
          data: syncRecord,
          updated_at: new Date().toISOString(),
        }),
      });
    } catch {
      // Ignora falhas temporárias de rede
    }
  }

  // 3. Se o Firebase Realtime Database estiver configurado, salva no endpoint REST
  if (isFirebaseConfigured()) {
    const fbEndpoint = getFirebaseTournamentEndpoint(tournament.id);
    if (fbEndpoint) {
      try {
        await fetch(fbEndpoint, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(syncRecord),
        });
      } catch {
        // Ignora
      }
    }
  }

  // 4. Sempre envia também ao relay público leve para garantir sincronização entre celulares
  try {
    const topic = getRelayTopic(tournament.id);
    const compressed = encodeSnapshot(publicTournament);
    if (compressed) {
      await fetch(`${RELAY_BASE_URL}/${topic}`, {
        method: 'POST',
        body: JSON.stringify({
          z: compressed,
          ts: publicTournament.updatedAt ?? Date.now(),
        }),
        headers: {
          Title: 'ArenaPro Live Update',
          Priority: 'default',
        },
      });
    }
  } catch {
    // Ignora
  }

  // 5. Publica resumo no canal global de descoberta entre dispositivos (com hash da senha para bloqueio)
  try {
    const globalSummary: Tournament = {
      id: syncRecord.id,
      publicToken: syncRecord.publicToken,
      publicStatus: syncRecord.publicStatus,
      pinHash: syncRecord.pinHash,
      name: syncRecord.name,
      sport: syncRecord.sport,
      format: syncRecord.format,
      targetTeamsCount: syncRecord.targetTeamsCount,
      teams: syncRecord.teams,
      status: syncRecord.status,
      createdAt: syncRecord.createdAt,
      updatedAt: syncRecord.updatedAt,
      finishedAt: syncRecord.finishedAt,
      ...(syncRecord.importedAt ? { importedAt: syncRecord.importedAt } : {}),
      championId: syncRecord.championId,
      runnerUpId: syncRecord.runnerUpId,
      thirdPlaceId: syncRecord.thirdPlaceId,
      fourthPlaceId: syncRecord.fourthPlaceId,
      bracket: syncRecord.bracket,
      kingOfCourt: syncRecord.kingOfCourt,
    };
    const compressedGlobal = LZString.compressToEncodedURIComponent(
      JSON.stringify(globalSummary),
    );
    if (compressedGlobal) {
      await fetch(`${RELAY_BASE_URL}/${GLOBAL_DISCOVERY_TOPIC}`, {
        method: 'POST',
        body: JSON.stringify({ g: compressedGlobal, id: syncRecord.id }),
        headers: {
          Title: 'ArenaPro Directory',
          Priority: 'low',
        },
      });
    }
  } catch {
    // Ignora
  }
}

export async function deleteTournamentFromSync(tournament: Tournament): Promise<void> {
  markTournamentDeleted(tournament.id);

  if (isSupabaseConfigured()) {
    const baseUrl = supabaseConfig.url.replace(/\/+$/, '');
    let deletedInSupabase = false;
    try {
      const delRes = await fetch(
        `${baseUrl}/rest/v1/tournaments?id=eq.${encodeURIComponent(tournament.id)}`,
        {
          method: 'DELETE',
          headers: {
            apikey: supabaseConfig.anonKey,
            Authorization: `Bearer ${supabaseConfig.anonKey}`,
          },
        },
      );
      deletedInSupabase = delRes.ok;
    } catch {
      // Ignora
    }

    // Apenas se o DELETE falhar (ex.: RLS bloqueando DELETE), marca como excluído via UPSERT
    if (!deletedInSupabase) {
      try {
        await fetch(`${baseUrl}/rest/v1/tournaments?on_conflict=id`, {
          method: 'POST',
          headers: {
            apikey: supabaseConfig.anonKey,
            Authorization: `Bearer ${supabaseConfig.anonKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify({
            id: tournament.id,
            public_token: tournament.publicToken ?? null,
            public_status: 'encerrado',
            data: {
              ...stripSensitiveFields(tournament),
              deletedAt: Date.now(),
            },
            updated_at: new Date().toISOString(),
          }),
        });
      } catch {
        // Ignora
      }
    }
  }

  if (isFirebaseConfigured()) {
    const fbEndpoint = getFirebaseTournamentEndpoint(tournament.id);
    if (fbEndpoint) {
      try {
        await fetch(fbEndpoint, { method: 'DELETE' });
      } catch {
        // Ignora
      }
    }
  }

  try {
    await fetch(`${RELAY_BASE_URL}/${GLOBAL_DISCOVERY_TOPIC}`, {
      method: 'POST',
      body: JSON.stringify({ deletedId: tournament.id, deletedAt: Date.now() }),
      headers: {
        Title: 'ArenaPro Delete',
        Priority: 'low',
      },
    });
  } catch {
    // Ignora
  }
}

function normalizeSyncedDirectoryTournament(
  raw: (Tournament & { deletedAt?: number }) | null | undefined,
): Tournament | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  if (raw.deletedAt) return null;
  const normalized = normalizeTournamentData(raw);
  if (!normalized) return null;
  // Preserva pinHash se existir no registro remoto; se ausente, marca proteção remota
  const preservedPinHash =
    typeof raw.pinHash === 'string' && raw.pinHash.trim()
      ? raw.pinHash
      : '__REMOTE_LOCKED__';
  return {
    ...normalized,
    pinHash: preservedPinHash,
  };
}

export async function purgeExpiredTournamentFromRemote(
  tournament: Tournament,
): Promise<void> {
  markTournamentDeleted(tournament.id);
  if (purgedRemoteIds.has(tournament.id)) return;
  purgedRemoteIds.add(tournament.id);
  void purgeExpiredTournamentFromSync(tournament.id);

  if (isSupabaseConfigured()) {
    const baseUrl = supabaseConfig.url.replace(/\/+$/, '');
    let deletedInSupabase = false;
    try {
      const delRes = await fetch(
        `${baseUrl}/rest/v1/tournaments?id=eq.${encodeURIComponent(tournament.id)}`,
        {
          method: 'DELETE',
          headers: {
            apikey: supabaseConfig.anonKey,
            Authorization: `Bearer ${supabaseConfig.anonKey}`,
            Prefer: 'return=minimal',
          },
        },
      );
      deletedInSupabase = delRes.ok;
    } catch {
      // Ignora falhas temporárias de rede
    }

    if (!deletedInSupabase) {
      const originalTs =
        tournament.finishedAt ?? tournament.updatedAt ?? tournament.createdAt ?? Date.now();
      try {
        await fetch(`${baseUrl}/rest/v1/tournaments?on_conflict=id`, {
          method: 'POST',
          headers: {
            apikey: supabaseConfig.anonKey,
            Authorization: `Bearer ${supabaseConfig.anonKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify({
            id: tournament.id,
            public_token: tournament.publicToken ?? null,
            public_status: 'encerrado',
            data: {
              ...stripSensitiveFields(tournament),
              deletedAt: Date.now(),
            },
            updated_at: new Date(originalTs).toISOString(),
          }),
        });
      } catch {
        // Ignora falhas temporárias de rede
      }
    }
  }
}

export async function fetchGlobalCreatedTournaments(): Promise<{
  tournaments: Tournament[];
  deletedIds: Set<string>;
}> {
  const deletedIds = loadDeletedTournamentIds();
  const byId = new Map<string, Tournament>();
  const expiredToPurge = new Map<string, Tournament>();

  const consider = (
    raw: (Tournament & { deletedAt?: number }) | null | undefined,
    fallbackUpdatedAtIso?: string,
    fromSupabase = false,
  ) => {
    if (!raw || !raw.id) return;
    if (raw.deletedAt) {
      deletedIds.add(raw.id);
      byId.delete(raw.id);
      if (Date.now() - raw.deletedAt >= TOURNAMENT_EXPIRATION_MS) {
        void purgeExpiredTournamentFromSync(raw.id);
      }
      return;
    }
    if (deletedIds.has(raw.id)) return;

    const fallbackTs = fallbackUpdatedAtIso ? Date.parse(fallbackUpdatedAtIso) : NaN;
    const enrichedRaw: Tournament & { deletedAt?: number } =
      typeof raw.createdAt !== 'number' && !Number.isNaN(fallbackTs)
        ? { ...raw, createdAt: fallbackTs }
        : raw;

    const item = normalizeSyncedDirectoryTournament(enrichedRaw);
    if (!item) return;
    if (isTournamentExpired(item)) {
      deletedIds.add(item.id);
      byId.delete(item.id);
      if (fromSupabase) {
        expiredToPurge.set(item.id, item);
      } else {
        void purgeExpiredTournamentFromSync(item.id);
      }
      return;
    }
    const upgradedRes = upgradeLegacyOpen12TeamTournament(item);
    const readyItem = upgradedRes.tournament;
    if (upgradedRes.upgraded) {
      void publishTournamentLive(readyItem);
    }
    const prev = byId.get(readyItem.id);
    if (!prev || (readyItem.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
      byId.set(readyItem.id, readyItem);
    }
  };

  if (isSupabaseConfigured()) {
    try {
      const baseUrl = supabaseConfig.url.replace(/\/+$/, '');
      const res = await fetch(
        `${baseUrl}/rest/v1/tournaments?select=id,data,updated_at&data->>deletedAt=is.null&order=updated_at.desc&limit=200`,
        {
          headers: {
            apikey: supabaseConfig.anonKey,
            Authorization: `Bearer ${supabaseConfig.anonKey}`,
          },
          cache: 'no-store',
        },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<{
          id: string;
          data?: Tournament & { deletedAt?: number };
          updated_at?: string;
        }>;
        for (const row of rows) {
          consider(row?.data, row?.updated_at, true);
        }
      }
    } catch {
      // Ignora erro de rede
    }
  }

  if (expiredToPurge.size > 0) {
    for (const expiredItem of expiredToPurge.values()) {
      void purgeExpiredTournamentFromRemote(expiredItem);
    }
  }

  try {
    const res = await fetch(`${RELAY_BASE_URL}/${GLOBAL_DISCOVERY_TOPIC}/json?poll=1`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const text = await res.text();
      const lines = text.trim().split('\n').filter(Boolean);
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line) as {
            message?: string;
            attachment?: { url?: string };
          };
          let payload: { g?: string; deletedId?: string } | null = null;
          if (parsed?.attachment?.url) {
            const attRes = await fetch(parsed.attachment.url, { cache: 'no-store' });
            if (attRes.ok) {
              payload = (await attRes.json()) as { g?: string; deletedId?: string };
            }
          } else if (parsed?.message) {
            payload = JSON.parse(parsed.message) as { g?: string; deletedId?: string };
          }
          if (payload?.deletedId) {
            deletedIds.add(payload.deletedId);
            byId.delete(payload.deletedId);
          } else if (payload?.g) {
            const json = LZString.decompressFromEncodedURIComponent(payload.g);
            if (json) {
              consider(JSON.parse(json) as Tournament & { deletedAt?: number });
            }
          }
        } catch {
          // Ignora linha inválida
        }
      }
    }
  } catch {
    // Ignora erro de rede
  }

  return {
    tournaments: Array.from(byId.values()),
    deletedIds,
  };
}

export function broadcastTournamentUpdate(tournament: Tournament): void {
  void publishTournamentLive(tournament);
}

export function readPublicTournamentFromStorage(
  tournamentId: string,
  token: string | null,
): Tournament | null {
  const list = loadTournaments();
  const found = list.find((t) => t.id === tournamentId);
  if (!found) return null;
  if (token && found.publicToken && found.publicToken !== token) return null;
  return stripSensitiveFields(found);
}

async function extractRelayTournament(rawEventData: string): Promise<Tournament | null> {
  try {
    const parsed = JSON.parse(rawEventData) as {
      message?: unknown;
      attachment?: { url?: string };
    };

    // ntfy.sh converte mensagens maiores que 4KB em attachment JSON
    if (parsed?.attachment?.url) {
      try {
        const attRes = await fetch(parsed.attachment.url, { cache: 'no-store' });
        if (attRes.ok) {
          const attMsg = (await attRes.json()) as {
            z?: string;
            tournament?: Tournament;
          };
          if (attMsg && typeof attMsg.z === 'string') {
            return decodeCompressedSnapshot(attMsg.z);
          }
          if (attMsg?.tournament) return attMsg.tournament;
          return attMsg as unknown as Tournament;
        }
      } catch {
        // Fallback to message parsing
      }
    }

    const rawMessage = parsed?.message;
    if (!rawMessage) return null;
    const msg =
      typeof rawMessage === 'string'
        ? (JSON.parse(rawMessage) as { z?: string; tournament?: Tournament })
        : (rawMessage as { z?: string; tournament?: Tournament });
    if (msg && typeof msg.z === 'string') {
      return decodeCompressedSnapshot(msg.z);
    }
    return (msg?.tournament ?? msg) as Tournament;
  } catch {
    return null;
  }
}

export function subscribePublicTournament(
  tournamentId: string,
  token: string | null,
  onUpdate: (tournament: Tournament | null) => void,
): () => void {
  let cancelled = false;
  let bestTournament: Tournament | null = null;

  const validateTournament = (
    t: (Tournament & { deletedAt?: number }) | null,
  ): Tournament | null => {
    if (!t || typeof t !== 'object') return null;
    if (t.deletedAt) return null;
    const normalized = normalizeTournamentData(t);
    if (!normalized) return null;
    if (normalized.id !== tournamentId) return null;
    if (token && normalized.publicToken && normalized.publicToken !== token) return null;
    if (isTournamentExpired(normalized)) {
      void purgeExpiredTournamentFromSync(normalized.id);
      return null;
    }
    return normalized;
  };

  const applyCandidate = (
    candidate: (Tournament & { deletedAt?: number }) | null,
  ): boolean => {
    if (cancelled) return false;
    if (candidate && candidate.id === tournamentId && candidate.deletedAt) {
      if (bestTournament) {
        bestTournament = null;
        onUpdate(null);
      }
      return false;
    }
    const valid = validateTournament(candidate);
    if (!valid) return false;

    if (
      !bestTournament ||
      (valid.updatedAt ?? 0) >= (bestTournament.updatedAt ?? 0) ||
      (valid.status === 'finished' && bestTournament.status !== 'finished')
    ) {
      bestTournament = valid;
      onUpdate(valid);
      return true;
    }
    return false;
  };

  // 1. Carrega imediatamente do snapshot da URL e do localStorage local
  applyCandidate(decodeSnapshotFromHash());
  applyCandidate(readPublicTournamentFromStorage(tournamentId, token));

  // 2. Busca no banco SQL (Supabase) se estiver configurado
  const pollSupabase = async () => {
    if (!isSupabaseConfigured()) return;
    try {
      const baseUrl = supabaseConfig.url.replace(/\/+$/, '');
      const res = await fetch(
        `${baseUrl}/rest/v1/tournaments?id=eq.${encodeURIComponent(tournamentId)}&select=id,public_token,public_status,data`,
        {
          headers: {
            apikey: supabaseConfig.anonKey,
            Authorization: `Bearer ${supabaseConfig.anonKey}`,
          },
          cache: 'no-store',
        },
      );
      if (cancelled || !res.ok) return;
      const rows = (await res.json()) as Array<{ data?: Tournament }>;
      if (rows?.[0]?.data) {
        applyCandidate(rows[0].data);
      }
    } catch {
      // Ignora erro de rede temporário
    }
  };

  // 3. Busca no Firebase se estiver configurado
  const fbEndpoint = getFirebaseTournamentEndpoint(tournamentId);
  const pollFirebase = async () => {
    if (!fbEndpoint) return;
    try {
      const res = await fetch(fbEndpoint, { cache: 'no-store' });
      if (cancelled || !res.ok) return;
      const data = (await res.json()) as Tournament | null;
      if (data) applyCandidate(data);
    } catch {
      // Ignora
    }
  };

  // 4. Busca no relay público de alta velocidade
  const topic = getRelayTopic(tournamentId);
  const pollRelay = async () => {
    try {
      const res = await fetch(`${RELAY_BASE_URL}/${topic}/json?poll=1`, {
        cache: 'no-store',
      });
      if (cancelled || !res.ok) return;
      const text = await res.text();
      const lines = text.trim().split('\n').filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const remoteTournament = await extractRelayTournament(lines[i]);
        if (applyCandidate(remoteTournament)) return;
      }
    } catch {
      // Ignora
    }
  };

  // Aguarda todas as fontes iniciais antes de concluir que o torneio não foi encontrado
  void Promise.allSettled([pollSupabase(), pollFirebase(), pollRelay()]).then(() => {
    if (!cancelled && !bestTournament) {
      onUpdate(null);
    }
  });

  // 5. Streams em tempo real (SSE) do Relay e Firebase
  let relayEventSource: EventSource | null = null;
  if (typeof EventSource !== 'undefined') {
    try {
      relayEventSource = new EventSource(`${RELAY_BASE_URL}/${topic}/sse`);
      relayEventSource.onmessage = (event) => {
        if (cancelled) return;
        void extractRelayTournament(event.data).then((remote) => {
          applyCandidate(remote);
        });
      };
    } catch {
      relayEventSource = null;
    }
  }

  let fbEventSource: EventSource | null = null;
  if (fbEndpoint && typeof EventSource !== 'undefined') {
    try {
      fbEventSource = new EventSource(fbEndpoint);
      fbEventSource.addEventListener('put', (event: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(event.data) as { path?: string; data?: Tournament };
          if (payload?.path === '/' && payload.data) {
            applyCandidate(payload.data);
          } else if (payload?.path && payload.path !== '/') {
            void pollFirebase();
          }
        } catch {
          // Ignora
        }
      });
    } catch {
      fbEventSource = null;
    }
  }

  // 6. BroadcastChannel + Storage event para comunicação local instantânea entre abas
  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (event) => {
        if (cancelled) return;
        const data = event.data as { type?: string; tournament?: Tournament } | undefined;
        if (data?.type === 'TOURNAMENT_SYNC') {
          applyCandidate(data.tournament ?? null);
        }
      };
    } catch {
      ch = null;
    }
  }

  const handleStorageSync = (event: StorageEvent) => {
    if (cancelled) return;
    if (!event.key || event.key === 'arenapro_tournaments_v1') {
      applyCandidate(readPublicTournamentFromStorage(tournamentId, token));
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorageSync);
  }

  // Polling leve a cada 5s para manter atualizado e respeitar expiração de 24h
  const pollTimer =
    typeof window !== 'undefined'
      ? window.setInterval(() => {
        if (!cancelled) {
          if (bestTournament && isTournamentExpired(bestTournament)) {
            void purgeExpiredTournamentFromSync(bestTournament.id);
            bestTournament = null;
            onUpdate(null);
            return;
          }
          void pollSupabase();
          void pollFirebase();
          void pollRelay();
        }
      }, 5000)
      : undefined;

  return () => {
    cancelled = true;
    if (pollTimer !== undefined) window.clearInterval(pollTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorageSync);
    }
    if (relayEventSource) relayEventSource.close();
    if (fbEventSource) fbEventSource.close();
    if (ch) ch.close();
  };
}
