import { describe, expect, it } from 'vitest';
import { SPORT_PRESETS } from './sports';
import {
  computeStandings,
  computeTopScorers,
  createId,
  createTournament,
  finishMatch,
  finishTournamentManually,
  getAllMatches,
  isPublicLinkActive,
  resetTournament,
  startTournament,
  upgradeLegacyOpen12TeamTournament,
} from './tournamentEngine';
import type { Match, Team, Tournament } from '../types/tournament';

function makeTeams(count: number): Team[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `team_${idx + 1}`,
    name: `Dupla ${idx + 1}`,
    color: '#10b981',
    emblem: '⚽',
    players: [
      { id: `p_${idx + 1}_1`, name: `Jogador ${idx + 1}A` },
      { id: `p_${idx + 1}_2`, name: `Jogador ${idx + 1}B` },
    ],
  }));
}

function getPlayableMatches(t: Tournament): Match[] {
  return getAllMatches(t).filter(
    (m) => m.status !== 'finished' && !m.isBye && Boolean(m.teamAId && m.teamBId),
  );
}

function playAllPending(
  initial: Tournament,
  pickMode: 'chronological' | 'last' | 'winners_first' | 'losers_first',
): Tournament {
  let t = initial;
  let guard = 0;
  while (t.status !== 'finished' && guard < 200) {
    guard += 1;
    const playable = getPlayableMatches(t);
    if (playable.length === 0) break;

    let match = playable[0];
    if (pickMode === 'last') {
      match = playable[playable.length - 1];
    } else if (pickMode === 'winners_first') {
      match = playable.find((m) => m.side === 'winners') ?? playable[0];
    } else if (pickMode === 'losers_first') {
      match = playable.find((m) => m.side === 'losers') ?? playable[0];
    }

    const winnerId = match.teamAId!;
    t = finishMatch(t, match.id, {
      winnerId,
      scoreA: 1,
      scoreB: 0,
      sets: [{ setNumber: 1, scoreA: 18, scoreB: 12, winnerId }],
    });
  }
  return t;
}

