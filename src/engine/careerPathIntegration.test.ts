// ============================================================================
// Wave 9D-2 Core Engine Integration Tests (#97, #98, #99)
// Verifies real contract negotiation asymmetry, non-compounding multi-round
// counter-offers, JSON round-trip mid-negotiation, locker-room registration
// boundaries (transfer / bosman / loan / buyout / free agent / retired),
// and zero exact patience-number leaks.
// ============================================================================

import { describe, expect, it } from 'vitest';
import {
  changeClubRegistration,
  openOfferNegotiation,
  openRenewalNegotiation,
  retirePlayerCareer,
  submitNegotiationCounter,
} from './gameController';
import {
  evaluateEmergentCareerPath,
  getCareerPathLockerRoomProfile,
  getCareerPathNegotiationProfile,
  getDistinctSeasonsAtCurrentClub,
} from './careerPaths';
import {
  createInitialCreationDraft,
  createGameStateFromDraft,
} from './scoutAndCreation';
import { SeededRNG } from './prng';
import { updateLockerRoomStatus } from './relationshipsAndLockerRoom';
import type { ContractTerms, GameState, SeasonStats, TransferOffer } from './types';

function makeBaseState(seed = 'WAVE9D2-INT-01'): GameState {
  const draft = createInitialCreationDraft('modern', 2025, seed);
  draft.name = '林远舟';
  draft.nationality = 'ENG';
  const state = createGameStateFromDraft(draft, 'arsenal');
  state.week = 6; // summer transfer window open
  state.player.age = 26;
  state.player.ovr = 84;
  state.player.reputation = 82;
  state.player.contract.endSeason = state.season + 1;
  state.player.contract.weeklyWageGross = 90_000;
  return state;
}

function makeSeasonRow(
  season: number,
  clubId: string,
  clubName: string,
  leagueId: string,
  opts: Partial<SeasonStats> = {},
): SeasonStats {
  return {
    season,
    age: 20 + (season - 2025),
    clubId,
    clubName,
    leagueId,
    leagueName: leagueId,
    isLoan: false,
    appearances: 32,
    starts: 30,
    minutes: 2700,
    goals: 8,
    assists: 9,
    xg: 6.5,
    xa: 7.2,
    avgRating: 7.4,
    manOfTheMatch: 5,
    yellowCards: 4,
    redCards: 0,
    cleanSheets: 10,
    trophies: [],
    leaguePosition: 3,
    endOvr: 82,
    nationalCaps: 5,
    nationalGoals: 1,
    ...opts,
  };
}

function findEliteClubsByDifferentLeagues(state: GameState, excludeClubId: string, count: number): string[] {
  const picked: string[] = [];
  const usedLeagues = new Set<string>();
  const currentClub = state.world.clubs[excludeClubId];
  if (currentClub) usedLeagues.add(currentClub.leagueId);
  for (const club of Object.values(state.world.clubs)) {
    if (club.id === excludeClubId) continue;
    if (club.reputation < 82) continue;
    if (usedLeagues.has(club.leagueId)) continue;
    picked.push(club.id);
    usedLeagues.add(club.leagueId);
    if (picked.length >= count) break;
  }
  return picked;
}

function buildOneClubLegendState(base: GameState): GameState {
  const s = structuredClone(base);
  const club = s.world.clubs[s.player.clubId];
  s.season = 2033;
  s.week = 6;
  s.player.age = 27;
  s.player.contract.startSeason = 2030;
  s.player.contract.endSeason = 2034;
  s.player.formerClubIds = [];
  s.seasonHistory = [];
  for (let yr = 2025; yr <= 2032; yr += 1) {
    s.seasonHistory.push(makeSeasonRow(yr, club.id, club.name, club.leagueId));
  }
  s.player.currentSeasonStats = makeSeasonRow(2033, club.id, club.name, club.leagueId, { appearances: 6 });
  return s;
}

