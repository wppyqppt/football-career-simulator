import {
  createGameStateFromDraft,
  createInitialCreationDraft,
} from '../../src/engine/scoutAndCreation';
import {
  createInternationalTournament,
  buildInternationalFixtureForPlayer,
} from '../../src/engine/internationalTournament';
import {
  initLiveMatch,
  buildTacticalInstructionPrompt,
} from '../../src/engine/matchEngine';
import {
  CAUSAL_EVENT_TEMPLATES,
  promoteRetiringMentorsToManagers,
} from '../../src/engine/causalChains';
import { resolveStoryEventChoice } from '../../src/engine/narrativeEngine';
import { startNegotiation } from '../../src/engine/contractAndTransfer';
import { exportSaveToJson } from '../../src/storage/saveDb';
import { SeededRNG } from '../../src/engine/prng';
import { COUNTRIES_MAP } from '../../src/data/countries';
import type { GameState, TransferOffer } from '../../src/engine/types';

export function buildBaseCareerState(seed: string, startYear = 2025): GameState {
  const draft = createInitialCreationDraft('modern', startYear, seed);
  draft.name = '林致远';
  draft.nationality = 'ENG';
  draft.position = 'ST';
  const clubId = draft.generatedProfile!.academyOffers[0].clubId;
  return createGameStateFromDraft(draft, clubId);
}

export function buildFreshCareerJson(seed = 'E2E-FRESH-01'): {
  state: GameState;
  json: string;
} {
  const state = buildBaseCareerState(seed);
  return { state, json: exportSaveToJson(state) };
}

export function buildLegacyV1SaveJson(seed = 'E2E-LEGACY-V1'): string {
  const state = buildBaseCareerState(seed);
  const raw = structuredClone(state) as unknown as Record<string, unknown>;
  raw.schemaVersion = 1;
  delete raw.pendingInternationalTournament;
  delete raw.pendingLoanBuyout;
  const p = raw.player as Record<string, unknown>;
  delete p.discipline;
  delete p.careerMemories;
  delete p.paidTrophyBonusIds;
  delete p.competitionStats;
  delete p.formerClubIds;
  const med = p.medical as Record<string, unknown>;
  delete med.seasonWeeksInjured;
  delete med.cumulativeFatigueWeeks;
  delete med.permanentLoss;
  return JSON.stringify({
    format: 'pitchside-save',
    schemaVersion: 1,
    exportedAt: Date.now() - 86_400_000,
    state: raw,
  });
}

export function buildKeyMatchInjectionJson(seed = 'E2E-INJURY-MATCH'): {
  state: GameState;
  json: string;
} {
  const state = buildBaseCareerState(seed);
  const nextFixture = state.fixtures.find((f) => !f.played)!;
  nextFixture.isKeyMatch = true;
  nextFixture.isDerby = true;
  nextFixture.importance = 5;
  nextFixture.opponentTacticalProfile = 'gegenpress';
  state.week = nextFixture.week;

  // Give player a minor playable-with-injection injury so pre-match medical dilemma appears
  state.player.medical.activeInjury = {
    id: 'inj_e2e_hamstring',
    bodyPart: 'hamstring',
    name: '轻微腿筋拉伤',
    severity: 'minor',
    weeksRemaining: 2,
    totalWeeks: 2,
    canPlayWithInjection: true,
    injectionRiskMultiplier: 2.2,
    sustainedWeek: Math.max(1, state.week - 1),
    sustainedSeason: state.season,
  };

  const club = state.world.clubs[state.player.clubId];
  const opp =
    state.world.clubs[
      nextFixture.isHome ? nextFixture.awayClubId : nextFixture.homeClubId
    ] ?? club;
  const manager =
    Object.values(state.world.managers).find((m) => m.currentClubId === club.id) ??
    Object.values(state.world.managers)[0];

  const rng = new SeededRNG(`${seed}|live_inj`);
  state.activeLiveMatch = initLiveMatch({
    fixture: nextFixture,
    player: state.player,
    club,
    opponent: opp,
    manager,
    rng,
  });

  return { state, json: exportSaveToJson(state) };
}

