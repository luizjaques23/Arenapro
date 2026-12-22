import { getSportDisplayName } from '../engine/sports';
import { upgradeLegacyOpen12TeamTournament } from '../engine/tournamentEngine';
import type { Tournament } from '../types/tournament';
import { removeTournamentPinData } from './pinAuth';

const TOURNAMENTS_KEY = 'arenapro_tournaments_v1';
const DELETED_TOURNAMENTS_KEY = 'arenapro_deleted_tournaments_v1';
const SETTINGS_KEY = 'arenapro_settings_v1';
export const TOURNAMENT_EXPIRATION_MS = 24 * 60 * 60 * 1000; // 24 horas
export const HISTORY_EXPIRATION_MS = TOURNAMENT_EXPIRATION_MS;

export function loadDeletedTournamentIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_TOURNAMENTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function markTournamentDeleted(tournamentId: string): void {
  if (!tournamentId) return;
  try {
    const set = loadDeletedTournamentIds();
    set.add(tournamentId);
    // Keep last 200 deleted IDs to avoid unbounded growth
    const arr = Array.from(set).slice(-200);
    localStorage.setItem(DELETED_TOURNAMENTS_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage quota errors
  }
}

export interface AppSettings {
  theme: 'light' | 'dark';
  muted: boolean;
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  muted: false,
};

export function getTournamentExpirationAnchor(
  tournament: Tournament,
): number | null {
  if (
    typeof tournament.importedAt === 'number' &&
    !Number.isNaN(tournament.importedAt) &&
    tournament.importedAt > 0
  ) {
    return tournament.importedAt;
  }

  const timestamps = [
    tournament.createdAt,
    tournament.updatedAt,
    tournament.finishedAt,
  ].filter(
    (ts): ts is number => typeof ts === 'number' && !Number.isNaN(ts) && ts > 0,
  );

  if (timestamps.length === 0) {
    return null;
  }

  return Math.min(...timestamps);
}

export function isTournamentExpired(
  tournament: Tournament,
  now = Date.now(),
): boolean {
  // Todos os campeonatos (em cadastro, em andamento ou finalizados) têm duração máxima de 24 horas
  // e desaparecem automaticamente do sistema após esse prazo para evitar acúmulos.
  const referenceTime = getTournamentExpirationAnchor(tournament);
  if (referenceTime === null) {
    return true;
  }
  return now - referenceTime >= TOURNAMENT_EXPIRATION_MS;
}

function normalizeLoadedTournament(raw: unknown): Tournament | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Partial<Tournament>;
  if (!t.id || typeof t.id !== 'string') return null;

  const now = Date.now();
  const validUpdatedAt =
    typeof t.updatedAt === 'number' && !Number.isNaN(t.updatedAt) && t.updatedAt > 0
      ? t.updatedAt
      : null;
  const validFinishedAt =
    typeof t.finishedAt === 'number' && !Number.isNaN(t.finishedAt) && t.finishedAt > 0
      ? t.finishedAt
      : null;
  const validCreatedAt =
    typeof t.createdAt === 'number' && !Number.isNaN(t.createdAt) && t.createdAt > 0
      ? t.createdAt
      : null;

  const fallbackUpdatedAt = validUpdatedAt ?? validFinishedAt ?? validCreatedAt ?? now;
  const fallbackCreatedAt =
    validCreatedAt ??
    (validFinishedAt !== null
      ? Math.min(validFinishedAt, fallbackUpdatedAt)
      : fallbackUpdatedAt);

  return {
    ...(t as Tournament),
    name: typeof t.name === 'string' && t.name.trim() ? t.name : 'Torneio sem nome',
    teams: Array.isArray(t.teams) ? t.teams : [],
    status:
      t.status === 'setup' || t.status === 'in_progress' || t.status === 'finished'
        ? t.status
        : 'setup',
    createdAt: fallbackCreatedAt,
    updatedAt: fallbackUpdatedAt,
  };
}

export function pruneExpiredTournaments(
  tournaments: Tournament[],
  now = Date.now(),
): { active: Tournament[]; removedIds: string[]; expired: Tournament[] } {
  const active: Tournament[] = [];
  const removedIds: string[] = [];
  const expired: Tournament[] = [];

  for (const t of tournaments) {
    if (isTournamentExpired(t, now)) {
      removedIds.push(t.id);
      expired.push(t);
    } else {
      active.push(t);
    }
  }

  return { active, removedIds, expired };
}

export function loadTournaments(): Tournament[] {
  try {
    const raw = localStorage.getItem(TOURNAMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const deletedIds = loadDeletedTournamentIds();
    const normalized = parsed
      .map(normalizeLoadedTournament)
      .filter((t): t is Tournament => t !== null && !deletedIds.has(t.id));

    const { active, removedIds } = pruneExpiredTournaments(normalized);
    let anyUpgraded = false;
    const upgradedActive = active.map((item) => {
      const res = upgradeLegacyOpen12TeamTournament(item);
      if (res.upgraded) anyUpgraded = true;
      return res.tournament;
    });

    if (removedIds.length > 0 || anyUpgraded) {
      for (const id of removedIds) {
        removeTournamentPinData(id);
        markTournamentDeleted(id);
      }
      saveTournaments(upgradedActive);
    }
    return upgradedActive;
  } catch {
    return [];
  }
}

export function saveTournaments(tournaments: Tournament[]): boolean {
  try {
    localStorage.setItem(TOURNAMENTS_KEY, JSON.stringify(tournaments));
    return true;
  } catch {
    return false;
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      muted: Boolean(parsed.muted),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors in restricted webviews
  }
}

export function slugifyFilename(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'torneio'
  );
}

export function formatDateForFilename(timestamp: number): string {
  const d = new Date(timestamp);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function exportTournamentJson(tournament: Tournament): void {
  const payload = {
    app: 'ArenaPro Torneios',
    version: 1,
    exportedAt: Date.now(),
    tournament,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const datePart = formatDateForFilename(tournament.createdAt);
  a.href = url;
  a.download = `${slugifyFilename(tournament.name)}-${datePart}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseImportedTournament(rawText: string): Tournament {
  const parsed = JSON.parse(rawText) as { tournament?: Tournament } | Tournament;
  const candidate =
    'tournament' in parsed && parsed.tournament ? parsed.tournament : (parsed as Tournament);

  if (
    !candidate ||
    typeof candidate.name !== 'string' ||
    !Array.isArray(candidate.teams) ||
    !candidate.sport ||
    !candidate.format
  ) {
    throw new Error('Arquivo JSON inválido ou incompatível.');
  }

  // Ensure sport display metadata is intact
  const sportLabel = getSportDisplayName(candidate.sport);
  const now = Date.now();
  return {
    ...candidate,
    id: `trn_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    sport: {
      ...candidate.sport,
      label: candidate.sport.label || sportLabel,
    },
    importedAt: now,
    updatedAt: now,
  };
}