function buildEliteNomadLegendState(base: GameState): GameState {
  const s = structuredClone(base);
  const elites = findEliteClubsByDifferentLeagues(s, s.player.clubId, 3);
  expect(elites.length).toBeGreaterThanOrEqual(3);
  const [c1, c2, c3] = elites.map((id) => s.world.clubs[id]);
  s.season = 2033;
  s.week = 6;
  s.player.age = 27;
  s.player.clubId = c3.id;
  s.player.contract.clubId = c3.id;
  s.player.contract.startSeason = 2031;
  s.player.contract.endSeason = 2034;
  s.player.formerClubIds = [c1.id, c2.id];
  s.seasonHistory = [
    makeSeasonRow(2026, c1.id, c1.name, c1.leagueId, { appearances: 34 }),
    makeSeasonRow(2027, c1.id, c1.name, c1.leagueId, { appearances: 35 }),
    makeSeasonRow(2028, c2.id, c2.name, c2.leagueId, { appearances: 36 }),
    makeSeasonRow(2029, c2.id, c2.name, c2.leagueId, { appearances: 34 }),
    makeSeasonRow(2031, c3.id, c3.name, c3.leagueId, { appearances: 35 }),
    makeSeasonRow(2032, c3.id, c3.name, c3.leagueId, { appearances: 36 }),
  ];
  s.player.currentSeasonStats = makeSeasonRow(2033, c3.id, c3.name, c3.leagueId, { appearances: 6 });
  return s;
}

function makeTransferOffer(state: GameState, targetClubId: string, type: 'transfer' | 'bosman' | 'loan' = 'transfer'): TransferOffer {
  const club = state.world.clubs[targetClubId];
  const league = state.world.leagues[club.leagueId];
  const terms: ContractTerms = {
    clubId: club.id,
    startSeason: type === 'bosman' ? state.season + 1 : state.season,
    endSeason: (type === 'bosman' ? state.season + 1 : state.season) + (type === 'loan' ? 1 : 3),
    years: type === 'loan' ? 1 : 3,
    weeklyWageGross: 110_000,
    weeklyWageNet: 66_000,
    taxRate: 0.4,
    signingBonus: 1_200_000,
    goalBonus: 5_000,
    appearanceFee: 2_000,
    trophyBonus: 350_000,
    annualWageRisePercent: 5,
    releaseClauseType: 'standard',
    releaseClauseAmount: 80_000_000,
    squadStatus: 'first_team',
    imageRightsPercent: 25,
    extensionOption: 'none',
    agentFeePercent: 8,
    isLoan: type === 'loan',
    parentClubId: type === 'loan' ? state.player.clubId : undefined,
  };
  return {
    id: `offer_${type}_${club.id}`,
    clubId: club.id,
    clubName: club.name,
    leagueName: league.name,
    countryCode: club.countryCode,
    type,
    transferFee: type === 'transfer' ? 45_000_000 : 0,
    initialTerms: terms,
    competitors: [],
    tacticalFitScore: 82,
    expectedPlayingTimeLabel: '主力首发',
    continentalQualification: 'UCL',
    clubFinancialHealth: '稳健',
    expiresWeek: state.week + 3,
    reasonText: '重磅引援',
  };
}