export function buildLiveMatchTacticalEtJson(seed = 'E2E-LIVE-ET'): {
  state: GameState;
  json: string;
} {
  const state = buildBaseCareerState(seed);
  const nextFixture = state.fixtures.find((f) => !f.played)!;
  nextFixture.competitionType = 'ucl';
  nextFixture.competitionId = 'ucl';
  nextFixture.competitionName = '欧洲冠军联赛';
  nextFixture.roundName = '决赛';
  nextFixture.isKeyMatch = true;
  nextFixture.importance = 5;
  nextFixture.opponentTacticalProfile = 'high_line';
  state.week = nextFixture.week;

  const club = state.world.clubs[state.player.clubId];
  const opp =
    state.world.clubs[
      nextFixture.isHome ? nextFixture.awayClubId : nextFixture.homeClubId
    ] ?? club;
  const manager =
    Object.values(state.world.managers).find((m) => m.currentClubId === club.id) ??
    Object.values(state.world.managers)[0];

  const rng = new SeededRNG(`${seed}|live_et`);
  const liveParams = {
    fixture: nextFixture,
    player: state.player,
    club,
    opponent: opp,
    manager,
    rng,
  };
  const live = initLiveMatch(liveParams);
  live.pendingPreMatchDilemma = null;
  live.minute = 105;
  live.homeScore = 2;
  live.awayScore = 2;
  live.extraTimePlayed = true;
  live.activeInstruction = 'hold_counter';
  live.opponentTacticalProfile = 'high_line';
  live.pendingMoment = buildTacticalInstructionPrompt(105, live, liveParams);
  live.events.push({
    minute: 105,
    type: 'decision',
    isKey: true,
    team: 'player',
    text: '加时赛僵局未破，主帅在场边高声比划临场战术手势！',
    scoreSnapshot: '2 - 2',
  });
  state.activeLiveMatch = live;

  // Populate real Wave 9C causal echo & retired-to-manager mentor via real engine paths (#88 / W9C-13)
  state.season = 2029;
  state.player.age = 22;
  state.player.nationalTeamCaps = 3;
  state.seasonHistory = [
    {
      ...state.player.currentSeasonStats,
      season: 2025,
      clubId: state.player.clubId,
      clubName: club.name,
    },
  ];
  const academyTpl = CAUSAL_EVENT_TEMPLATES.find((t) => t.id === 'causal_academy_letter');
  if (academyTpl && academyTpl.condition(state)) {
    const echoRng = new SeededRNG(`${seed}|causal_echo`);
    state.pendingEvent = academyTpl.build(state, echoRng);
    resolveStoryEventChoice(state, state.pendingEvent.choices[0].id, echoRng);
  }
  const mentor = state.relationships.find((r) => r.type === 'mentor');
  if (mentor) {
    mentor.age = 37;
    mentor.affinity = 72;
    promoteRetiringMentorsToManagers(state);
  }

  return { state, json: exportSaveToJson(state) };
}

export function buildNegotiationAndOffersJson(seed = 'E2E-NEGOTIATION'): {
  state: GameState;
  json: string;
} {
  const state = buildBaseCareerState(seed);
  state.week = 28; // Winter window open
  const clubs = Object.values(state.world.clubs).filter((c) => c.id !== state.player.clubId);
  const targetA = clubs.find((c) => c.reputation >= 80) ?? clubs[0];
  const targetB = clubs.find((c) => c.id !== targetA.id && c.reputation >= 75) ?? clubs[1];
  const leagueA = state.world.leagues[targetA.leagueId];
  const leagueB = state.world.leagues[targetB.leagueId];

  const offerA: TransferOffer = {
    id: 'offer_e2e_a',
    type: 'transfer',
    acquisitionRoute: 'negotiated',
    clubId: targetA.id,
    clubName: targetA.name,
    leagueName: leagueA?.name ?? '顶级联赛',
    countryCode: targetA.countryCode,
    transferFee: 38_000_000,
    initialTerms: {
      ...state.player.contract,
      clubId: targetA.id,
      years: 4,
      weeklyWageGross: Math.max(85_000, state.player.contract.weeklyWageGross * 2),
      weeklyWageNet: Math.max(46_000, Math.round(state.player.contract.weeklyWageGross * 1.1)),
      signingBonus: 1_500_000,
      squadStatus: 'first_team',
      startSeason: state.season,
      endSeason: state.season + 3,
    },
    competitors: [
      {
        name: '卡洛斯·莫雷诺',
        age: 26,
        role: '突前前锋',
        ovrEstimate: '实力略高于你',
        ovrInternal: state.player.ovr + 3,
        radar: { ...state.player.attributes },
      },
    ],
    tacticalFitScore: 84,
    expectedPlayingTimeLabel: '主力轮换竞争',
    continentalQualification: 'UCL',
    clubFinancialHealth: '富裕',
    expiresWeek: 32,
    reasonText: '该豪门正寻找新一代锋线核心。',
  };

  const offerB: TransferOffer = {
    id: 'offer_e2e_b',
    type: 'loan',
    acquisitionRoute: 'negotiated',
    clubId: targetB.id,
    clubName: targetB.name,
    leagueName: leagueB?.name ?? '欧洲联赛',
    countryCode: targetB.countryCode,
    transferFee: 0,
    loanOptionType: 'buy_option',
    loanBuyFee: 22_000_000,
    initialTerms: {
      ...state.player.contract,
      clubId: targetB.id,
      years: 1,
      weeklyWageGross: Math.max(55_000, state.player.contract.weeklyWageGross),
      weeklyWageNet: Math.max(32_000, Math.round(state.player.contract.weeklyWageGross * 0.65)),
      signingBonus: 200_000,
      squadStatus: 'key_player',
      isLoan: true,
      parentClubId: state.player.clubId,
      startSeason: state.season,
      endSeason: state.season,
    },
    competitors: [
      {
        name: '卢卡·里奇',
        age: 22,
        role: '影锋',
        ovrEstimate: '旗鼓相当',
        ovrInternal: state.player.ovr,
        radar: { ...state.player.attributes },
      },
    ],
    tacticalFitScore: 91,
    expectedPlayingTimeLabel: '绝对核心首发',
    continentalQualification: 'UEL',
    clubFinancialHealth: '稳健',
    expiresWeek: 32,
    reasonText: '对方承诺给你充足的出场与核心战术地位。',
  };

  state.pendingOffers = [offerA, offerB];
  state.activeNegotiation = startNegotiation({
    type: 'transfer',
    club: targetA,
    league: leagueA,
    country: COUNTRIES_MAP[targetA.countryCode] ?? COUNTRIES_MAP.ENG,
    player: state.player,
    season: state.season,
    offer: offerA,
    rng: new SeededRNG(`${seed}|neg`),
  });

  return { state, json: exportSaveToJson(state) };
}