describe('Official 16-Participant / 30-Match Hybrid Bracket Specification', () => {
  const sport = SPORT_PRESETS[0].defaultConfig;

  it('enforces exact match numbers 1..30, anti-revanche inversion/crossover, and Final Four (27..30)', () => {
    const base = createTournament({
      name: 'Copa Oficial 16',
      sport,
      format: 'bracket',
      targetTeamsCount: 16,
      teams: makeTeams(16),
    });

    // Keep deterministic entry order (Entrada 1 = team_1 ... Entrada 16 = team_16)
    let t = startTournament(base, { shuffle: false });
    const initialMatches = getAllMatches(t);
    expect(initialMatches).toHaveLength(30);
    expect(initialMatches.map((m) => m.matchNumber)).toEqual(
      Array.from({ length: 30 }, (_, i) => i + 1),
    );

    const byNum = (num: number) => getAllMatches(t).find((m) => m.matchNumber === num)!;
    const playMatch = (num: number, winSlot: 'A' | 'B' = 'A') => {
      const m = byNum(num);
      expect(m.teamAId).toBeTruthy();
      expect(m.teamBId).toBeTruthy();
      const winnerId = winSlot === 'A' ? m.teamAId! : m.teamBId!;
      t = finishMatch(t, m.id, {
        winnerId,
        scoreA: winSlot === 'A' ? 1 : 0,
        scoreB: winSlot === 'B' ? 1 : 0,
        sets: [
          {
            setNumber: 1,
            scoreA: winSlot === 'A' ? 18 : 14,
            scoreB: winSlot === 'B' ? 18 : 14,
            winnerId,
          },
        ],
      });
    };

    // Bloco 1: Jogos 1 a 8 (team_1, team_3, team_5, team_7, team_9, team_11, team_13, team_15 win)
    // Losers P1..P8 = team_2, team_4, team_6, team_8, team_10, team_12, team_14, team_16
    for (let n = 1; n <= 8; n += 1) playMatch(n, 'A');

    // Verify Rodada 2 Vencedores (Jogos 9..12): V1xV2, V3xV4, V5xV6, V7xV8
    expect([byNum(9).teamAId, byNum(9).teamBId]).toEqual(['team_1', 'team_3']);
    expect([byNum(10).teamAId, byNum(10).teamBId]).toEqual(['team_5', 'team_7']);
    expect([byNum(11).teamAId, byNum(11).teamBId]).toEqual(['team_9', 'team_11']);
    expect([byNum(12).teamAId, byNum(12).teamBId]).toEqual(['team_13', 'team_15']);

    // Verify Repescagem R1 Inverted (Jogos 13..16): P8xP7, P6xP5, P4xP3, P2xP1
    expect([byNum(13).teamAId, byNum(13).teamBId]).toEqual(['team_16', 'team_14']);
    expect([byNum(14).teamAId, byNum(14).teamBId]).toEqual(['team_12', 'team_10']);
    expect([byNum(15).teamAId, byNum(15).teamBId]).toEqual(['team_8', 'team_6']);
    expect([byNum(16).teamAId, byNum(16).teamBId]).toEqual(['team_4', 'team_2']);

    // Bloco 2: Play Jogos 9..12 and Jogos 13..16
    for (let n = 9; n <= 16; n += 1) playMatch(n, 'A');
    // Winners of 9..12: V9=team_1, V10=team_5, V11=team_9, V12=team_13
    // Losers of 9..12: P9=team_3, P10=team_7, P11=team_11, P12=team_15
    // Winners of 13..16: V13=team_16, V14=team_12, V15=team_8, V16=team_4

    // Verify Repescagem R2 (Jogos 17..20): V13xP9, V14xP10, V15xP11, V16xP12
    expect([byNum(17).teamAId, byNum(17).teamBId]).toEqual(['team_16', 'team_3']);
    expect([byNum(18).teamAId, byNum(18).teamBId]).toEqual(['team_12', 'team_7']);
    expect([byNum(19).teamAId, byNum(19).teamBId]).toEqual(['team_8', 'team_11']);
    expect([byNum(20).teamAId, byNum(20).teamBId]).toEqual(['team_4', 'team_15']);

    // Verify Classificatórios Vencedores (Jogos 21..22): V9xV10, V11xV12
    expect([byNum(21).teamAId, byNum(21).teamBId]).toEqual(['team_1', 'team_5']);
    expect([byNum(22).teamAId, byNum(22).teamBId]).toEqual(['team_9', 'team_13']);

    // Bloco 3: Play Jogos 17..22
    for (let n = 17; n <= 22; n += 1) playMatch(n, 'A');
    // V21=team_1, P21=team_5; V22=team_9, P22=team_13
    // V17=team_16, V18=team_12, V19=team_8, V20=team_4

    // Bloco 4: Jogos 23 (V17xV18) and 24 (V19xV20)
    expect([byNum(23).teamAId, byNum(23).teamBId]).toEqual(['team_16', 'team_12']);
    expect([byNum(24).teamAId, byNum(24).teamBId]).toEqual(['team_8', 'team_4']);
    playMatch(23, 'A'); // V23 = team_16
    playMatch(24, 'A'); // V24 = team_8

    // Bloco 5: Crossover in Classificatórios Repescagem: Jogo 25 = P22 x V23, Jogo 26 = P21 x V24
    expect([byNum(25).teamAId, byNum(25).teamBId]).toEqual(['team_13', 'team_16']);
    expect([byNum(26).teamAId, byNum(26).teamBId]).toEqual(['team_5', 'team_8']);
    playMatch(25, 'B'); // V25 = team_16
    playMatch(26, 'A'); // V26 = team_5

    // Bloco 6: Semifinais (Jogo 27 = V21 x V25, Jogo 28 = V22 x V26)
    expect([byNum(27).teamAId, byNum(27).teamBId]).toEqual(['team_1', 'team_16']);
    expect([byNum(28).teamAId, byNum(28).teamBId]).toEqual(['team_9', 'team_5']);
    playMatch(27, 'A'); // V27 = team_1, P27 = team_16
    playMatch(28, 'B'); // V28 = team_5, P28 = team_9

    // Bloco 7: Disputa 3º/4º (Jogo 29 = P27 x P28) & Final (Jogo 30 = V27 x V28)
    expect([byNum(29).teamAId, byNum(29).teamBId]).toEqual(['team_16', 'team_9']);
    expect([byNum(30).teamAId, byNum(30).teamBId]).toEqual(['team_1', 'team_5']);

    playMatch(29, 'B'); // 3rd = team_9, 4th = team_16
    expect(t.status).toBe('in_progress');
    playMatch(30, 'A'); // 1st = team_1, 2nd = team_5

    expect(t.status).toBe('finished');
    expect(t.championId).toBe('team_1');
    expect(t.runnerUpId).toBe('team_5');
    expect(t.thirdPlaceId).toBe('team_9');
    expect(t.fourthPlaceId).toBe('team_16');

    const standings = computeStandings(t);
    expect(standings.slice(0, 4).map((s) => s.team.id)).toEqual([
      'team_1',
      'team_5',
      'team_9',
      'team_16',
    ]);
  });

  it('uses D1..D16 labels, releases matches independently without waiting for full round, and recalculates cascade corrections', () => {
    const base = createTournament({
      name: 'Copa 16 Dinâmica',
      sport,
      format: 'bracket',
      targetTeamsCount: 16,
      teams: makeTeams(16),
    });

    let t = startTournament(base, { shuffle: false });
    const byNum = (num: number) => getAllMatches(t).find((m) => m.matchNumber === num)!;

    // Verify D1..D16 slot labels on initial 8 matches and only Jogos 01..08 are initially playable
    expect(byNum(1).slotALabel).toBe('D1');
    expect(byNum(1).slotBLabel).toBe('D2');
    expect(byNum(8).slotALabel).toBe('D15');
    expect(byNum(8).slotBLabel).toBe('D16');
    expect(getPlayableMatches(t).map((m) => m.matchNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    // Finish ONLY Jogos 01 and 02 -> Jogo 09 (V1xV2) and Jogo 16 (P2xP1) must unlock immediately without waiting for Jogos 03..08!
    t = finishMatch(t, byNum(1).id, { winnerId: 'team_1', scoreA: 1, scoreB: 0, sets: [] });
    t = finishMatch(t, byNum(2).id, { winnerId: 'team_3', scoreA: 1, scoreB: 0, sets: [] });

    const unlockedAfter1And2 = getPlayableMatches(t).map((m) => m.matchNumber);
    expect(unlockedAfter1And2).toContain(9);
    expect(unlockedAfter1And2).toContain(16);
    expect(unlockedAfter1And2).not.toContain(10);
    expect([byNum(9).teamAId, byNum(9).teamBId]).toEqual(['team_1', 'team_3']);
    expect([byNum(16).teamAId, byNum(16).teamBId]).toEqual(['team_4', 'team_2']);

    // Finish Jogo 09 (team_1 beats team_3) and Jogo 16 (team_4 beats team_2 -> team_2 eliminated)
    // plus independent Jogos 03 and 04 -> Jogo 10 (team_5 x team_7)
    t = finishMatch(t, byNum(9).id, { winnerId: 'team_1', scoreA: 1, scoreB: 0, sets: [] });
    t = finishMatch(t, byNum(16).id, { winnerId: 'team_4', scoreA: 1, scoreB: 0, sets: [] });
    t = finishMatch(t, byNum(3).id, { winnerId: 'team_5', scoreA: 1, scoreB: 0, sets: [] });
    t = finishMatch(t, byNum(4).id, { winnerId: 'team_7', scoreA: 1, scoreB: 0, sets: [] });
    t = finishMatch(t, byNum(10).id, { winnerId: 'team_5', scoreA: 1, scoreB: 0, sets: [] });

    expect(t.bracket!.eliminated.map((e) => e.teamId)).toContain('team_2');
    expect([byNum(21).teamAId, byNum(21).teamBId]).toEqual(['team_1', 'team_5']);

    // Correct Jogo 01 result: team_2 beats team_1 instead!
    t = finishMatch(t, byNum(1).id, { winnerId: 'team_2', scoreA: 0, scoreB: 1, sets: [] });

    // Dependent matches (Jogo 09, Jogo 16, Jogo 21) are recalculated/reopened and team_2 is no longer eliminated
    expect([byNum(9).teamAId, byNum(9).teamBId]).toEqual(['team_2', 'team_3']);
    expect(byNum(9).status).toBe('pending');
    expect([byNum(16).teamAId, byNum(16).teamBId]).toEqual(['team_4', 'team_1']);
    expect(byNum(16).status).toBe('pending');
    expect([byNum(21).teamAId, byNum(21).teamBId]).toEqual([null, 'team_5']);
    expect(t.bracket!.eliminated.map((e) => e.teamId)).not.toContain('team_2');

    // Independent matches (Jogos 03, 04, 10) remain untouched and finished!
    expect(byNum(3).status).toBe('finished');
    expect(byNum(4).status).toBe('finished');
    expect(byNum(10).status).toBe('finished');
  });
});

describe('Bracket tournament engine across team counts (2 to 18 teams)', () => {
  const sport = SPORT_PRESETS[0].defaultConfig;

  for (const count of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18]) {
    for (const order of ['chronological', 'winners_first', 'losers_first'] as const) {
      it(`completes cleanly without deadlocks for ${count} teams (${order})`, () => {
        const base = createTournament({
          name: `Copa ${count}`,
          sport,
          format: 'bracket',
          targetTeamsCount: count,
          teams: makeTeams(count),
        });
        const started = startTournament(base, { shuffle: false });
        const done = playAllPending(started, order);

        expect(done.status).toBe('finished');
        expect(done.championId).toBeDefined();
        expect(done.runnerUpId).toBeDefined();
        expect(done.championId).not.toBe(done.runnerUpId);

        const standings = computeStandings(done);
        expect(standings).toHaveLength(count);
        expect(standings[0].team.id).toBe(done.championId);
        expect(standings[1].team.id).toBe(done.runnerUpId);
      });
    }
  }
});

describe('King of the Court & Futsal Goals & Resets', () => {
  it('keeps winner on court, sends loser to end of queue, and tracks streak', () => {
    const sport = SPORT_PRESETS[0].defaultConfig;
    const base = createTournament({
      name: 'Rei da Areia',
      sport,
      format: 'king_of_court',
      targetTeamsCount: 4,
      teams: makeTeams(4),
    });
    let t = startTournament(base);
    t = finishMatch(t, t.kingOfCourt!.currentMatchId!, {
      winnerId: 'team_1',
      scoreA: 1,
      scoreB: 0,
    });
    expect(t.kingOfCourt?.currentKingTeamId).toBe('team_1');
    expect(t.kingOfCourt?.courtTeamAId).toBe('team_1');
    expect(t.kingOfCourt?.courtTeamBId).toBe('team_3');
    expect(t.kingOfCourt?.queue).toEqual(['team_4', 'team_2']);

    const closed = finishTournamentManually(t);
    expect(closed.status).toBe('finished');
    expect(closed.championId).toBe('team_1');
  });

  it('computes Artilheiro ranking and resets cleanly', () => {
    const futsal = SPORT_PRESETS[1].defaultConfig;
    const base = createTournament({
      name: 'Copa Futsal',
      sport: futsal,
      format: 'bracket',
      targetTeamsCount: 2,
      teams: makeTeams(2),
    });
    let t = startTournament(base);
    const match = getAllMatches(t)[0];
    t = finishMatch(t, match.id, {
      winnerId: 'team_1',
      scoreA: 2,
      scoreB: 1,
      events: [
        {
          id: createId('ev'),
          teamId: 'team_1',
          playerId: 'p_1_1',
          type: 'goal',
          value: 1,
          timestamp: Date.now(),
        },
        {
          id: createId('ev'),
          teamId: 'team_1',
          playerId: 'p_1_1',
          type: 'goal',
          value: 1,
          timestamp: Date.now(),
        },
      ],
    });

    const scorers = computeTopScorers(t);
    expect(scorers[0].player.id).toBe('p_1_1');
    expect(scorers[0].goals).toBe(2);

    const resetMatchesOnly = resetTournament(t, 'matches_only');
    expect(resetMatchesOnly.teams).toHaveLength(2);
    expect(resetMatchesOnly.status).toBe('in_progress');

    const resetAll = resetTournament(t, 'all');
    expect(resetAll.teams).toHaveLength(0);
    expect(resetAll.status).toBe('setup');
  });

  it('generates publicToken, advances Futevôlei directly without scores, and auto-deactivates public link on finish', () => {
    const futevolei = SPORT_PRESETS[0].defaultConfig;
    const base = createTournament({
      name: 'Futevôlei Sem Placar',
      sport: futevolei,
      format: 'bracket',
      targetTeamsCount: 4,
      teams: makeTeams(4),
    });

    expect(base.publicToken).toBeDefined();
    expect(isPublicLinkActive(base)).toBe(true);

    let t = startTournament(base, { shuffle: false });
    expect(isPublicLinkActive(t)).toBe(true);

    // Finish all 6 matches of the 4-team Hybrid Double-Elimination with direct winner selection (0x0, no sets)
    while (getPlayableMatches(t).length > 0) {
      const m = getPlayableMatches(t)[0];
      t = finishMatch(t, m.id, {
        winnerId: m.teamAId!,
        scoreA: 0,
        scoreB: 0,
        sets: [],
      });
    }

    expect(t.status).toBe('finished');
    expect(t.publicStatus).toBe('encerrado');
    expect(isPublicLinkActive(t)).toBe(false);
  });

  it('has ZERO BYEs and all teams play Round 1 for 4, 6, 8, and 16 teams, and 0 ghost slots for 5 teams', () => {
    const futevolei = SPORT_PRESETS[0].defaultConfig;
    const expectedMatchCounts: Record<number, number> = {
      4: 6,
      5: 8,
      6: 10,
      8: 14,
      16: 30,
    };

    for (const [countStr, expectedTotal] of Object.entries(expectedMatchCounts)) {
      const count = Number(countStr);
      const base = createTournament({
        name: `Copa ${count}`,
        sport: futevolei,
        format: 'bracket',
        targetTeamsCount: count,
        teams: makeTeams(count),
      });
      const started = startTournament(base, { shuffle: false });
      const matches = getAllMatches(started);

      expect(matches).toHaveLength(expectedTotal);
      expect(matches.some((m) => m.isBye)).toBe(false);

      if (count !== 5) {
        const r1 = started.bracket!.winnersRounds[0].matches;
        expect(r1).toHaveLength(count / 2);
        expect(r1.every((m) => Boolean(m.teamAId && m.teamBId))).toBe(true);
      }

      const done = playAllPending(started, 'chronological');
      expect(done.status).toBe('finished');
      expect(done.championId).toBeDefined();
      expect(done.runnerUpId).toBeDefined();
      expect(done.thirdPlaceId).toBeDefined();
      expect(done.fourthPlaceId).toBeDefined();
    }
  });

  it('keeps multiple simultaneous tournaments independent when one finishes', () => {
    const futevolei = SPORT_PRESETS[0].defaultConfig;
    const t1 = startTournament(
      createTournament({
        name: 'Torneio A',
        sport: futevolei,
        format: 'bracket',
        targetTeamsCount: 4,
        teams: makeTeams(4),
      }),
    );
    const t2 = startTournament(
      createTournament({
        name: 'Torneio B',
        sport: futevolei,
        format: 'bracket',
        targetTeamsCount: 4,
        teams: makeTeams(4),
      }),
    );

    expect(t1.id).not.toBe(t2.id);
    expect(t1.publicToken).not.toBe(t2.publicToken);
    expect(isPublicLinkActive(t1)).toBe(true);
    expect(isPublicLinkActive(t2)).toBe(true);

    const t1Done = playAllPending(t1, 'chronological');
    expect(isPublicLinkActive(t1Done)).toBe(false);
    expect(t1Done.publicStatus).toBe('encerrado');
    expect(isPublicLinkActive(t2)).toBe(true);
    expect(t2.publicStatus).toBe('ativo');
  });

  it('implements Official 12-Team 22-Match Competition Logic (D1..D12, Jogos 01..22, single final & cascade recalculation on correction)', () => {
    const futevolei = SPORT_PRESETS[0].defaultConfig;
    const base = createTournament({
      name: 'Copa 12 Duplas Oficial 22 Jogos',
      sport: futevolei,
      format: 'bracket',
      targetTeamsCount: 12,
      teams: makeTeams(12),
    });

    // Verifica sorteio inicial D1..D12 sem duplicidade
    const shuffledStart = startTournament(base, { shuffle: true });
    expect(shuffledStart.teams).toHaveLength(12);
    expect(new Set(shuffledStart.teams.map((tm) => tm.id)).size).toBe(12);

    // Ordem determinística D1 = team_1 ... D12 = team_12 para validar todos os 22 confrontos
    let t = startTournament(base, { shuffle: false });
    const matches = getAllMatches(t);
    expect(matches).toHaveLength(22);
    expect(matches.map((m) => m.matchNumber)).toEqual(
      Array.from({ length: 22 }, (_, i) => i + 1),
    );

    const byNum = (n: number) => getAllMatches(t).find((m) => m.matchNumber === n)!;

    // Inicialmente apenas os Jogos 01, 02, 03 e 04 estão liberados
    expect(getPlayableMatches(t).map((m) => m.matchNumber)).toEqual([1, 2, 3, 4]);

    // Chave Principal - 1ª Rodada (Jogos 01..04): D1xD2, D3xD4, D5xD6, D7xD8
    expect([byNum(1).teamAId, byNum(1).teamBId]).toEqual(['team_1', 'team_2']);
    expect([byNum(2).teamAId, byNum(2).teamBId]).toEqual(['team_3', 'team_4']);
    expect([byNum(3).teamAId, byNum(3).teamBId]).toEqual(['team_5', 'team_6']);
    expect([byNum(4).teamAId, byNum(4).teamBId]).toEqual(['team_7', 'team_8']);

    // Chave Principal - 2ª Rodada (Jogos 05..08): D9xV1, V2xD10, D11xV3, V4xD12
    expect([byNum(5).teamAId, byNum(5).teamBId]).toEqual(['team_9', null]);
    expect([byNum(6).teamAId, byNum(6).teamBId]).toEqual([null, 'team_10']);
    expect([byNum(7).teamAId, byNum(7).teamBId]).toEqual(['team_11', null]);
    expect([byNum(8).teamAId, byNum(8).teamBId]).toEqual([null, 'team_12']);

    const assertNoDuplicateInPlayable = () => {
      const playable = getPlayableMatches(t);
      const activeIds = playable.flatMap((m) => [m.teamAId!, m.teamBId!]);
      expect(new Set(activeIds).size).toBe(activeIds.length);
      for (const m of getAllMatches(t)) {
        if (m.teamAId && m.teamBId) {
          expect(m.teamAId).not.toBe(m.teamBId);
        }
      }
    };

    const play = (num: number, winSlot: 'A' | 'B' = 'A') => {
      assertNoDuplicateInPlayable();
      const m = byNum(num);
      expect(m.teamAId).toBeTruthy();
      expect(m.teamBId).toBeTruthy();
      const winnerId = winSlot === 'A' ? m.teamAId! : m.teamBId!;
      t = finishMatch(t, m.id, { winnerId, scoreA: 0, scoreB: 0, sets: [] });
      assertNoDuplicateInPlayable();
    };

    // Jogos 01..04: V1=team_1 (P1=team_2), V2=team_3 (P2=team_4), V3=team_5 (P3=team_6), V4=team_7 (P4=team_8)
    play(1, 'A');
    play(2, 'A');
    play(3, 'A');
    play(4, 'A');

    // Valida Jogos 05..08 liberados automaticamente
    expect([byNum(5).teamAId, byNum(5).teamBId]).toEqual(['team_9', 'team_1']);
    expect([byNum(6).teamAId, byNum(6).teamBId]).toEqual(['team_3', 'team_10']);
    expect([byNum(7).teamAId, byNum(7).teamBId]).toEqual(['team_11', 'team_5']);
    expect([byNum(8).teamAId, byNum(8).teamBId]).toEqual(['team_7', 'team_12']);
    expect(getPlayableMatches(t).map((m) => m.matchNumber)).toEqual([5, 6, 7, 8]);

    // Jogos 05..08: V5=team_9 (P5=team_1), V6=team_3 (P6=team_10), V7=team_11 (P7=team_5), V8=team_7 (P8=team_12)
    play(5, 'A');
    play(6, 'A');
    play(7, 'A');
    play(8, 'A');

    // Repescagem - 1ª Rodada:
    // Jogo 09: P3 (team_6) x P5 (team_1)
    // Jogo 10: P4 (team_8) x P6 (team_10)
    // Jogo 11: P2 (team_4) x P7 (team_5)
    // Jogo 12: P1 (team_2) x P8 (team_12)
    expect([byNum(9).teamAId, byNum(9).teamBId]).toEqual(['team_6', 'team_1']);
    expect([byNum(10).teamAId, byNum(10).teamBId]).toEqual(['team_8', 'team_10']);
    expect([byNum(11).teamAId, byNum(11).teamBId]).toEqual(['team_4', 'team_5']);
    expect([byNum(12).teamAId, byNum(12).teamBId]).toEqual(['team_2', 'team_12']);

    // Chave Principal - 3ª Rodada já definida também (Jogo 15: V7xV8, Jogo 16: V5xV6)
    expect([byNum(15).teamAId, byNum(15).teamBId]).toEqual(['team_11', 'team_7']);
    expect([byNum(16).teamAId, byNum(16).teamBId]).toEqual(['team_9', 'team_3']);

    // TESTE DE CORREÇÃO DE RESULTADO EM CASCATA:
    // Joga Jogo 09 (team_6 vence team_1 -> team_1 eliminado), depois corrige Jogo 01 para team_2 vencer!
    play(9, 'A');
    expect(t.bracket!.eliminated.map((e) => e.teamId)).toContain('team_1');

    // Corrige Jogo 01: agora team_2 (D2) venceu team_1 (D1)!
    t = finishMatch(t, byNum(1).id, {
      winnerId: 'team_2',
      scoreA: 0,
      scoreB: 0,
      sets: [],
    });
    // Jogo 05 agora deve ser D9 (team_9) x V1 (team_2), reaberto como 'pending'!
    expect([byNum(5).teamAId, byNum(5).teamBId]).toEqual(['team_9', 'team_2']);
    expect(byNum(5).status).toBe('pending');
    // Jogo 12 agora tem P1 = team_1 x P8 = team_12!
    expect([byNum(12).teamAId, byNum(12).teamBId]).toEqual(['team_1', 'team_12']);
    // Jogo 09 (que dependia de P5) e Jogo 16 (que dependia de V5) foram recalculados/reabertos; team_1 saiu dos eliminados!
    expect([byNum(9).teamAId, byNum(9).teamBId]).toEqual(['team_6', null]);
    expect(byNum(9).status).toBe('pending');
    expect([byNum(16).teamAId, byNum(16).teamBId]).toEqual([null, 'team_3']);
    expect(t.bracket!.eliminated.map((e) => e.teamId)).not.toContain('team_1');
    // Confrontos independentes (ex.: Jogos 06, 07, 08, 15) seguem intactos!
    expect(byNum(6).status).toBe('finished');
    expect(byNum(7).status).toBe('finished');
    expect(byNum(8).status).toBe('finished');

    // Prossegue com o resultado corrigido: joga Jogo 05 (V5=team_9, P5=team_2)
    play(5, 'A');
    expect([byNum(9).teamAId, byNum(9).teamBId]).toEqual(['team_6', 'team_2']);
    expect([byNum(16).teamAId, byNum(16).teamBId]).toEqual(['team_9', 'team_3']);

    // Repescagem 1ª Rodada (09..12) -> 4 eliminados
    play(9, 'B'); // V9=team_2, team_6 eliminado
    play(10, 'A'); // V10=team_8, team_10 eliminado
    play(11, 'B'); // V11=team_5, team_4 eliminado
    play(12, 'A'); // V12=team_1, team_12 eliminado
    expect(t.bracket!.eliminated).toHaveLength(4);

    // Repescagem 2ª Rodada: Jogo 13 (V9xV10 = team_2 x team_8), Jogo 14 (V11xV12 = team_5 x team_1)
    expect([byNum(13).teamAId, byNum(13).teamBId]).toEqual(['team_2', 'team_8']);
    expect([byNum(14).teamAId, byNum(14).teamBId]).toEqual(['team_5', 'team_1']);
    play(13, 'A'); // V13=team_2, team_8 eliminado
    play(14, 'B'); // V14=team_1, team_5 eliminado

    // Chave Principal 3ª Rodada: Jogo 15 (V7xV8 = team_11 x team_7), Jogo 16 (V5xV6 = team_9 x team_3)
    play(15, 'A'); // V15=team_11, P15=team_7
    play(16, 'A'); // V16=team_9, P16=team_3

    // Repescagem Última Rodada: Jogo 17 (P15xV13 = team_7 x team_2), Jogo 18 (P16xV14 = team_3 x team_1)
    expect([byNum(17).teamAId, byNum(17).teamBId]).toEqual(['team_7', 'team_2']);
    expect([byNum(18).teamAId, byNum(18).teamBId]).toEqual(['team_3', 'team_1']);
    play(17, 'B'); // V17=team_2, team_7 eliminado
    play(18, 'B'); // V18=team_1, team_3 eliminado
    expect(t.bracket!.eliminated).toHaveLength(8);

    // Semifinais: Jogo 19 (V16xV17 = team_9 x team_2), Jogo 20 (V15xV18 = team_11 x team_1)
    expect([byNum(19).teamAId, byNum(19).teamBId]).toEqual(['team_9', 'team_2']);
    expect([byNum(20).teamAId, byNum(20).teamBId]).toEqual(['team_11', 'team_1']);
    play(19, 'B'); // V19=team_2 (veio da repescagem!), P19=team_9
    play(20, 'A'); // V20=team_11, P20=team_1

    // Disputa de Terceiro Lugar: Jogo 21 (P19xP20 = team_9 x team_1)
    // Grande Final única: Jogo 22 (V19xV20 = team_2 x team_11) — sem segunda final!
    expect([byNum(21).teamAId, byNum(21).teamBId]).toEqual(['team_9', 'team_1']);
    expect([byNum(22).teamAId, byNum(22).teamBId]).toEqual(['team_2', 'team_11']);

    play(21, 'B'); // 3º = team_1, 4º = team_9
    play(22, 'A'); // Campeão = team_2 (da repescagem, em jogo único!), Vice = team_11

    expect(t.status).toBe('finished');
    expect(getAllMatches(t)).toHaveLength(22);
    expect(t.championId).toBe('team_2');
    expect(t.runnerUpId).toBe('team_11');
    expect(t.thirdPlaceId).toBe('team_1');
    expect(t.fourthPlaceId).toBe('team_9');

    // Verifica migração automática de torneio aberto de 12 duplas com formato anterior
    const legacyOpen: Tournament = {
      ...t,
      status: 'in_progress',
      bracket: {
        ...t.bracket!,
        winnersRounds: t.bracket!.winnersRounds.slice(0, 1).map((r) => ({
          ...r,
          matches: r.matches.slice(0, 2).map((m, i) => ({
            ...m,
            matchNumber: i + 1,
            slotALabel: 'Entrada 1',
          })),
        })),
        losersRounds: [],
        finalsRounds: [],
      },
    };
    const migrated = upgradeLegacyOpen12TeamTournament(legacyOpen);
    expect(migrated.upgraded).toBe(true);
    expect(getAllMatches(migrated.tournament)).toHaveLength(22);
    expect(getAllMatches(migrated.tournament)[0].slotALabel).toBe('D1');
  });
});

describe('Official 14-Duo / 26-Match Exclusive Double Elimination Specification', () => {
  const sport = SPORT_PRESETS[0].defaultConfig;

  it('enforces exact 26 matches, D13/D14 direct pass, mandatory crossovers (P1->16, P6->13, P17->22, P18->21), and cascade correction', () => {
    const base = createTournament({
      name: 'Copa 14 Duplas',
      sport,
      format: 'bracket',
      targetTeamsCount: 14,
      teams: makeTeams(14),
    });

    let t = startTournament(base, { shuffle: false });
    const matches = getAllMatches(t);
    expect(matches).toHaveLength(26);
    expect(matches.map((m) => m.matchCode)).toEqual(
      Array.from({ length: 26 }, (_, i) => String(i + 1).padStart(2, '0')),
    );

    const byCode = (code: string) =>
      getAllMatches(t).find((m) => m.matchCode === code)!;
    const play = (code: string, winSlot: 'A' | 'B' = 'A') => {
      const m = byCode(code);
      expect(m.teamAId).toBeTruthy();
      expect(m.teamBId).toBeTruthy();
      expect(m.teamAId).not.toBe(m.teamBId);
      const winnerId = winSlot === 'A' ? m.teamAId! : m.teamBId!;
      t = finishMatch(t, m.id, { winnerId, scoreA: 0, scoreB: 0, sets: [] });
    };

    // Initially only Jogos 01..06 are available; D13 is waiting in Jogo 07 and D14 in Jogo 10
    expect(getPlayableMatches(t).map((m) => m.matchCode)).toEqual([
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
    ]);
    expect([byCode('07').teamAId, byCode('07').teamBId]).toEqual(['team_13', null]);
    expect([byCode('10').teamAId, byCode('10').teamBId]).toEqual([null, 'team_14']);

    // Play R1 (Jogos 01..06): slot A wins all (V1=1,P1=2; V2=3,P2=4; V3=5,P3=6; V4=7,P4=8; V5=9,P5=10; V6=11,P6=12)
    for (const c of ['01', '02', '03', '04', '05', '06']) play(c, 'A');

    // Verify R2 Principal (07..10) & Repescagem R1 (11: P5xP4, 12: P3xP2)
    expect([byCode('07').teamAId, byCode('07').teamBId]).toEqual(['team_13', 'team_1']);
    expect([byCode('08').teamAId, byCode('08').teamBId]).toEqual(['team_3', 'team_5']);
    expect([byCode('09').teamAId, byCode('09').teamBId]).toEqual(['team_7', 'team_9']);
    expect([byCode('10').teamAId, byCode('10').teamBId]).toEqual(['team_11', 'team_14']);
    expect([byCode('11').teamAId, byCode('11').teamBId]).toEqual(['team_10', 'team_8']);
    expect([byCode('12').teamAId, byCode('12').teamBId]).toEqual(['team_6', 'team_4']);

    // Play 07..12 (V7=13,P7=1; V8=3,P8=5; V9=7,P9=9; V10=14,P10=11; V11=10; V12=6)
    play('07', 'A');
    play('08', 'A');
    play('09', 'A');
    play('10', 'B');
    play('11', 'A');
    play('12', 'A');

    // Verify mandatory crossovers: Jogo 13 = P6 x P7, Jogo 14 = V11 x P8, Jogo 15 = V12 x P9, Jogo 16 = P1 x P10
    expect([byCode('13').teamAId, byCode('13').teamBId]).toEqual(['team_12', 'team_1']);
    expect([byCode('14').teamAId, byCode('14').teamBId]).toEqual(['team_10', 'team_5']);
    expect([byCode('15').teamAId, byCode('15').teamBId]).toEqual(['team_6', 'team_9']);
    expect([byCode('16').teamAId, byCode('16').teamBId]).toEqual(['team_2', 'team_11']);
    expect([byCode('17').teamAId, byCode('17').teamBId]).toEqual(['team_13', 'team_3']);
    expect([byCode('18').teamAId, byCode('18').teamBId]).toEqual(['team_7', 'team_14']);

    // Cascade correction check: reverse Jogo 01 so team_2 wins -> P1 becomes team_1 in Jogo 16, Jogo 07 & 13 reset, while Jogo 08/09/10 stay finished
    t = finishMatch(t, byCode('01').id, { winnerId: 'team_2', scoreA: 0, scoreB: 0, sets: [] });
    expect([byCode('07').teamAId, byCode('07').teamBId]).toEqual(['team_13', 'team_2']);
    expect(byCode('07').status).toBe('pending');
    expect([byCode('16').teamAId, byCode('16').teamBId]).toEqual(['team_1', 'team_11']);
    expect(byCode('08').status).toBe('finished');
    expect(byCode('10').status).toBe('finished');

    // Replay Jogo 07 (V7=13, P7=2) and continue 13..18
    play('07', 'A');
    expect([byCode('13').teamAId, byCode('13').teamBId]).toEqual(['team_12', 'team_2']);
    play('13', 'A'); // V13=12
    play('14', 'A'); // V14=10
    play('15', 'A'); // V15=6
    play('16', 'B'); // V16=11
    play('17', 'A'); // V17=13, P17=3
    play('18', 'B'); // V18=14, P18=7

    // Continuação Repescagem (19: V13xV14, 20: V15xV16)
    expect([byCode('19').teamAId, byCode('19').teamBId]).toEqual(['team_12', 'team_10']);
    expect([byCode('20').teamAId, byCode('20').teamBId]).toEqual(['team_6', 'team_11']);
    play('19', 'A'); // V19=12
    play('20', 'B'); // V20=11

    // Última Rodada Repescagem: Jogo 21 = P18 x V19, Jogo 22 = P17 x V20
    expect([byCode('21').teamAId, byCode('21').teamBId]).toEqual(['team_7', 'team_12']);
    expect([byCode('22').teamAId, byCode('22').teamBId]).toEqual(['team_3', 'team_11']);
    play('21', 'B'); // V21=12
    play('22', 'A'); // V22=3

    // Semifinais: Jogo 23 (Semifinal A = V17 x V21), Jogo 24 (Semifinal B = V18 x V22)
    expect([byCode('23').teamAId, byCode('23').teamBId]).toEqual(['team_13', 'team_12']);
    expect([byCode('24').teamAId, byCode('24').teamBId]).toEqual(['team_14', 'team_3']);
    play('23', 'A'); // V23=13, P23=12
    play('24', 'A'); // V24=14, P24=3

    // 3º Lugar (Jogo 25: P23 x P24) e Grande Final (Jogo 26: V23 x V24)
    expect([byCode('25').teamAId, byCode('25').teamBId]).toEqual(['team_12', 'team_3']);
    expect([byCode('26').teamAId, byCode('26').teamBId]).toEqual(['team_13', 'team_14']);
    play('25', 'B'); // 3º=team_3, 4º=team_12
    expect(t.status).toBe('in_progress');
    play('26', 'B'); // 1º=team_14, 2º=team_13

    expect(t.status).toBe('finished');
    expect(t.championId).toBe('team_14');
    expect(t.runnerUpId).toBe('team_13');
    expect(t.thirdPlaceId).toBe('team_3');
    expect(t.fourthPlaceId).toBe('team_12');
    expect(t.bracket?.eliminated).toHaveLength(10);

    // Ranked 14-duo seeding: 1st seed -> D13 (Jogo 07), 2nd seed -> D14 (Jogo 10)
    const rankedTeams = makeTeams(14).map((tm, idx) => ({ ...tm, seed: idx + 1 }));
    const rankedStarted = startTournament(
      createTournament({
        name: 'Copa 14 Ranking',
        sport,
        format: 'bracket',
        targetTeamsCount: 14,
        teams: rankedTeams,
      }),
      { shuffle: true },
    );
    const r07 = getAllMatches(rankedStarted).find((m) => m.matchCode === '07')!;
    const r10 = getAllMatches(rankedStarted).find((m) => m.matchCode === '10')!;
    expect(r07.teamAId).toBe('team_1');
    expect(r10.teamBId).toBe('team_2');
  });
});

describe('Official 15-Duo / 29-Match Exclusive Specification (with 6A, 12A, and 5th/6th Place)', () => {
  const sport = SPORT_PRESETS[0].defaultConfig;

  it('enforces exact 29 matches (01..27 + 6A and 12A), tabela15 routing, 5th/6th place match (Jogo 25), and cascade correction', () => {
    const base = createTournament({
      name: 'Copa 15 Duplas',
      sport,
      format: 'bracket',
      targetTeamsCount: 15,
      teams: makeTeams(15),
    });

    let t = startTournament(base, { shuffle: false });
    const matches = getAllMatches(t);
    expect(matches).toHaveLength(29);
    expect(matches.map((m) => m.matchCode)).toEqual([
      '01', '02', '03', '04', '05', '06', '6A',
      '07', '08', '09', '10',
      '11', '12', '12A',
      '13', '14', '15', '16',
      '17', '18',
      '19', '20',
      '21', '22',
      '23', '24',
      '25', '26', '27',
    ]);

    const byCode = (code: string) =>
      getAllMatches(t).find((m) => m.matchCode === code)!;
    const play = (code: string, winSlot: 'A' | 'B' = 'A') => {
      const m = byCode(code);
      expect(m.teamAId).toBeTruthy();
      expect(m.teamBId).toBeTruthy();
      expect(m.teamAId).not.toBe(m.teamBId);
      const winnerId = winSlot === 'A' ? m.teamAId! : m.teamBId!;
      t = finishMatch(t, m.id, { winnerId, scoreA: 0, scoreB: 0, sets: [] });
    };

    // Initially release ONLY 01, 02, 03, 04, 05, 06, and 6A
    expect(getPlayableMatches(t).map((m) => m.matchCode)).toEqual([
      '01', '02', '03', '04', '05', '06', '6A',
    ]);

    // Verify exact initial tabela15 pairings (D1..D15 -> team_1..team_15)
    expect([byCode('01').teamAId, byCode('01').teamBId]).toEqual(['team_9', 'team_5']);
    expect([byCode('02').teamAId, byCode('02').teamBId]).toEqual(['team_6', 'team_10']);
    expect([byCode('03').teamAId, byCode('03').teamBId]).toEqual(['team_13', 'team_4']);
    expect([byCode('04').teamAId, byCode('04').teamBId]).toEqual(['team_3', 'team_14']);
    expect([byCode('05').teamAId, byCode('05').teamBId]).toEqual(['team_11', 'team_7']);
    expect([byCode('06').teamAId, byCode('06').teamBId]).toEqual(['team_8', 'team_12']);
    expect([byCode('6A').teamAId, byCode('6A').teamBId]).toEqual(['team_15', 'team_2']);
    expect([byCode('07').teamAId, byCode('07').teamBId]).toEqual(['team_1', null]);

    // Play R1 (01..06 + 6A):
    // 01: V1=5, P1=9 | 02: V2=6, P2=10 | 03: V3=4, P3=13 | 04: V4=3, P4=14
    // 05: V5=7, P5=11 | 06: V6=8, P6=12 | 6A: V6A=2, P6A=15
    play('01', 'B');
    play('02', 'A');
    play('03', 'B');
    play('04', 'A');
    play('05', 'B');
    play('06', 'A');
    play('6A', 'B');

    // Verify Jogo 10 (V6 x V6A) and Jogo 12A (P6 x P6A)
    expect([byCode('07').teamAId, byCode('07').teamBId]).toEqual(['team_1', 'team_5']);
    expect([byCode('08').teamAId, byCode('08').teamBId]).toEqual(['team_6', 'team_4']);
    expect([byCode('09').teamAId, byCode('09').teamBId]).toEqual(['team_3', 'team_7']);
    expect([byCode('10').teamAId, byCode('10').teamBId]).toEqual(['team_8', 'team_2']);
    expect([byCode('11').teamAId, byCode('11').teamBId]).toEqual(['team_11', 'team_14']);
    expect([byCode('12').teamAId, byCode('12').teamBId]).toEqual(['team_13', 'team_10']);
    expect([byCode('12A').teamAId, byCode('12A').teamBId]).toEqual(['team_12', 'team_15']);

    // Play R2 Principal (07..10) + Repescagem R1 (11, 12, 12A)
    play('07', 'A'); // V7=1, P7=5
    play('08', 'B'); // V8=4, P8=6
    play('09', 'A'); // V9=3, P9=7
    play('10', 'B'); // V10=2, P10=8
    play('11', 'A'); // V11=11, 14 elim
    play('12', 'B'); // V12=10, 13 elim
    play('12A', 'A'); // V12A=12, 15 elim

    // Verify Repescagem R2 (13: V12AxP7, 14: V11xP8, 15: V12xP9, 16: P1xP10)
    expect([byCode('13').teamAId, byCode('13').teamBId]).toEqual(['team_12', 'team_5']);
    expect([byCode('14').teamAId, byCode('14').teamBId]).toEqual(['team_11', 'team_6']);
    expect([byCode('15').teamAId, byCode('15').teamBId]).toEqual(['team_10', 'team_7']);
    expect([byCode('16').teamAId, byCode('16').teamBId]).toEqual(['team_9', 'team_8']);

    // Test cascade correction on Jogo 6A: team_15 beats team_2 instead!
    t = finishMatch(t, byCode('6A').id, { winnerId: 'team_15', scoreA: 0, scoreB: 0, sets: [] });
    expect([byCode('10').teamAId, byCode('10').teamBId]).toEqual(['team_8', 'team_15']);
    expect(byCode('10').status).toBe('pending');
    expect([byCode('12A').teamAId, byCode('12A').teamBId]).toEqual(['team_12', 'team_2']);
    expect(byCode('12A').status).toBe('pending');
    // Independent matches (07, 08, 09, 11, 12) remain finished!
    expect(byCode('07').status).toBe('finished');
    expect(byCode('08').status).toBe('finished');
    expect(byCode('09').status).toBe('finished');

    // Replay 10 and 12A with corrected 6A result
    play('10', 'A'); // V10=8, P10=15
    play('12A', 'B'); // V12A=2, 12 elim
    expect([byCode('13').teamAId, byCode('13').teamBId]).toEqual(['team_2', 'team_5']);
    expect([byCode('16').teamAId, byCode('16').teamBId]).toEqual(['team_9', 'team_15']);

    // Play 13..18
    play('13', 'A'); // V13=2, 5 elim
    play('14', 'B'); // V14=6, 11 elim
    play('15', 'B'); // V15=7, 10 elim
    play('16', 'A'); // V16=9, 15 elim
    play('17', 'A'); // V17=1, P17=4
    play('18', 'A'); // V18=3, P18=8

    // Play 19..20
    expect([byCode('19').teamAId, byCode('19').teamBId]).toEqual(['team_2', 'team_6']);
    expect([byCode('20').teamAId, byCode('20').teamBId]).toEqual(['team_7', 'team_9']);
    play('19', 'A'); // V19=2, 6 elim
    play('20', 'A'); // V20=7, 9 elim

    // Play 21..22 -> losers MUST advance to Jogo 25 (5º e 6º lugar) instead of being eliminated!
    expect([byCode('21').teamAId, byCode('21').teamBId]).toEqual(['team_8', 'team_2']);
    expect([byCode('22').teamAId, byCode('22').teamBId]).toEqual(['team_4', 'team_7']);
    play('21', 'B'); // V21=2, P21=8
    play('22', 'A'); // V22=4, P22=7

    expect([byCode('25').teamAId, byCode('25').teamBId]).toEqual(['team_8', 'team_7']);
    expect(t.bracket!.eliminated.map((e) => e.teamId)).not.toContain('team_8');
    expect(t.bracket!.eliminated.map((e) => e.teamId)).not.toContain('team_7');
    expect(t.bracket!.eliminated).toHaveLength(9);

    // Semifinais: Jogo 23 (V17 x V21 = 1 x 2), Jogo 24 (V18 x V22 = 3 x 4)
    expect([byCode('23').teamAId, byCode('23').teamBId]).toEqual(['team_1', 'team_2']);
    expect([byCode('24').teamAId, byCode('24').teamBId]).toEqual(['team_3', 'team_4']);
    play('23', 'A'); // V23=1, P23=2
    play('24', 'A'); // V24=3, P24=4

    // Play 26 (3º/4º) and 27 (Grande Final) FIRST -> tournament MUST stay 'in_progress' until Jogo 25 (5º/6º) also finishes!
    play('26', 'A'); // 3º=team_2, 4º=team_4
    play('27', 'A'); // 1º=team_1, 2º=team_3
    expect(t.status).toBe('in_progress');

    // Finish Jogo 25 (5º/6º: team_8 vs team_7)
    play('25', 'B'); // 5º=team_7, 6º=team_8
    expect(t.status).toBe('finished');

    expect(t.championId).toBe('team_1');
    expect(t.runnerUpId).toBe('team_3');
    expect(t.thirdPlaceId).toBe('team_2');
    expect(t.fourthPlaceId).toBe('team_4');
    expect(t.fifthPlaceId).toBe('team_7');
    expect(t.sixthPlaceId).toBe('team_8');

    const standings = computeStandings(t);
    expect(standings.slice(0, 6).map((s) => s.team.id)).toEqual([
      'team_1',
      'team_3',
      'team_2',
      'team_4',
      'team_7',
      'team_8',
    ]);
    expect(standings[4].statusLabel).toBe('5º Lugar');
    expect(standings[5].statusLabel).toBe('6º Lugar');

    // Ranked 15-duo seeding check (D1..D4 fixed 1..4, D5..D8 pot 5..8, D9..D12 pot 9..12, D13..D14 pot 13..14, D15=15)
    const ranked15 = makeTeams(15).map((tm, idx) => ({ ...tm, seed: idx + 1 }));
    const rankedStarted = startTournament(
      createTournament({
        name: 'Copa 15 Ranking',
        sport,
        format: 'bracket',
        targetTeamsCount: 15,
        teams: ranked15,
      }),
      { shuffle: true },
    );
    expect(rankedStarted.teams.slice(0, 4).map((tm) => tm.id)).toEqual([
      'team_1',
      'team_2',
      'team_3',
      'team_4',
    ]);
    expect(rankedStarted.teams[14].id).toBe('team_15');
  });
});