describe('Wave 9D-2 Core Engine Integration (#97, #98, #99)', () => {
  it('#98 paired fixed-seed negotiation asymmetry: one_club_icon enjoys stronger renewal leverage while elite_nomad enjoys stronger transfer/bosman signing-bonus & tolerance leverage (with opposite trade-offs)', () => {
    const base = makeBaseState('PAIRED-NEG-01');
    const oneClub = buildOneClubLegendState(base);
    const eliteNomad = buildEliteNomadLegendState(base);

    // Put both at the SAME current club & identical salary/player stats so ONLY emergent career history differs!
    const sharedClubId = eliteNomad.player.clubId;
    const sharedClub = eliteNomad.world.clubs[sharedClubId];
    oneClub.player.clubId = sharedClubId;
    oneClub.player.contract.clubId = sharedClubId;
    oneClub.seasonHistory = oneClub.seasonHistory.map((r) => ({
      ...r,
      clubId: sharedClubId,
      clubName: sharedClub.name,
      leagueId: sharedClub.leagueId,
    }));
    oneClub.player.currentSeasonStats.clubId = sharedClubId;
    oneClub.player.currentSeasonStats.clubName = sharedClub.name;
    oneClub.player.currentSeasonStats.leagueId = sharedClub.leagueId;
    oneClub.prngState = eliteNomad.prngState;

    expect(evaluateEmergentCareerPath(oneClub).pathId).toBe('one_club_icon');
    expect(evaluateEmergentCareerPath(oneClub).stage).toBe('legend');
    expect(evaluateEmergentCareerPath(eliteNomad).pathId).toBe('elite_nomad');
    expect(evaluateEmergentCareerPath(eliteNomad).stage).toBe('legend');

    // 1. Renewal opening offer & counter-offer: one_club_icon > elite_nomad
    const oneClubRen = openRenewalNegotiation(oneClub);
    const nomadRen = openRenewalNegotiation(eliteNomad);
    expect(oneClubRen.state.activeNegotiation).not.toBeNull();
    expect(nomadRen.state.activeNegotiation).not.toBeNull();
    expect(oneClubRen.state.activeNegotiation!.clubOffer.weeklyWageGross).toBeGreaterThan(
      nomadRen.state.activeNegotiation!.clubOffer.weeklyWageGross,
    );
    expect(oneClubRen.state.activeNegotiation!.history[0].summary).toContain('一人一城');
    expect(nomadRen.state.activeNegotiation!.history[0].summary).toContain('频繁转会');

    // Aggressive identical counter-offer on renewal -> one_club_icon loses less patience or accepts more easily
    const baseOfferWage = nomadRen.state.activeNegotiation!.clubOffer.weeklyWageGross;
    const toughRenewalDemand: ContractTerms = {
      ...nomadRen.state.activeNegotiation!.clubOffer,
      weeklyWageGross: Math.round(baseOfferWage * 1.45),
      signingBonus: nomadRen.state.activeNegotiation!.clubOffer.signingBonus * 3,
    };
    const oneClubCounter = submitNegotiationCounter(oneClubRen.state, toughRenewalDemand);
    const nomadCounter = submitNegotiationCounter(nomadRen.state, toughRenewalDemand);
    const oneClubLoss =
      oneClubRen.state.activeNegotiation!.patience -
      (oneClubCounter.state.activeNegotiation?.patience ?? oneClubRen.state.activeNegotiation!.patience);
    const nomadLoss =
      nomadRen.state.activeNegotiation!.patience -
      (nomadCounter.state.activeNegotiation?.patience ?? nomadRen.state.activeNegotiation!.patience);
    expect(oneClubLoss).toBeLessThan(nomadLoss);

    // Zero exact patience numbers leaked in club counter summaries (Codex Stage 2 fix!)
    for (const item of [
      ...(oneClubCounter.state.activeNegotiation?.history ?? []),
      ...(nomadCounter.state.activeNegotiation?.history ?? []),
    ]) {
      expect(item.summary).not.toMatch(/耐心骤降\s*\d+/);
    }

    // 2. Transfer offer to a 4th elite club: elite_nomad > one_club_icon on signing bonus & tolerance!
    const [buyerId] = findEliteClubsByDifferentLeagues(eliteNomad, sharedClubId, 1);
    const transferOffer = makeTransferOffer(eliteNomad, buyerId, 'transfer');
    oneClub.pendingOffers = [structuredClone(transferOffer)];
    eliteNomad.pendingOffers = [structuredClone(transferOffer)];

    const oneClubTr = openOfferNegotiation(oneClub, transferOffer.id);
    const nomadTr = openOfferNegotiation(eliteNomad, transferOffer.id);
    expect(nomadTr.state.activeNegotiation!.clubOffer.signingBonus).toBeGreaterThan(
      oneClubTr.state.activeNegotiation!.clubOffer.signingBonus,
    );
    expect(nomadTr.state.activeNegotiation!.history[0].summary).toContain('跨联赛征战豪门');

    // 3. Loan offer remains strictly neutral for BOTH paths (#98)
    const loanOffer = makeTransferOffer(eliteNomad, buyerId, 'loan');
    oneClub.pendingOffers = [structuredClone(loanOffer)];
    eliteNomad.pendingOffers = [structuredClone(loanOffer)];
    const oneClubLoan = openOfferNegotiation(oneClub, loanOffer.id);
    const nomadLoan = openOfferNegotiation(eliteNomad, loanOffer.id);
    expect(nomadLoan.state.activeNegotiation!.clubOffer.signingBonus).toBe(
      oneClubLoan.state.activeNegotiation!.clubOffer.signingBonus,
    );
    expect(getCareerPathNegotiationProfile(eliteNomad, 'loan', buyerId).toleranceDelta).toBe(0);
  });

  it('#98 JSON round-trip mid-negotiation determinism & zero multi-round compounding', () => {
    const base = makeBaseState('ROUNDTRIP-NEG-02');
    const nomad = buildEliteNomadLegendState(base);
    const [buyerId] = findEliteClubsByDifferentLeagues(nomad, nomad.player.clubId, 1);
    const offer = makeTransferOffer(nomad, buyerId, 'transfer');
    nomad.pendingOffers = [offer];

    const opened = openOfferNegotiation(nomad, offer.id).state;
    const roundTripped = JSON.parse(JSON.stringify(opened)) as GameState;

    const demand: ContractTerms = {
      ...opened.activeNegotiation!.clubOffer,
      weeklyWageGross: Math.round(opened.activeNegotiation!.clubOffer.weeklyWageGross * 1.25),
      signingBonus: Math.round(opened.activeNegotiation!.clubOffer.signingBonus * 1.35),
    };

    const resA = submitNegotiationCounter(opened, demand);
    const resB = submitNegotiationCounter(roundTripped, demand);
    expect(resA.outcome).toBe(resB.outcome);
    expect(resA.message).toBe(resB.message);
    expect(resA.state.activeNegotiation?.patience).toBe(resB.state.activeNegotiation?.patience);
    expect(resA.state.activeNegotiation?.clubOffer).toEqual(resB.state.activeNegotiation?.clubOffer);

    // Multi-round signing bonus ceiling never compounds exponentially (even across consecutive rounds!)
    const firstOfferBonus = opened.activeNegotiation!.clubOffer.signingBonus;
    expect(firstOfferBonus).toBeGreaterThanOrEqual(offer.initialTerms.signingBonus);
    expect(firstOfferBonus).toBeLessThanOrEqual(offer.initialTerms.signingBonus * 1.3);
    if (resA.state.activeNegotiation && resA.state.activeNegotiation.status === 'active') {
      const resRound2 = submitNegotiationCounter(resA.state, demand);
      if (resRound2.state.activeNegotiation) {
        expect(resRound2.state.activeNegotiation.clubOffer.signingBonus).toBeLessThanOrEqual(
          demand.signingBonus,
        );
      }
    }
  });

  it('#99 locker-room & registration boundaries: elite_nomad arrival floor applies non-stacking Math.max ONLY on permanent club transfers (not loan/free_agent/retired), and one_club_icon standing delta is transient', () => {
    const base = makeBaseState('LOCKER-BOUNDARY-03');
    const nomad = buildEliteNomadLegendState(base);
    const [buyerId] = findEliteClubsByDifferentLeagues(nomad, nomad.player.clubId, 1);
    const buyerOffer = makeTransferOffer(nomad, buyerId, 'transfer');

    // A. Permanent transfer as legend elite_nomad -> arrival support floor = 58 (non-stacking Math.max(46, 58))
    const transferred = structuredClone(nomad);
    const resTr = changeClubRegistration(
      transferred,
      {
        kind: 'transfer',
        targetClubId: buyerId,
        agreedTerms: buyerOffer.initialTerms,
        transferFee: buyerOffer.transferFee,
      },
      new SeededRNG('tr-1'),
    );
    expect(resTr.rejected).toBeFalsy();
    expect(transferred.player.lockerRoom.dressingRoomSupport).toBe(58);

    // B. Loan move -> strictly standard 46 (NO elite_nomad arrival bonus on loan!)
    const loaned = structuredClone(nomad);
    const loanOffer = makeTransferOffer(nomad, buyerId, 'loan');
    changeClubRegistration(
      loaned,
      {
        kind: 'loan',
        targetClubId: buyerId,
        agreedTerms: loanOffer.initialTerms,
      },
      new SeededRNG('loan-1'),
    );
    expect(loaned.player.lockerRoom.dressingRoomSupport).toBe(46);

    // C. Free agent signing -> neutral 46 (free agent never gets active club path bonus!)
    const freeAgent = structuredClone(nomad);
    freeAgent.player.isFreeAgent = true;
    expect(getCareerPathLockerRoomProfile(freeAgent, 0).arrivalSupportFloor).toBe(0);
    changeClubRegistration(
      freeAgent,
      {
        kind: 'free_agent_signing',
        targetClubId: buyerId,
        agreedTerms: buyerOffer.initialTerms,
      },
      new SeededRNG('fa-1'),
    );
    expect(freeAgent.player.lockerRoom.dressingRoomSupport).toBe(46);

    // D. Retired player -> 100% no-op & neutral profiles (#12, #22, #99)
    const retired = retirePlayerCareer(nomad, '体面告别').state;
    expect(getCareerPathNegotiationProfile(retired, 'transfer', buyerId).toleranceDelta).toBe(0);
    expect(getCareerPathLockerRoomProfile(retired, 0).arrivalSupportFloor).toBe(0);
    expect(getCareerPathLockerRoomProfile(retired, 5).standingScoreDelta).toBe(0);

    // E. One-club icon transient standing delta boosts locker room tier without persisting any hidden standingScore field
    const oneClub = buildOneClubLegendState(base);
    const club = oneClub.world.clubs[oneClub.player.clubId];
    oneClub.player.lockerRoom.dressingRoomSupport = 62;
    oneClub.player.mental.leadership = 66;
    const profile = getCareerPathLockerRoomProfile(oneClub, 8);
    expect(profile.standingScoreDelta).toBe(7);
    const neutralCopy = structuredClone(oneClub);
    updateLockerRoomStatus(neutralCopy.player, club, 8, 0);
    updateLockerRoomStatus(oneClub.player, club, 8, profile.standingScoreDelta);
    expect('standingScore' in oneClub.player.lockerRoom).toBe(false);
    expect(oneClub.player.lockerRoom.tier).toBeDefined();
  });

  it('Codex R1 P1-01 & P2-02: end-of-season post-merge season 1 triggers elite_nomad -3 standingScoreDelta (recovering to 0 in season 2), and loan_buyout immediately revokes one_club_icon even at 0 apps', () => {
    const base = makeBaseState('CODEX-R1-CLOSURES');
    const elites = findEliteClubsByDifferentLeagues(base, base.player.clubId, 2);
    const [c1, c2] = elites.map((id) => base.world.clubs[id]);

    // P1-01: Simulate exact finalizeSeasonAndAdvance order where current season is ALREADY pushed to seasonHistory!
    const nomadS1 = structuredClone(base);
    nomadS1.season = 2027;
    nomadS1.player.clubId = c2.id;
    nomadS1.player.contract.clubId = c2.id;
    nomadS1.player.formerClubIds = [c1.id];
    const s1RowAtC2 = makeSeasonRow(2027, c2.id, c2.name, c2.leagueId, { appearances: 30 });
    nomadS1.seasonHistory = [
      makeSeasonRow(2026, c1.id, c1.name, c1.leagueId, { appearances: 36 }),
    ];
    nomadS1.player.currentSeasonStats = structuredClone(s1RowAtC2);

    // Pre-merge: Season 1 at c2 -> distinct seasons = 1 -> standingScoreDelta = -3
    expect(getDistinctSeasonsAtCurrentClub(nomadS1)).toBe(1);
    expect(getCareerPathLockerRoomProfile(nomadS1, getDistinctSeasonsAtCurrentClub(nomadS1)).standingScoreDelta).toBe(-3);

    // Post-merge (exact finalizeSeasonAndAdvance order!): current season already pushed into seasonHistory
    nomadS1.seasonHistory.push(structuredClone(s1RowAtC2));
    expect(getDistinctSeasonsAtCurrentClub(nomadS1)).toBe(1);
    expect(getCareerPathLockerRoomProfile(nomadS1, getDistinctSeasonsAtCurrentClub(nomadS1)).standingScoreDelta).toBe(-3);

    // JSON round-trip preserves exact -3 delta
    const roundTrippedS1 = JSON.parse(JSON.stringify(nomadS1)) as GameState;
    expect(getCareerPathLockerRoomProfile(roundTrippedS1, getDistinctSeasonsAtCurrentClub(roundTrippedS1)).standingScoreDelta).toBe(-3);

    // Season 2 at c2 -> distinct seasons = 2 -> standingScoreDelta recovers to 0!
    const nomadS2 = structuredClone(nomadS1);
    nomadS2.season = 2028;
    const s2RowAtC2 = makeSeasonRow(2028, c2.id, c2.name, c2.leagueId, { appearances: 32 });
    nomadS2.seasonHistory.push(structuredClone(s2RowAtC2));
    nomadS2.player.currentSeasonStats = structuredClone(s2RowAtC2);
    expect(getDistinctSeasonsAtCurrentClub(nomadS2)).toBe(2);
    expect(getCareerPathLockerRoomProfile(nomadS2, getDistinctSeasonsAtCurrentClub(nomadS2)).standingScoreDelta).toBe(0);

    // P2-02: 5-season one_club_icon loaned to c2 (15 apps) -> still one_club_icon during loan,
    // then real loan_buyout -> immediately revokes one_club_icon even at 0 apps at c2!
    const loyal = structuredClone(base);
    const homeClub = loyal.world.clubs[loyal.player.clubId];
    loyal.season = 2030;
    loyal.player.formerClubIds = [];
    loyal.seasonHistory = [
      makeSeasonRow(2025, homeClub.id, homeClub.name, homeClub.leagueId, { appearances: 20 }),
      makeSeasonRow(2026, homeClub.id, homeClub.name, homeClub.leagueId, { appearances: 20 }),
      makeSeasonRow(2027, homeClub.id, homeClub.name, homeClub.leagueId, { appearances: 20 }),
      makeSeasonRow(2028, homeClub.id, homeClub.name, homeClub.leagueId, { appearances: 20 }),
      makeSeasonRow(2029, homeClub.id, homeClub.name, homeClub.leagueId, { appearances: 20 }),
    ];
    loyal.player.currentSeasonStats = makeSeasonRow(2030, homeClub.id, homeClub.name, homeClub.leagueId, { appearances: 0 });
    expect(evaluateEmergentCareerPath(loyal).pathId).toBe('one_club_icon');

    const loanOffer = makeTransferOffer(loyal, c2.id, 'loan');
    changeClubRegistration(
      loyal,
      { kind: 'loan', targetClubId: c2.id, agreedTerms: loanOffer.initialTerms },
      new SeededRNG('p202-loan'),
    );
    loyal.seasonHistory.push(
      makeSeasonRow(2030, c2.id, c2.name, c2.leagueId, { isLoan: true, appearances: 15 }),
    );
    expect(evaluateEmergentCareerPath(loyal).pathId).toBe('one_club_icon');

    // Execute real loan_buyout -> permanent registration at c2 with 0 new permanent apps!
    const buyoutTerms = makeTransferOffer(loyal, c2.id, 'transfer').initialTerms;
    const buyoutRes = changeClubRegistration(
      loyal,
      { kind: 'loan_buyout', targetClubId: c2.id, agreedTerms: buyoutTerms, loanBuyFee: 25_000_000 },
      new SeededRNG('p202-buyout'),
    );
    expect(buyoutRes.rejected).toBeFalsy();
    expect(loyal.player.clubId).toBe(c2.id);
    expect(loyal.player.contract.isLoan).toBeFalsy();
    expect(evaluateEmergentCareerPath(loyal).pathId).not.toBe('one_club_icon');
  });
});