export function buildFreeAgentJson(seed = 'E2E-FREE-AGENT'): {
  state: GameState;
  json: string;
} {
  const state = buildBaseCareerState(seed);
  state.player.lastClubId = state.player.clubId;
  state.player.isFreeAgent = true;
  state.player.clubId = '';
  state.player.contract.weeklyWageGross = 0;
  state.player.contract.weeklyWageNet = 0;
  state.player.contract.signingBonus = 0;
  state.player.contract.goalBonus = 0;
  state.player.contract.appearanceFee = 0;
  state.player.contract.trophyBonus = 0;
  state.player.contract.imageRightsPercent = 0;
  return { state, json: exportSaveToJson(state) };
}

export function buildInternationalTournamentJson(seed = 'E2E-WORLD-CUP'): {
  state: GameState;
  json: string;
} {
  const state = buildBaseCareerState(seed, 2025);
  state.week = 48;
  state.player.ovr = 84;
  state.player.reputation = 78;
  state.player.nationalTeamCallUp = true;

  const tournament = createInternationalTournament({
    type: 'world_cup',
    year: 2026,
    player: state.player,
    rng: new SeededRNG(`${seed}|wc2026`),
  });
  state.pendingInternationalTournament = tournament;
  state.world.internationalTournament = tournament;

  const intlFixture = buildInternationalFixtureForPlayer({
    tournament,
    player: state.player,
    season: state.season,
    week: state.week,
  });
  if (intlFixture) {
    state.fixtures.push(intlFixture);
    tournament.activeFixtureId = intlFixture.id;
  }

  return { state, json: exportSaveToJson(state) };
}

export function buildSeasonSummaryJson(seed = 'E2E-SEASON-SUMMARY'): {
  state: GameState;
  json: string;
} {
  const state = buildBaseCareerState(seed);
  const club = state.world.clubs[state.player.clubId];
  const league = state.world.leagues[club.leagueId];
  state.week = 52;
  state.pendingSeasonSummary = {
    season: state.season,
    clubName: club.name,
    leagueName: league.name,
    leagueFinish: 2,
    stats: {
      ...state.player.currentSeasonStats,
      appearances: 36,
      starts: 31,
      minutes: 2820,
      goals: 19,
      assists: 8,
      xg: 16.4,
      xa: 7.2,
      avgRating: 7.58,
      manOfTheMatch: 6,
      endOvr: state.player.ovr + 3,
      trophies: ['国内杯赛冠军'],
    },
    trophiesWon: ['国内杯赛冠军'],
    individualAwards: ['联赛最佳年轻球员'],
    ovrDelta: 3,
    attributeDeltas: {
      pace: 2,
      shooting: 4,
      passing: 2,
      dribbling: 3,
      defending: 0,
      physical: 2,
    },
    traitEvolutions: ['大心脏 → 招牌'],
    narrativeHeadline: '横空出世！超新星用 19 粒进球点亮欧洲赛场',
    narrativeBody: '在历经伤病考验与关键德比历练后，你以惊艳的处子赛季征服了球迷与媒体。',
    contractWarning: '合同仅剩 1 个赛季，夏窗将迎来续约与豪门报价窗口。',
  };

  return { state, json: exportSaveToJson(state) };
}

export function buildStoryEventJson(seed = 'E2E-STORY-EVENT'): {
  state: GameState;
  json: string;
} {
  const state = buildBaseCareerState(seed);
  state.pendingEvent = {
    id: 'evt_e2e_press_conference',
    title: '赛前发布会：媒体追问转会流言',
    category: 'media',
    speakerName: '马丁·泰勒',
    speakerRole: '资深跟队记者',
    body: '多家媒体曝出欧洲豪门已派球探考察你，主帅与看台球迷都在等待你的公开表态。',
    choices: [
      {
        id: 'stay_loyal',
        label: '公开向俱乐部表忠心',
        description: '明确表示只专注于本赛季球队目标。',
        oddsLabel: '十拿九稳',
        effectHint: '主帅信任与球迷好感大幅提升',
      },
      {
        id: 'keep_options',
        label: '外交辞令保留想象空间',
        description: '微笑回应一切交给经纪人处理。',
        oddsLabel: '五五开',
        effectHint: '提升关注度与谈判筹码，略降球迷好感',
      },
    ],
  };
  return { state, json: exportSaveToJson(state) };
}
