// ============================================================================
// Pure TypeScript Engine: Contracts, Negotiations, Transfers, Bosman & Finances
// Zero React/DOM/Data imports — strictly decoupled simulation core
// ============================================================================

import type {
  AcquisitionRoute,
  AgentEntity,
  ClubData,
  CompetitorSnapshot,
  ContractTerms,
  CoreAttributes,
  CountryData,
  GameState,
  LeagueData,
  LifestyleTier,
  LoanOptionType,
  NegotiationLogItem,
  NegotiationSession,
  PendingLoanBuyout,
  PlayerState,
  ReleaseClauseType,
  SquadStatus,
  TacticalStyle,
  TransferOffer,
  WinterExitPath,
} from './types';
import {
  LIFESTYLE_META,
  SQUAD_STATUS_META,
  calculateContractEndSeason,
  clamp,
  getRegisteredClubId,
  hasActiveClubRegistration,
  isSummerWindow,
  isTransferWindowOpen,
  isWinterWindow,
} from './constants';
import { SeededRNG } from './prng';
import type { CareerPathNegotiationProfile } from './careerPaths';

// ============================================================================
// Constants & Helpers
// ============================================================================

export type PrivateStaffType = 'physio' | 'fitnessCoach' | 'prTeam';

export const PRIVATE_STAFF_UPGRADE_COSTS: Record<PrivateStaffType, [number, number, number]> = {
  physio: [35_000, 120_000, 380_000],
  fitnessCoach: [30_000, 105_000, 340_000],
  prTeam: [40_000, 140_000, 420_000],
};

export const PRIVATE_STAFF_WEEKLY_FEES: Record<PrivateStaffType, [number, number, number, number]> = {
  physio: [0, 800, 2_200, 5_500],
  fitnessCoach: [0, 700, 2_000, 5_000],
  prTeam: [0, 900, 2_600, 6_500],
};

const PRIVATE_STAFF_LABELS: Record<PrivateStaffType, string> = {
  physio: '私人理疗师',
  fitnessCoach: '私人体能教练',
  prTeam: '私人公关团队',
};

const BUDGET_WAGE_MULTIPLIERS: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 0.36,
  2: 0.58,
  3: 0.9,
  4: 1.32,
  5: 1.85,
};

const STATUS_LIST: SquadStatus[] = ['youth', 'impact_sub', 'rotation', 'first_team', 'key_player'];

function roundWage(amount: number): number {
  if (amount <= 300) return 300;
  if (amount < 2_000) return Math.round(amount / 50) * 50;
  if (amount < 20_000) return Math.round(amount / 100) * 100;
  if (amount < 100_000) return Math.round(amount / 500) * 500;
  return Math.round(amount / 1_000) * 1_000;
}

function roundTransferMoney(amount: number): number {
  if (amount <= 0) return 0;
  if (amount < 1_000_000) return Math.round(amount / 50_000) * 50_000;
  if (amount < 10_000_000) return Math.round(amount / 250_000) * 250_000;
  if (amount < 100_000_000) return Math.round(amount / 1_000_000) * 1_000_000;
  return Math.round(amount / 5_000_000) * 5_000_000;
}

export function getClubAverageRating(club: ClubData): number {
  return club.attack * 0.35 + club.midfield * 0.35 + club.defense * 0.3;
}

export function inferExpectedSquadStatus(player: PlayerState, club: ClubData): SquadStatus {
  const clubAvg = getClubAverageRating(club);
  const diff = player.ovr - clubAvg;
  if (diff >= 5) return 'key_player';
  if (diff >= -1) return 'first_team';
  if (diff >= -7) return 'rotation';
  if (diff >= -13 || player.age >= 21) return 'impact_sub';
  return 'youth';
}

function cloneContractTerms(terms: ContractTerms): ContractTerms {
  return { ...terms };
}

function syncNetWage(terms: ContractTerms, taxRate: number): ContractTerms {
  const safeTax = clamp(taxRate, 0, 0.75);
  return {
    ...terms,
    taxRate: safeTax,
    weeklyWageNet: computeNetWage(terms.weeklyWageGross, safeTax),
  };
}

// ============================================================================
// Tax, Valuation & Release Clause Calculations
// ============================================================================

export function computeNetWage(gross: number, taxRate: number): number {
  const safeGross = Math.max(0, gross);
  const safeTax = clamp(taxRate, 0, 0.75);
  return Math.max(0, Math.round(safeGross * (1 - safeTax)));
}

export function estimatePlayerMarketValue(player: PlayerState, league?: LeagueData): number {
  const ovr = clamp(player.ovr, 40, 99);
  const baseValue = Math.pow(Math.max(1, ovr - 42), 3.25) * 42;
  let ageFactor = 1.0;
  if (player.age <= 20) ageFactor = 1.38;
  else if (player.age <= 24) ageFactor = 1.25;
  else if (player.age <= 27) ageFactor = 1.1;
  else if (player.age <= 29) ageFactor = 0.92;
  else if (player.age <= 31) ageFactor = 0.68;
  else if (player.age <= 34) ageFactor = 0.42;
  else ageFactor = 0.22;

  const repFactor = 0.8 + player.reputation / 200;
  const leagueFactor = league ? 0.65 + league.reputation / 180 : 1.0;
  const raw = Math.max(150_000, baseValue * ageFactor * repFactor * leagueFactor);
  return roundTransferMoney(raw);
}

export function estimateFairWeeklyWage(
  player: PlayerState,
  club: ClubData,
  league: LeagueData,
  country?: CountryData,
): number {
  const ovr = clamp(player.ovr, 40, 99);
  // Realistic exponential curve across tiers:
  // OVR 55 -> ~€1.2k, 65 -> ~€6.5k, 75 -> ~€32k, 82 -> ~€90k, 88 -> ~€200k, 92 -> ~€320k
  const normalized = Math.max(0, ovr - 45);
  const baseByOvr = 350 + Math.pow(normalized, 2.72) * 5.6;

  const budgetMult = BUDGET_WAGE_MULTIPLIERS[club.budgetTier] ?? 1.0;
  const leaguePremium = league.rules.wagePremiumMultiplier ?? 1.0;
  const leagueRepMult = 0.58 + league.reputation / 145;
  const playerRepMult = 0.78 + player.reputation / 230;
  const statusWeight = SQUAD_STATUS_META[inferExpectedSquadStatus(player, club)].wageWeight;

  let ageMult = 1.0;
  if (player.age <= 18) ageMult = 0.58;
  else if (player.age <= 20) ageMult = 0.78;
  else if (player.age <= 23) ageMult = 0.96;
  else if (player.age <= 29) ageMult = 1.08;
  else if (player.age <= 32) ageMult = 0.95;
  else ageMult = 0.78;

  const commercialMult = country ? 0.9 + country.commercialMarket / 500 : 1.0;
  // Slightly higher gross in heavy-tax jurisdictions to remain competitive
  const taxGrossUp = country ? 1 + clamp(country.taxRate, 0, 0.6) * 0.2 : 1.0;

  const estimate =
    baseByOvr *
    budgetMult *
    leaguePremium *
    leagueRepMult *
    playerRepMult *
    (0.75 + statusWeight * 0.25) *
    ageMult *
    commercialMult *
    taxGrossUp;

  return roundWage(clamp(estimate, 300, 1_500_000));
}

export function calculateReleaseClauseDefault(
  player: PlayerState,
  club: ClubData,
  league: LeagueData,
): { type: ReleaseClauseType; amount: number } {
  const mandate = league.rules.releaseClauseMandate;
  const marketVal = Math.max(player.marketValue || 0, estimatePlayerMarketValue(player, league));

  if (mandate === 'mandatory') {
    // LaLiga / LaLiga2 etc.: mandatory release clause — clubs protect stars aggressively
    const protectionMult =
      club.budgetTier === 5 ? 6.5 : club.budgetTier === 4 ? 3.8 : club.budgetTier === 3 ? 2.6 : 2.1;
    const youngPremium = player.age <= 21 ? 1.35 : player.age <= 24 ? 1.15 : 1.0;
    const raw = marketVal * protectionMult * youngPremium;
    const minClause = club.budgetTier >= 4 ? 20_000_000 : club.budgetTier === 3 ? 8_000_000 : 2_000_000;
    return {
      type: 'standard',
      amount: Math.min(1_000_000_000, Math.max(minClause, roundTransferMoney(raw))),
    };
  }

  if (mandate === 'common') {
    // Liga Portugal etc.: common high release clauses
    const protectionMult = club.budgetTier >= 4 ? 3.2 : 2.3;
    const youngPremium = player.age <= 22 ? 1.25 : 1.0;
    const raw = marketVal * protectionMult * youngPremium;
    const minClause = club.budgetTier >= 4 ? 15_000_000 : 5_000_000;
    return {
      type: 'standard',
      amount: Math.min(300_000_000, Math.max(minClause, roundTransferMoney(raw))),
    };
  }

  // Premier League, Bundesliga, Serie A, etc.: rarely used by default
  return { type: 'none', amount: 0 };
}

function buildBaselineContractTerms(
  player: PlayerState,
  club: ClubData,
  league: LeagueData,
  country: CountryData,
  season: number,
  options: {
    type: 'renewal' | 'transfer' | 'loan' | 'bosman';
    wageGross: number;
    years: number;
    squadStatus: SquadStatus;
    loanOptionType?: LoanOptionType;
    loanBuyFee?: number;
  },
): ContractTerms {
  const { type, wageGross, years, squadStatus } = options;
  const taxRate = clamp(country.taxRate, 0, 0.75);
  const clause =
    type === 'loan'
      ? { type: 'none' as ReleaseClauseType, amount: 0 }
      : calculateReleaseClauseDefault(player, club, league);
  const startSeason = type === 'bosman' ? season + 1 : season;

  const signingBonusMult = type === 'bosman' ? 18 : type === 'transfer' ? 6 : type === 'renewal' ? 4 : 0;
  const signingBonus = roundTransferMoney(wageGross * signingBonusMult * (0.6 + club.budgetTier * 0.1));
  const goalBonus = roundWage(wageGross * (player.position === 'GK' || player.position === 'CB' ? 0.08 : 0.11));
  const appearanceFee = roundWage(wageGross * 0.07);
  const trophyBonus = roundTransferMoney(wageGross * (club.budgetTier >= 4 ? 16 : 9));

  return {
    clubId: club.id,
    years: clamp(Math.round(years), 1, 5),
    weeklyWageGross: roundWage(wageGross),
    taxRate,
    weeklyWageNet: computeNetWage(wageGross, taxRate),
    signingBonus,
    agentFeePercent: clamp(Math.round(player.agent.commissionPercent), 2, 20),
    squadStatus,
    releaseClauseType: clause.type,
    releaseClauseAmount: clause.amount,
    goalBonus,
    appearanceFee,
    trophyBonus,
    annualWageRisePercent: type === 'loan' ? 0 : clamp(club.budgetTier >= 4 ? 5 : 3, 0, 15),
    imageRightsPercent: clamp(player.reputation >= 80 ? 60 : player.reputation >= 60 ? 45 : 30, 0, 100),
    extensionOption: type === 'loan' ? 'none' : player.age <= 21 ? 'club_1yr' : 'none',
    startSeason,
    endSeason: calculateContractEndSeason(startSeason, clamp(Math.round(years), 1, 5)),
    ...(type === 'loan'
      ? {
          isLoan: true,
          parentClubId: getRegisteredClubId(player) ?? player.clubId,
          loanOptionType: options.loanOptionType ?? 'pure',
          loanBuyFee: options.loanBuyFee ?? 0,
        }
      : {}),
  };
}

// ============================================================================
// Multi-Round Contract Negotiation Table
// ============================================================================

export interface StartNegotiationParams {
  id?: string;
  type: 'renewal' | 'transfer' | 'loan' | 'bosman';
  player: PlayerState;
  club: ClubData;
  league: LeagueData;
  country: CountryData;
  season: number;
  week?: number;
  rng?: SeededRNG;
  offer?: TransferOffer;
  transferFee?: number;
  loanOptionType?: LoanOptionType;
  loanBuyFee?: number;
  careerPathProfile?: CareerPathNegotiationProfile;
}

export function startNegotiation(params: StartNegotiationParams): NegotiationSession {
  const { player, club, league, country, season, type, offer, careerPathProfile } = params;
  const rng = params.rng ?? new SeededRNG(`${player.name}-${club.id}-${season}-${params.week ?? 1}`);

  const fairWage = estimateFairWeeklyWage(player, club, league, country);
  const expectedStatus = inferExpectedSquadStatus(player, club);
  const agentSkill = clamp(player.agent.negotiation, 1, 100);
  const agentGreed = clamp(player.agent.greed, 1, 100);
  const pathRenewalFloorMult =
    type === 'renewal' && careerPathProfile
      ? clamp(careerPathProfile.renewalWageFloorMultiplier, 1, 1.12)
      : 1;
  const pathSigningBonusMult =
    (type === 'transfer' || type === 'bosman') && careerPathProfile
      ? clamp(careerPathProfile.signingBonusMultiplier, 1, 1.25)
      : 1;

  let clubOffer: ContractTerms;
  if (offer) {
    clubOffer = syncNetWage(cloneContractTerms(offer.initialTerms), country.taxRate);
    if (pathSigningBonusMult > 1) {
      const baseBonus = Math.max(0, offer.initialTerms.signingBonus);
      const bonusCap = Math.max(baseBonus, fairWage * (type === 'bosman' ? 28 : 14));
      clubOffer = syncNetWage(
        {
          ...clubOffer,
          signingBonus: roundTransferMoney(Math.min(baseBonus * pathSigningBonusMult, bonusCap)),
        },
        country.taxRate,
      );
    }
  } else {
    const openingDiscount =
      type === 'bosman' ? 0.9 : type === 'transfer' ? 0.86 : type === 'loan' ? 0.82 : 0.84;
    const years =
      type === 'loan'
        ? 1
        : player.age <= 22
          ? 4
          : player.age <= 28
            ? 3
            : player.age <= 31
              ? 2
              : 1;
    let openingWage = fairWage * openingDiscount * rng.range(0.96, 1.04);
    let openingStatus: SquadStatus = expectedStatus;
    let renewalWageFloor = 0;

    if (type === 'renewal') {
      const currentWage = player.contract.weeklyWageGross;
      const retentionFloor = currentWage * (player.age >= 33 ? 0.72 : 0.92);
      const fairFloor = fairWage * 0.92;
      renewalWageFloor = Math.max(fairFloor, retentionFloor) * pathRenewalFloorMult;
      openingWage = Math.max(openingWage, renewalWageFloor);

      // Avoid dropping promised squad status by more than 1 tier unless long-term severe injury or serious decline
      const hasSevereLongInjury =
        Boolean(player.medical.activeInjury) &&
        (player.medical.activeInjury!.weeksRemaining >= 12 ||
          player.medical.activeInjury!.totalWeeks >= 16);
      const hasSevereDecline =
        player.age >= 32 && player.ovr < getClubAverageRating(club) - 8;

      if (!hasSevereLongInjury && !hasSevereDecline) {
        const currentIdx = STATUS_LIST.indexOf(player.contract.squadStatus);
        const expectedIdx = STATUS_LIST.indexOf(expectedStatus);
        if (currentIdx >= 0 && expectedIdx >= 0 && expectedIdx < currentIdx - 1) {
          openingStatus = STATUS_LIST[currentIdx - 1];
        }
      }
    }

    let wageGross = roundWage(openingWage);
    if (type === 'renewal' && wageGross < renewalWageFloor) {
      const step =
        wageGross < 2_000
          ? 50
          : wageGross < 20_000
            ? 100
            : wageGross < 100_000
              ? 500
              : 1_000;
      wageGross = Math.ceil(renewalWageFloor / step) * step;
    }

    clubOffer = buildBaselineContractTerms(player, club, league, country, season, {
      type,
      wageGross,
      years,
      squadStatus: openingStatus,
      loanOptionType: params.loanOptionType,
      loanBuyFee: params.loanBuyFee,
    });
  }

  // Leverage assessment
  const seasonsLeft = Math.max(0, player.contract.endSeason - season);
  const leverageScore =
    (type === 'bosman' ? 28 : seasonsLeft <= 0 ? 22 : seasonsLeft === 1 ? 10 : 0) +
    (player.ovr > getClubAverageRating(club) ? 14 : 0) +
    (player.lockerRoom.promiseTracker.justifiedTransferUnlocked ? 12 : 0) +
    (player.reputation >= 75 ? 10 : 0) +
    Math.round((agentSkill - 50) * 0.25);

  const recommendedWageGross = roundWage(
    Math.max(
      clubOffer.weeklyWageGross * 1.06,
      fairWage * clamp(1.0 + leverageScore * 0.004 + (agentGreed - 50) * 0.001, 0.95, 1.28),
    ),
  );
  const baseStatusForRec = type === 'renewal' ? clubOffer.squadStatus : expectedStatus;
  const recommendedStatusIndex = Math.min(
    STATUS_LIST.length - 1,
    STATUS_LIST.indexOf(baseStatusForRec) + (leverageScore >= 28 ? 1 : 0),
  );
  const recommendedStatus = STATUS_LIST[Math.max(0, recommendedStatusIndex)];

  const leverageNote =
    type === 'bosman'
      ? '免签身份为你带来极强议价筹码，建议重点争取高额签字费与核心地位承诺。'
      : seasonsLeft <= 0
        ? '合同即将到期，俱乐部担心人财两空，你的续约议价权极高。'
        : player.lockerRoom.promiseTracker.justifiedTransferUnlocked
          ? '俱乐部违背过出场承诺，舆论和规则都站在你这一边。'
          : player.ovr >= getClubAverageRating(club) + 4
            ? '你的实力已是队内顶尖水准，在核心条款上无需过度妥协。'
            : '目前谈判筹码相对均衡，建议围绕周薪、奖金与解约金稳步拉锯。';

  const clauseNote =
    league.rules.releaseClauseMandate === 'mandatory'
      ? `${league.shortName}规定必须设置解约金条款，请注意金额合理性。`
      : league.rules.releaseClauseMandate === 'common'
        ? `${league.shortName}惯例设置较高解约金，你可尝试争取欧冠专属条款降低门槛。`
        : `${league.shortName}较少设解约金，强行要求较低解约金将明显消耗对方耐心。`;

  const agentAssessment = `经纪人${player.agent.name}估值：合理周薪约 €${recommendedWageGross.toLocaleString()}/周（税前）。${clauseNote}`;

  const playerDemand: ContractTerms = syncNetWage(
    {
      ...cloneContractTerms(clubOffer),
      weeklyWageGross: recommendedWageGross,
      squadStatus: recommendedStatus,
      signingBonus: roundTransferMoney(
        clubOffer.signingBonus * (type === 'bosman' ? 1.25 : 1.15),
      ),
      agentFeePercent: clamp(
        Math.max(clubOffer.agentFeePercent, Math.round(player.agent.commissionPercent + (agentGreed > 70 ? 2 : 0))),
        2,
        20,
      ),
    },
    country.taxRate,
  );

  const basePatience = clamp(
    Math.round(74 + leverageScore * 0.25 + (agentSkill - 50) * 0.18 + rng.int(-4, 6)),
    55,
    100,
  );

  const sessionId =
    params.id ?? `neg_${club.id}_${season}_${params.week ?? 1}_${rng.int(1000, 9999)}`;

  const clubPathSuffix =
    careerPathProfile?.qualitativeClubNote ? ` ${careerPathProfile.qualitativeClubNote}` : '';
  const history: NegotiationLogItem[] = [
    {
      round: 1,
      actor: 'club',
      summary: `${club.name}提交首轮报价：${clubOffer.years}年合同，税前 €${clubOffer.weeklyWageGross.toLocaleString()}/周，承诺地位「${SQUAD_STATUS_META[clubOffer.squadStatus].label}」。${clubPathSuffix}`,
      patienceDelta: 0,
    },
    {
      round: 1,
      actor: 'agent',
      summary: agentAssessment,
      patienceDelta: 0,
    },
  ];

  return {
    id: sessionId,
    type,
    clubId: club.id,
    clubName: club.name,
    patience: basePatience,
    round: 1,
    status: 'active',
    clubOffer,
    playerDemand,
    agentAdvice: {
      recommendedWageGross,
      recommendedStatus,
      assessment: agentAssessment,
      leverageNote,
    },
    history,
    transferFee: params.transferFee ?? offer?.transferFee,
    loanOptionType: params.loanOptionType ?? offer?.loanOptionType,
    loanBuyFee: params.loanBuyFee ?? offer?.loanBuyFee,
    offerId: offer?.id,
  };
}

export interface NegotiationEvalResult {
  session: NegotiationSession;
  outcome: 'accepted' | 'counter' | 'rejected_patience_hit' | 'collapsed';
  message: string;
  cooldownWeeks?: number;
  trustPenalty?: number;
  agentRelationshipDelta?: number;
}

export function evaluateCounterOffer(
  session: NegotiationSession,
  playerDemand: ContractTerms,
  player: PlayerState,
  club: ClubData,
  league: LeagueData,
  country: CountryData,
  rng: SeededRNG,
  careerPathProfile?: CareerPathNegotiationProfile,
): NegotiationEvalResult {
  const nextSession: NegotiationSession = {
    ...session,
    clubOffer: cloneContractTerms(session.clubOffer),
    playerDemand: syncNetWage(cloneContractTerms(playerDemand), country.taxRate),
    agentAdvice: { ...session.agentAdvice },
    history: [...session.history],
  };

  if (nextSession.status !== 'active') {
    return {
      session: nextSession,
      outcome: nextSession.status === 'accepted' ? 'accepted' : 'collapsed',
      message: '当前谈判已结束，无法继续提交还价。',
    };
  }

  const offer = nextSession.clubOffer;
  const demand = nextSession.playerDemand;
  const fairWage = estimateFairWeeklyWage(player, club, league, country);
  const expectedStatus = inferExpectedSquadStatus(player, club);
  const agentNeg = clamp(player.agent.negotiation, 1, 100);
  const agentGreed = clamp(player.agent.greed, 1, 100);

  // Max ceiling the club is willing to entertain
  const clubBudgetFlexibility = 1.0 + club.budgetTier * 0.045 + (nextSession.type === 'bosman' ? 0.08 : 0);
  const maxWage = Math.max(offer.weeklyWageGross, fairWage * clubBudgetFlexibility);

  const complaints: string[] = [];
  let weightedGap = 0;

  // 1. Weekly wage (highest weight)
  const wageBase = Math.max(1, offer.weeklyWageGross);
  if (demand.weeklyWageGross > wageBase) {
    const wageOverRatio = (demand.weeklyWageGross - wageBase) / Math.max(wageBase, fairWage * 0.85);
    const overCeiling = demand.weeklyWageGross > maxWage ? (demand.weeklyWageGross - maxWage) / maxWage : 0;
    const wageGap = wageOverRatio * 34 + overCeiling * 52;
    weightedGap += wageGap;
    if (wageGap > 10) complaints.push('周薪要求偏高');
  }

  // 2. Contract years
  const idealYears =
    nextSession.type === 'loan' ? 1 : player.age <= 24 ? 4 : player.age <= 29 ? 3 : 2;
  const yearsDiff = Math.abs(demand.years - idealYears);
  if (nextSession.type !== 'loan' && yearsDiff > 0) {
    const gap = demand.years > idealYears && player.age >= 30 ? yearsDiff * 11 : yearsDiff * 3.5;
    weightedGap += gap;
    if (gap > 7) complaints.push('合同年限与俱乐部规划存在分歧');
  }

  // 3. Signing bonus (Wave 9D-2 #98: apply path leverage strictly against un-boosted fairWage baseline — never compound!)
  const pathBonusMult =
    (nextSession.type === 'transfer' || nextSession.type === 'bosman') && careerPathProfile
      ? clamp(careerPathProfile.signingBonusMultiplier, 1, 1.25)
      : 1;
  const unboostedBonusBaseline = fairWage * (nextSession.type === 'bosman' ? 18 : 6);
  const expectedBonus = Math.max(
    1,
    offer.signingBonus,
    unboostedBonusBaseline * pathBonusMult,
  );
  if (demand.signingBonus > offer.signingBonus) {
    const bonusGap = Math.max(0, (demand.signingBonus - expectedBonus) / expectedBonus) * 26;
    const stepGap = ((demand.signingBonus - offer.signingBonus) / Math.max(expectedBonus, 10_000)) * 8;
    weightedGap += bonusGap + stepGap;
    if (bonusGap > 6) complaints.push('签字费要价超出预算');
  }

  // 4. Squad status
  const statusGapRanks =
    SQUAD_STATUS_META[demand.squadStatus].rank - SQUAD_STATUS_META[expectedStatus].rank;
  const offerStatusGapRanks =
    SQUAD_STATUS_META[demand.squadStatus].rank - SQUAD_STATUS_META[offer.squadStatus].rank;
  if (statusGapRanks > 0) {
    weightedGap += statusGapRanks * 15;
    complaints.push(`难以直接承诺「${SQUAD_STATUS_META[demand.squadStatus].label}」`);
  } else if (offerStatusGapRanks > 0) {
    weightedGap += offerStatusGapRanks * 6;
  }

  // 5. Release clause type & amount
  const marketVal = Math.max(player.marketValue || 0, estimatePlayerMarketValue(player, league));
  if (league.rules.releaseClauseMandate === 'mandatory') {
    if (demand.releaseClauseType === 'none' || demand.releaseClauseAmount <= 0) {
      weightedGap += 42;
      complaints.push('联赛强制要求设置合法解约金');
    } else {
      const minExpectedClause = marketVal * (club.budgetTier >= 4 ? 2.4 : 1.6);
      if (demand.releaseClauseAmount < minExpectedClause) {
        const clausePenalty = clamp(
          ((minExpectedClause - demand.releaseClauseAmount) / minExpectedClause) * 32,
          0,
          36,
        );
        weightedGap += clausePenalty;
        if (clausePenalty > 7) complaints.push('解约金金额过低，存在挖角风险');
      }
    }
  } else if (demand.releaseClauseType !== 'none') {
    const typePenalty =
      league.rules.releaseClauseMandate === 'rare'
        ? demand.releaseClauseType === 'standard'
          ? 14
          : demand.releaseClauseType === 'ucl_only'
            ? 10
            : 6
        : demand.releaseClauseType === 'ucl_only'
          ? 6
          : 4;
    const minExpectedClause = marketVal * (club.budgetTier >= 4 ? 2.8 : 1.8);
    const amountPenalty =
      demand.releaseClauseAmount > 0 && demand.releaseClauseAmount < minExpectedClause
        ? clamp(((minExpectedClause - demand.releaseClauseAmount) / minExpectedClause) * 24, 0, 26)
        : 0;
    weightedGap += typePenalty + amountPenalty;
    if (typePenalty + amountPenalty > 10) complaints.push('对低门槛解约金条款存有顾虑');
  }

  // 6. Goal / clean sheet bonus
  if (demand.goalBonus > offer.goalBonus) {
    const goalGap = ((demand.goalBonus - offer.goalBonus) / Math.max(offer.goalBonus, fairWage * 0.1)) * 4.5;
    weightedGap += clamp(goalGap, 0, 14);
  }

  // 7. Appearance fee
  if (demand.appearanceFee > offer.appearanceFee) {
    const appGap =
      ((demand.appearanceFee - offer.appearanceFee) / Math.max(offer.appearanceFee, fairWage * 0.08)) * 4.0;
    weightedGap += clamp(appGap, 0, 12);
  }

  // 8. Trophy bonus
  if (demand.trophyBonus > offer.trophyBonus) {
    const trophyGap =
      ((demand.trophyBonus - offer.trophyBonus) / Math.max(offer.trophyBonus, fairWage * 10)) * 3.5;
    weightedGap += clamp(trophyGap, 0, 10);
  }

  // 9. Annual wage rise %
  if (demand.annualWageRisePercent > offer.annualWageRisePercent) {
    const riseDiff = demand.annualWageRisePercent - offer.annualWageRisePercent;
    weightedGap += riseDiff * 1.4;
    if (riseDiff >= 6) complaints.push('年度涨薪幅度过高');
  }

  // 10. Image rights %
  if (demand.imageRightsPercent > offer.imageRightsPercent) {
    const irDiff = demand.imageRightsPercent - offer.imageRightsPercent;
    weightedGap += irDiff * 0.28;
    if (irDiff >= 25) complaints.push('肖像权分成难以让步');
  }

  // 11. Extension option
  if (demand.extensionOption !== offer.extensionOption) {
    if (demand.extensionOption === 'player_1yr' && offer.extensionOption === 'club_1yr') {
      weightedGap += 11;
      complaints.push('续约优先权归属存在分歧');
    } else if (demand.extensionOption === 'player_1yr') {
      weightedGap += 6;
    } else if (demand.extensionOption === 'none' && offer.extensionOption === 'club_1yr') {
      weightedGap += 4;
    }
  }

  // 12. Agent commission (greed increases agent's push!)
  const effectiveAgentFee = Math.max(
    demand.agentFeePercent,
    agentGreed >= 75 ? demand.agentFeePercent + 1.5 : demand.agentFeePercent,
  );
  if (effectiveAgentFee > offer.agentFeePercent) {
    const feeDiff = effectiveAgentFee - offer.agentFeePercent;
    weightedGap += feeDiff * (1.1 + agentGreed / 200);
    if (feeDiff >= 4) complaints.push('经纪人佣金比例明显偏高');
  }

  // Agent negotiation improves club tolerance; Wave 9D-2 (#98) applies bounded path asymmetry once per evaluation
  const pathToleranceDelta =
    nextSession.type !== 'loan' && careerPathProfile
      ? clamp(careerPathProfile.toleranceDelta, -4, 4)
      : 0;
  const pathPatienceMult =
    nextSession.type !== 'loan' && careerPathProfile
      ? clamp(careerPathProfile.patienceLossMultiplier, 0.75, 1.25)
      : 1;
  const toleranceBonus = (agentNeg - 50) * 0.14;
  const acceptThreshold = clamp(
    10 + toleranceBonus + pathToleranceDelta + (nextSession.round >= 3 ? 2.5 : 0),
    6,
    22,
  );

  nextSession.history.push({
    round: nextSession.round,
    actor: 'player',
    summary: `还价：${demand.years}年 · 税前€${demand.weeklyWageGross.toLocaleString()}/周 · 签字费€${Math.round(demand.signingBonus / 1000).toLocaleString()}K · 「${SQUAD_STATUS_META[demand.squadStatus].label}」。`,
    patienceDelta: 0,
  });

  // ACCEPTED
  if (weightedGap <= acceptThreshold) {
    const finalTerms = syncNetWage(
      {
        ...cloneContractTerms(demand),
        startSeason: offer.startSeason,
        endSeason: calculateContractEndSeason(offer.startSeason, demand.years),
        clubId: club.id,
      },
      country.taxRate,
    );
    nextSession.clubOffer = finalTerms;
    nextSession.status = 'accepted';
    nextSession.history.push({
      round: nextSession.round,
      actor: 'club',
      summary: `${club.name}接受了你的条件，双方正式达成协议！`,
      patienceDelta: 0,
    });
    return {
      session: nextSession,
      outcome: 'accepted',
      message: `${club.name}管理层拍板通过！双方就新合同达成一致。`,
      agentRelationshipDelta: +2,
    };
  }

  // Patience penalty scales with gap and round fatigue, cushioned by agent negotiation skill & emergent path (#98)
  const skillDiscount = clamp(1 - (agentNeg - 50) * 0.0055, 0.72, 1.18);
  const roundFatigue = 1 + Math.max(0, nextSession.round - 2) * 0.14;
  const rawPatienceLoss = (6 + weightedGap * 0.62) * skillDiscount * roundFatigue * pathPatienceMult;
  const patienceLoss = clamp(Math.round(rawPatienceLoss + rng.int(-2, 3)), 6, 48);

  nextSession.patience = clamp(nextSession.patience - patienceLoss, 0, 100);
  nextSession.round += 1;

  // COLLAPSED
  if (nextSession.patience <= 0) {
    nextSession.status = 'collapsed';
    const cooldownWeeks = nextSession.type === 'renewal' ? 12 : 8;
    const trustPenalty = nextSession.type === 'renewal' ? -12 : 0;
    const reasonSummary = complaints.length > 0 ? complaints.slice(0, 2).join('、') : '整体要价差距过大';
    nextSession.history.push({
      round: nextSession.round - 1,
      actor: 'club',
      summary: `谈判破裂！${club.name}因${reasonSummary}失去耐心，撤回报价。`,
      patienceDelta: -patienceLoss,
    });
    return {
      session: nextSession,
      outcome: 'collapsed',
      message: `${club.name}的谈判代表合上了文件夹：“${reasonSummary}，我们暂时无法继续谈下去。”`,
      cooldownWeeks,
      trustPenalty,
      agentRelationshipDelta: -3,
    };
  }

  // Counter-offer vs firm rejection
  const isStubbornReject = weightedGap >= 58;
  const concessionRate = isStubbornReject
    ? 0.06
    : clamp(0.28 + (agentNeg - 50) * 0.003 + rng.range(-0.04, 0.06), 0.18, 0.48);

  const nextOffer: ContractTerms = { ...offer };
  if (!isStubbornReject) {
    const targetWage = Math.min(maxWage, demand.weeklyWageGross);
    if (targetWage > offer.weeklyWageGross) {
      nextOffer.weeklyWageGross = roundWage(
        offer.weeklyWageGross + (targetWage - offer.weeklyWageGross) * concessionRate,
      );
    }
    if (demand.signingBonus > offer.signingBonus) {
      const capBonus = Math.max(offer.signingBonus, fairWage * (nextSession.type === 'bosman' ? 24 : 9));
      const targetBonus = Math.min(capBonus, demand.signingBonus);
      if (targetBonus > offer.signingBonus) {
        nextOffer.signingBonus = roundTransferMoney(
          offer.signingBonus + (targetBonus - offer.signingBonus) * concessionRate,
        );
      }
    }
    if (demand.goalBonus > offer.goalBonus) {
      nextOffer.goalBonus = roundWage(
        offer.goalBonus + (Math.min(offer.goalBonus * 1.45, demand.goalBonus) - offer.goalBonus) * concessionRate,
      );
    }
    if (demand.appearanceFee > offer.appearanceFee) {
      nextOffer.appearanceFee = roundWage(
        offer.appearanceFee +
          (Math.min(offer.appearanceFee * 1.4, demand.appearanceFee) - offer.appearanceFee) * concessionRate,
      );
    }
    if (demand.trophyBonus > offer.trophyBonus) {
      nextOffer.trophyBonus = roundTransferMoney(
        offer.trophyBonus +
          (Math.min(offer.trophyBonus * 1.35, demand.trophyBonus) - offer.trophyBonus) * concessionRate,
      );
    }
    if (demand.annualWageRisePercent > offer.annualWageRisePercent) {
      nextOffer.annualWageRisePercent = clamp(
        Math.round(
          offer.annualWageRisePercent +
            (Math.min(10, demand.annualWageRisePercent) - offer.annualWageRisePercent) * concessionRate,
        ),
        0,
        15,
      );
    }
    if (demand.imageRightsPercent > offer.imageRightsPercent) {
      nextOffer.imageRightsPercent = clamp(
        Math.round(
          offer.imageRightsPercent +
            (Math.min(75, demand.imageRightsPercent) - offer.imageRightsPercent) * concessionRate,
        ),
        0,
        100,
      );
    }
    if (
      offerStatusGapRanks > 0 &&
      SQUAD_STATUS_META[demand.squadStatus].rank <= SQUAD_STATUS_META[expectedStatus].rank &&
      rng.chance(0.55)
    ) {
      const nextRankIdx = Math.min(
        STATUS_LIST.length - 1,
        STATUS_LIST.indexOf(offer.squadStatus) + 1,
      );
      nextOffer.squadStatus = STATUS_LIST[nextRankIdx];
    }
    if (demand.releaseClauseType !== 'none' && demand.releaseClauseAmount > 0) {
      const floorClause = marketVal * (league.rules.releaseClauseMandate === 'mandatory' ? 2.1 : 2.3);
      if (offer.releaseClauseType === 'none' && demand.releaseClauseAmount >= floorClause * 0.9) {
        nextOffer.releaseClauseType = demand.releaseClauseType;
        nextOffer.releaseClauseAmount = roundTransferMoney(Math.max(floorClause, demand.releaseClauseAmount));
      } else if (offer.releaseClauseType !== 'none' && demand.releaseClauseAmount < offer.releaseClauseAmount) {
        nextOffer.releaseClauseAmount = roundTransferMoney(
          Math.max(
            floorClause,
            offer.releaseClauseAmount - (offer.releaseClauseAmount - demand.releaseClauseAmount) * concessionRate,
          ),
        );
      }
    }
    if (demand.extensionOption === 'none' && offer.extensionOption === 'club_1yr' && concessionRate > 0.3) {
      nextOffer.extensionOption = 'none';
    }
    if (nextSession.type !== 'loan' && demand.years !== offer.years) {
      const deltaYears = demand.years > offer.years ? 1 : -1;
      if (Math.abs(offer.years + deltaYears - idealYears) <= 1) {
        nextOffer.years = clamp(offer.years + deltaYears, 1, 5);
        nextOffer.endSeason = calculateContractEndSeason(nextOffer.startSeason, nextOffer.years);
      }
    }
    if (demand.agentFeePercent > offer.agentFeePercent) {
      nextOffer.agentFeePercent = clamp(
        Math.round(
          offer.agentFeePercent +
            (Math.min(14, demand.agentFeePercent) - offer.agentFeePercent) * (concessionRate * 0.6),
        ),
        2,
        20,
      );
    }
  }

  nextSession.clubOffer = syncNetWage(nextOffer, country.taxRate);
  const complaintText = complaints.length > 0 ? complaints.join('、') : '部分细节条款';

  const summary = isStubbornReject
    ? `${club.name}态度强硬，拒绝大幅让步（${complaintText}），对方谈判意愿明显转冷。`
    : `${club.name}作出让步反报价：税前 €${nextSession.clubOffer.weeklyWageGross.toLocaleString()}/周（对${complaintText}仍有保留）。`;

  nextSession.history.push({
    round: nextSession.round - 1,
    actor: 'club',
    summary,
    patienceDelta: -patienceLoss,
  });

  return {
    session: nextSession,
    outcome: isStubbornReject ? 'rejected_patience_hit' : 'counter',
    message: summary,
  };
}

export function acceptCurrentOffer(session: NegotiationSession): {
  session: NegotiationSession;
  agreedTerms: ContractTerms;
} {
  const agreedTerms = syncNetWage(cloneContractTerms(session.clubOffer), session.clubOffer.taxRate);
  const updated: NegotiationSession = {
    ...session,
    status: 'accepted',
    clubOffer: agreedTerms,
    history: [
      ...session.history,
      {
        round: session.round,
        actor: 'player',
        summary: `你接受了${session.clubName}的报价，正式落笔签约。`,
        patienceDelta: 0,
      },
    ],
  };
  return { session: updated, agreedTerms };
}

export function walkAwayNegotiation(session: NegotiationSession): {
  session: NegotiationSession;
  cooldownWeeks: number;
  trustPenalty: number;
} {
  const cooldownWeeks = session.type === 'renewal' ? 6 : 4;
  const trustPenalty = session.type === 'renewal' ? -5 : 0;
  const updated: NegotiationSession = {
    ...session,
    status: 'walked_away',
    history: [
      ...session.history,
      {
        round: session.round,
        actor: 'player',
        summary: `你主动起身离开谈判桌，暂停与${session.clubName}的沟通。`,
        patienceDelta: 0,
      },
    ],
  };
  return { session: updated, cooldownWeeks, trustPenalty };
}

// ============================================================================
// Transfer Offers, Loans, Bosman Rule & Mentor Summons
// ============================================================================

const ROLE_STYLE_AFFINITY: Record<TacticalStyle, TacticalStyle[]> = {
  gegenpress: ['gegenpress', 'counter_attack', 'wing_play'],
  tiki_taka: ['tiki_taka', 'balanced'],
  counter_attack: ['counter_attack', 'catenaccio', 'wing_play'],
  wing_play: ['wing_play', 'gegenpress', 'counter_attack'],
  catenaccio: ['catenaccio', 'counter_attack', 'balanced'],
  balanced: ['balanced', 'tiki_taka', 'gegenpress', 'wing_play'],
};

const COMPETITOR_SURNAMES = [
  '席尔瓦', '费尔南德斯', '加西亚', '马丁内斯', '米勒', '施密特', '莫雷诺', '科斯塔',
  '迪亚斯', '罗西', '佩莱格里尼', '杜波依斯', '勒克莱尔', '范德贝克', '安德森', '威尔逊',
  '汤普森', '克拉克', '桑切斯', '洛佩斯', '卡瓦略', '维埃拉', '奥斯曼', '特拉奥雷',
];

const COMPETITOR_FIRST_NAMES = [
  '卢卡斯', '马特奥', '大卫', '丹尼尔', '阿德里安', '恩佐', '胡安', '费德里科',
  '托马斯', '马库斯', '亚历山大', '塞巴斯蒂安', '雨果', '若昂', '卡洛斯', '埃里克',
];

function generateCompetitorsForOffer(
  player: PlayerState,
  club: ClubData,
  rng: SeededRNG,
): CompetitorSnapshot[] {
  const clubAvg = getClubAverageRating(club);
  const count = rng.int(1, 3);
  const results: CompetitorSnapshot[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < count; i++) {
    let fullName = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      fullName = `${rng.pick(COMPETITOR_FIRST_NAMES)}·${rng.pick(COMPETITOR_SURNAMES)}`;
      if (!usedNames.has(fullName)) break;
    }
    usedNames.add(fullName);

    const spread = i === 0 ? rng.int(-2, 5) : rng.int(-9, 1);
    const compOvr = clamp(Math.round(clubAvg + spread), 52, 93);
    const diff = compOvr - player.ovr;

    let ovrEstimate = '与你旗鼓相当';
    if (diff >= 6) ovrEstimate = '实力明显高出一档';
    else if (diff >= 2) ovrEstimate = '实力略高于你';
    else if (diff <= -6) ovrEstimate = '轮换陪衬级别';
    else if (diff <= -2) ovrEstimate = '实力略逊于你';

    const makeAttr = (base: number) => clamp(Math.round(compOvr + rng.int(-8, 8) + base), 38, 97);
    const isAtt = ['ST', 'LW', 'RW', 'CAM'].includes(player.position);
    const isDef = ['CB', 'LB', 'RB'].includes(player.position);

    const radar: CoreAttributes = {
      pace: makeAttr(isAtt ? 3 : 0),
      shooting: makeAttr(isAtt ? 5 : isDef ? -10 : -2),
      passing: makeAttr(player.position === 'CM' || player.position === 'CAM' ? 5 : 0),
      dribbling: makeAttr(isAtt ? 4 : -4),
      defending: makeAttr(isDef ? 6 : isAtt ? -16 : -2),
      physical: makeAttr(isDef || player.position === 'ST' ? 4 : -2),
    };

    const age = i === 0 ? rng.int(22, 29) : rng.int(18, 32);
    const roleLabel =
      i === 0 ? '现任主力竞争者' : age <= 21 ? '高潜青训梯队' : age >= 30 ? '资深轮换老将' : '常规轮换竞争者';

    results.push({
      name: fullName,
      age,
      role: roleLabel,
      ovrEstimate,
      ovrInternal: compOvr,
      radar,
    });
  }

  return results;
}

function resolveContinentalQualification(
  club: ClubData,
  league: LeagueData,
  country: CountryData,
): TransferOffer['continentalQualification'] {
  if (country.confederation === 'CONMEBOL') {
    return club.reputation >= 66 && league.tier === 1 ? 'LIBERTADORES' : 'NONE';
  }
  if (country.confederation === 'AFC') {
    return club.reputation >= 60 && league.tier === 1 ? 'AFC' : 'NONE';
  }
  if (league.tier !== 1) return 'NONE';
  if (league.rules.uclSlots > 0 && club.reputation >= 78) return 'UCL';
  if (league.rules.uelSlots > 0 && club.reputation >= 70) return 'UEL';
  if (league.rules.ueclSlots > 0 && club.reputation >= 64) return 'UECL';
  return 'NONE';
}

function resolveFinancialHealth(
  club: ClubData,
  rng: SeededRNG,
): TransferOffer['clubFinancialHealth'] {
  if (club.budgetTier >= 5) return rng.chance(0.85) ? '富裕' : '稳健';
  if (club.budgetTier === 4) return rng.chance(0.55) ? '富裕' : '稳健';
  if (club.budgetTier === 3) return rng.chance(0.72) ? '稳健' : '紧绷';
  if (club.budgetTier === 2) return rng.chance(0.55) ? '紧绷' : '稳健';
  return rng.chance(0.55) ? '紧绷' : '危机';
}

function computeOfferTacticalFit(
  player: PlayerState,
  managerStyle: TacticalStyle | undefined,
  rng: SeededRNG,
): number {
  const style = managerStyle ?? 'balanced';
  let base = 66;
  if (player.position === 'LW' || player.position === 'RW' || player.position === 'LB' || player.position === 'RB') {
    if (style === 'wing_play' || style === 'gegenpress') base += 16;
    if (player.attributes.pace >= 78) base += 6;
  } else if (player.position === 'CAM' || player.position === 'CM') {
    if (style === 'tiki_taka') base += 18;
    if (player.attributes.passing >= 78) base += 6;
  } else if (player.position === 'CB' || player.position === 'CDM' || player.position === 'GK') {
    if (style === 'catenaccio' || style === 'counter_attack') base += 14;
    if (player.attributes.defending >= 76) base += 6;
  } else {
    // ST
    if (style === 'counter_attack' || style === 'wing_play') base += 13;
    if (player.attributes.shooting >= 76) base += 6;
  }
  const compat = ROLE_STYLE_AFFINITY[style];
  if (compat && compat.includes('balanced')) base += 2;
  return clamp(Math.round(base + rng.int(-7, 7)), 42, 97);
}

function buildOfferForClub(params: {
  state: GameState;
  club: ClubData;
  league: LeagueData;
  country: CountryData;
  offerType: 'transfer' | 'loan' | 'bosman';
  acquisitionRoute?: AcquisitionRoute;
  overrideTransferFee?: number;
  overrideWageGross?: number;
  rng: SeededRNG;
  summonedByMentorId?: string;
  summonedByMentorName?: string;
  reasonText: string;
}): TransferOffer {
  const {
    state,
    club,
    league,
    country,
    offerType,
    acquisitionRoute,
    overrideTransferFee,
    overrideWageGross,
    rng,
    summonedByMentorId,
    summonedByMentorName,
    reasonText,
  } = params;
  const player = state.player;
  const fairWage = estimateFairWeeklyWage(player, club, league, country);
  const marketVal = Math.max(player.marketValue || 0, estimatePlayerMarketValue(player, league));
  const expectedStatus = inferExpectedSquadStatus(player, club);

  let transferFee = 0;
  let loanOptionType: LoanOptionType | undefined;
  let loanBuyFee: number | undefined;

  if (overrideTransferFee !== undefined) {
    transferFee = Math.max(0, Math.round(overrideTransferFee));
  } else if (offerType === 'transfer' && acquisitionRoute !== 'free_agent') {
    const mentorDiscount = summonedByMentorId ? 1.08 : 1.0;
    transferFee = roundTransferMoney(marketVal * rng.range(0.88, 1.24) * mentorDiscount);
  } else if (offerType === 'loan') {
    const pick = rng.weightedPick<LoanOptionType>([
      { item: 'pure', weight: player.age <= 20 ? 55 : 35 },
      { item: 'buy_option', weight: 40 },
      { item: 'mandatory_buy', weight: player.age >= 22 ? 25 : 10 },
    ]);
    loanOptionType = pick;
    if (pick === 'buy_option') {
      loanBuyFee = roundTransferMoney(marketVal * rng.range(0.95, 1.3));
    } else if (pick === 'mandatory_buy') {
      loanBuyFee = roundTransferMoney(marketVal * rng.range(0.85, 1.15));
    }
  }

  const years =
    offerType === 'loan'
      ? 1
      : player.age <= 23
        ? 4
        : player.age <= 28
          ? 3
          : 2;

  const isClauseMove =
    acquisitionRoute === 'release_clause' ||
    acquisitionRoute === 'relegation_clause' ||
    acquisitionRoute === 'ucl_clause';

  const baseWageGross =
    overrideWageGross !== undefined
      ? roundWage(overrideWageGross)
      : roundWage(
          fairWage *
            (offerType === 'bosman'
              ? 1.08
              : isClauseMove
                ? rng.range(1.04, 1.16)
                : rng.range(0.92, 1.06)),
        );

  const initialTerms = buildBaselineContractTerms(player, club, league, country, state.season, {
    type: offerType,
    wageGross: baseWageGross,
    years,
    squadStatus: expectedStatus,
    loanOptionType,
    loanBuyFee,
  });

  const competitors = generateCompetitorsForOffer(player, club, rng);
  const clubManager = Object.values(state.world.managers).find((m) => m.currentClubId === club.id);
  const tacticalFitScore = computeOfferTacticalFit(player, clubManager?.tacticalStyle, rng);
  const avgCompOvr =
    competitors.reduce((sum, c) => sum + c.ovrInternal, 0) / Math.max(1, competitors.length);
  const gap = player.ovr - avgCompOvr;
  const expectedPlayingTimeLabel =
    gap >= 4
      ? '预计稳居首发核心（80%+）'
      : gap >= 0
        ? '主力有力竞争者（60%~75%）'
        : gap >= -5
          ? '重要轮换位置（35%~55%）'
          : '需从替补席争取机会（<30%）';

  const windowEnd =
    acquisitionRoute === 'free_agent'
      ? Math.min(52, state.week + 2)
      : isSummerWindow(state.week)
        ? 9
        : isWinterWindow(state.week)
          ? 30
          : Math.min(52, state.week + 8);
  const expiresWeek = Math.max(state.week + 1, Math.min(52, windowEnd));

  return {
    id: `off_${offerType}_${club.id}_${state.season}_w${state.week}_${rng.int(100, 999)}`,
    type: offerType,
    acquisitionRoute: acquisitionRoute ?? (offerType === 'bosman' ? 'bosman' : 'negotiated'),
    clubId: club.id,
    clubName: club.name,
    leagueName: league.name,
    countryCode: club.countryCode,
    transferFee,
    loanOptionType,
    loanBuyFee,
    initialTerms,
    competitors,
    tacticalFitScore,
    expectedPlayingTimeLabel,
    continentalQualification: resolveContinentalQualification(club, league, country),
    clubFinancialHealth: resolveFinancialHealth(club, rng),
    expiresWeek,
    summonedByMentorId,
    summonedByMentorName,
    reasonText,
  };
}

// ============================================================================
// Release Clause Trigger Eligibility
// ============================================================================

export interface ReleaseClauseEligibility {
  eligible: boolean;
  route: AcquisitionRoute | null;
  reason: string;
}

export function resolveReleaseClauseEligibility(
  contract: ContractTerms,
  buyerClub: ClubData,
  sellerClub: ClubData,
  sellerLeagueRank: number | null | undefined,
  sellerLeague: LeagueData | null | undefined,
  buyerInUcl: boolean,
): ReleaseClauseEligibility {
  if (!contract || contract.isLoan) {
    return { eligible: false, route: null, reason: '租借合同不适用解约金触发条款。' };
  }
  if (contract.releaseClauseType === 'none' || !contract.releaseClauseAmount || contract.releaseClauseAmount <= 0) {
    return { eligible: false, route: null, reason: '当前合同未设置有效解约金条款。' };
  }
  if (buyerClub.id === sellerClub.id) {
    return { eligible: false, route: null, reason: '母队无需触发自身合同解约金。' };
  }

  switch (contract.releaseClauseType) {
    case 'standard':
      return {
        eligible: true,
        route: 'release_clause',
        reason: `标准解约金条款生效（€${Math.round(contract.releaseClauseAmount / 1_000_000)}M），任何匹配金额的买方均可直接激活，原俱乐部无权阻拦。`,
      };
    case 'relegation': {
      const inRelegationZone = Boolean(
        sellerLeague &&
          sellerLeagueRank != null &&
          sellerLeague.rules.relegationSlots > 0 &&
          sellerLeagueRank > sellerLeague.rules.teamCount - sellerLeague.rules.relegationSlots,
      );
      const recentlyRelegated = Boolean(
        sellerLeague && sellerLeague.tier === 2 && sellerClub.reputation >= 66,
      );
      if (inRelegationZone || recentlyRelegated) {
        return {
          eligible: true,
          route: 'relegation_clause',
          reason: inRelegationZone
            ? `${sellerClub.name}深陷降级区，降级解约金条款已触发，原俱乐部无权拒放。`
            : `${sellerClub.name}已跌入次级联赛，降级解约金条款正式激活，原俱乐部无权阻拦。`,
        };
      }
      return {
        eligible: false,
        route: null,
        reason: `${sellerClub.name}目前未处降级区，降级解约金条款尚未生效。`,
      };
    }
    case 'ucl_only':
      if (buyerInUcl) {
        return {
          eligible: true,
          route: 'ucl_clause',
          reason: `${buyerClub.name}具备欧冠参赛资格，欧冠专属解约金条款已激活，原俱乐部无权拦截。`,
        };
      }
      return {
        eligible: false,
        route: null,
        reason: `${buyerClub.name}不具备欧冠参赛资格，无法触发欧冠专属解约金条款。`,
      };
    default:
      return { eligible: false, route: null, reason: '解约金条款类型无效。' };
  }
}

function getClubLeagueRank(state: GameState, club: ClubData): number | null {
  const table = state.world.standings[club.leagueId];
  if (!table || table.length === 0) return null;
  const idx = table.findIndex((row) => row.clubId === club.id);
  return idx >= 0 ? idx + 1 : null;
}

function isClubInUcl(
  state: GameState,
  club: ClubData,
  league: LeagueData,
  country: CountryData,
): boolean {
  const ucl = state.world.continental?.ucl;
  if (ucl && Array.isArray(ucl.participants) && ucl.participants.includes(club.id)) {
    return true;
  }
  return resolveContinentalQualification(club, league, country) === 'UCL';
}

// ============================================================================
// Unified Negotiation Validation
// ============================================================================

export type NegotiationActionInput =
  | { kind: 'start_renewal'; clubId: string }
  | { kind: 'start_offer'; offer: TransferOffer }
  | { kind: 'accept_offer'; offer: TransferOffer }
  | { kind: 'submit_counter'; session: NegotiationSession }
  | { kind: 'accept_session'; session: NegotiationSession }
  | { kind: 'sign_pre_contract'; clubId: string; isBosman?: boolean }
  | { kind: 'loan_buyout'; clubId: string }
  | { kind: 'request_transfer' };

export interface NegotiationValidationResult {
  allowed: boolean;
  code?:
    | 'retired'
    | 'cooldown'
    | 'offer_expired'
    | 'offer_missing'
    | 'window_closed'
    | 'bosman_conflict'
    | 'renewal_blocked_by_presign'
    | 'presign_locked'
    | 'same_club'
    | 'free_agent_renewal'
    | 'session_inactive'
    | 'invalid_club';
  reason?: string;
}

const PRESIGN_LOCK_REASON =
  '你已与目标俱乐部签署下赛季博斯曼预合同，现有注册期内不得另签其他俱乐部或续约覆盖';

function isClauseRoute(route?: AcquisitionRoute): boolean {
  return (
    route === 'release_clause' ||
    route === 'relegation_clause' ||
    route === 'ucl_clause'
  );
}

function isWindowExemptContract(
  player: PlayerState,
  type: 'renewal' | 'transfer' | 'loan' | 'bosman',
  acquisitionRoute?: AcquisitionRoute,
): boolean {
  if (type === 'renewal' || type === 'bosman') return true;
  if (type === 'loan') return false;
  if (!hasActiveClubRegistration(player) || acquisitionRoute === 'free_agent') return true;
  return isClauseRoute(acquisitionRoute);
}

function checkPreSignedLock(
  player: PlayerState,
  code: 'bosman_conflict' | 'renewal_blocked_by_presign' | 'presign_locked',
): NegotiationValidationResult | null {
  if (player.preSignedContract !== null && player.preSignedContract !== undefined) {
    return {
      allowed: false,
      code,
      reason: PRESIGN_LOCK_REASON,
    };
  }
  return null;
}

function checkClubCooldown(state: GameState, clubId: string): NegotiationValidationResult | null {
  const until = state.negotiationCooldowns[clubId] ?? 0;
  if (until > state.week) {
    return {
      allowed: false,
      code: 'cooldown',
      reason: `与该俱乐部的谈判仍处冷却期，需等到第 ${until} 周方可重启接触。`,
    };
  }
  return null;
}

function checkClubConsistency(
  player: PlayerState,
  targetClubId: string,
  kind: 'renewal' | 'transfer' | 'loan' | 'bosman' | 'loan_buyout',
): NegotiationValidationResult | null {
  const registeredClubId = getRegisteredClubId(player);
  if (kind === 'renewal') {
    if (registeredClubId === null) {
      return {
        allowed: false,
        code: 'free_agent_renewal',
        reason: '当前为自由球员身份，无法与旧俱乐部发起续约，请通过免签报价签约。',
      };
    }
    if (targetClubId !== registeredClubId) {
      return {
        allowed: false,
        code: 'invalid_club',
        reason: '续约目标必须与当前注册俱乐部一致。',
      };
    }
    return null;
  }

  if (registeredClubId !== null && targetClubId === registeredClubId) {
    return {
      allowed: false,
      code: 'same_club',
      reason: '无法将当前注册俱乐部作为新转会、租借或博斯曼签约目标。',
    };
  }
  return null;
}

function checkOfferValidity(
  state: GameState,
  offer: TransferOffer,
  requireInPending: boolean,
): NegotiationValidationResult | null {
  const { player, world, week } = state;
  if (!world.clubs[offer.clubId]) {
    return { allowed: false, code: 'invalid_club', reason: '报价俱乐部不存在。' };
  }
  const activeOffer = requireInPending
    ? state.pendingOffers.find((o) => o.id === offer.id)
    : offer;
  if (!activeOffer) {
    return {
      allowed: false,
      code: 'offer_missing',
      reason: '源转会报价已不存在（可能已被拒绝、撤回或到期清理），无法提交签约。',
    };
  }
  if (activeOffer.expiresWeek < week) {
    return {
      allowed: false,
      code: 'offer_expired',
      reason: `来自${activeOffer.clubName}的报价已于第 ${activeOffer.expiresWeek} 周过期失效。`,
    };
  }

  const lockCode = activeOffer.type === 'bosman' ? 'bosman_conflict' : 'presign_locked';
  const lockErr = checkPreSignedLock(player, lockCode);
  if (lockErr) return lockErr;

  const clubErr = checkClubConsistency(player, activeOffer.clubId, activeOffer.type);
  if (clubErr) return clubErr;

  const cdErr = checkClubCooldown(state, activeOffer.clubId);
  if (cdErr) return cdErr;

  if (
    !isWindowExemptContract(player, activeOffer.type, activeOffer.acquisitionRoute) &&
    !isTransferWindowOpen(week)
  ) {
    return {
      allowed: false,
      code: 'window_closed',
      reason: '当前非转会窗期间，仅自由身签约、博斯曼预签与触发解约金报价可执行。',
    };
  }
  return null;
}

/**
 * Authoritative final pre-commit gate shared by counter, accept, and contract execution.
 * Closes Bosman double-signing/cross-deal exploits, missing/expired offer commits,
 * closed-window completions, cooldown bypasses, and free-agent/same-club inconsistencies.
 */
export function validateContractCommit(
  state: GameState,
  session: NegotiationSession,
  sourceOffer?: TransferOffer,
): NegotiationValidationResult {
  const { player, world, week } = state;

  if (player.retired) {
    return { allowed: false, code: 'retired', reason: '球员已退役，无法发起或签署任何合同谈判。' };
  }
  if (session.status !== 'active') {
    return {
      allowed: false,
      code: 'session_inactive',
      reason: '当前谈判已结束，无法继续操作。',
    };
  }
  if (!world.clubs[session.clubId]) {
    return { allowed: false, code: 'invalid_club', reason: '目标俱乐部不存在。' };
  }

  // Global Bosman exclusivity lock: blocks second bosman, transfer (incl. clauses), loan, and renewal
  const lockCode =
    session.type === 'bosman'
      ? 'bosman_conflict'
      : session.type === 'renewal'
        ? 'renewal_blocked_by_presign'
        : 'presign_locked';
  const lockErr = checkPreSignedLock(player, lockCode);
  if (lockErr) return lockErr;

  const clubErr = checkClubConsistency(player, session.clubId, session.type);
  if (clubErr) return clubErr;

  const cdErr = checkClubCooldown(state, session.clubId);
  if (cdErr) return cdErr;

  // Source offer existence, expiry & window re-check for all non-renewal deals
  if (session.type !== 'renewal') {
    const pendingMatch = session.offerId
      ? state.pendingOffers.find((o) => o.id === session.offerId)
      : undefined;
    const resolvedOffer =
      pendingMatch && (!sourceOffer || sourceOffer.id === pendingMatch.id)
        ? pendingMatch
        : undefined;

    if (!resolvedOffer) {
      return {
        allowed: false,
        code: 'offer_missing',
        reason: '源转会报价已不存在（可能已被拒绝、撤回或到期清理），无法提交签约。',
      };
    }
    if (resolvedOffer.clubId !== session.clubId) {
      return {
        allowed: false,
        code: 'invalid_club',
        reason: '谈判会话目标俱乐部与源报价不一致，已拦截提交。',
      };
    }
    if (resolvedOffer.expiresWeek < week) {
      return {
        allowed: false,
        code: 'offer_expired',
        reason: `来自${resolvedOffer.clubName}的报价已于第 ${resolvedOffer.expiresWeek} 周过期失效，无法继续签约。`,
      };
    }
    if (
      !isWindowExemptContract(player, session.type, resolvedOffer.acquisitionRoute) &&
      !isTransferWindowOpen(week)
    ) {
      return {
        allowed: false,
        code: 'window_closed',
        reason: '当前转会窗已关闭，普通转会与租借交易无法继续成交。',
      };
    }
  }

  return { allowed: true };
}

export function validateNegotiationAction(
  state: GameState,
  action: NegotiationActionInput,
): NegotiationValidationResult {
  const { player, world } = state;

  if (player.retired) {
    return { allowed: false, code: 'retired', reason: '球员已退役，无法发起或签署任何合同谈判。' };
  }

  switch (action.kind) {
    case 'request_transfer':
      return { allowed: true };

    case 'start_renewal': {
      if (!world.clubs[action.clubId]) {
        return { allowed: false, code: 'invalid_club', reason: '目标俱乐部不存在。' };
      }
      const lockErr = checkPreSignedLock(player, 'renewal_blocked_by_presign');
      if (lockErr) return lockErr;
      const clubErr = checkClubConsistency(player, action.clubId, 'renewal');
      if (clubErr) return clubErr;
      const cd = checkClubCooldown(state, action.clubId);
      if (cd) return cd;
      return { allowed: true };
    }

    case 'sign_pre_contract': {
      if (!world.clubs[action.clubId]) {
        return { allowed: false, code: 'invalid_club', reason: '目标俱乐部不存在。' };
      }
      const lockErr = checkPreSignedLock(player, 'bosman_conflict');
      if (lockErr) return lockErr;
      const clubErr = checkClubConsistency(player, action.clubId, 'bosman');
      if (clubErr) return clubErr;
      const cd = checkClubCooldown(state, action.clubId);
      if (cd) return cd;
      return { allowed: true };
    }

    case 'loan_buyout': {
      if (!world.clubs[action.clubId]) {
        return { allowed: false, code: 'invalid_club', reason: '买断俱乐部不存在。' };
      }
      const lockErr = checkPreSignedLock(player, 'presign_locked');
      if (lockErr) return lockErr;
      const cd = checkClubCooldown(state, action.clubId);
      if (cd) return cd;
      return { allowed: true };
    }

    case 'start_offer':
    case 'accept_offer': {
      const offerErr = checkOfferValidity(state, action.offer, false);
      if (offerErr) return offerErr;
      return { allowed: true };
    }

    case 'submit_counter':
    case 'accept_session': {
      return validateContractCommit(state, action.session);
    }
  }
}

export interface GenerateTransferOffersOptions {
  winterExitPath?: WinterExitPath;
}

function getFallbackCountry(countryMap: Record<string, CountryData>, code: string): CountryData {
  return (
    countryMap[code] ?? {
      code,
      name: code,
      englishName: code,
      confederation: 'UEFA',
      isEU: false,
      taxRate: 0.42,
      nationalTeamStrength: 70,
      commercialMarket: 60,
      ballonDorWeight: 0.8,
      firstNames: ['Alex'],
      lastNames: ['Smith'],
    }
  );
}

export function generateTransferOffers(
  state: GameState,
  countryMap: Record<string, CountryData>,
  rng: SeededRNG,
  options?: GenerateTransferOffersOptions,
): TransferOffer[] {
  const { player, world, week, season } = state;
  if (player.retired) return [];

  // Free agents are handled by the dedicated free-agent trial/agent channel
  const registeredClubId = getRegisteredClubId(player);
  if (!registeredClubId) {
    return generateFreeAgentOffers(state, countryMap, rng);
  }

  const currentClub = world.clubs[registeredClubId];
  if (!currentClub) return [];

  const summer = isSummerWindow(week);
  const winter = isWinterWindow(week);
  const winterExitPath = winter ? options?.winterExitPath : undefined;
  const bosmanEligible =
    player.contract.endSeason <= season && week >= 27 && !player.preSignedContract;

  if (!summer && !winter && !bosmanEligible) {
    return [];
  }

  const offers: TransferOffer[] = [];
  const usedClubIds = new Set<string>([currentClub.id]);

  const isClubOnCooldown = (clubId: string) =>
    (state.negotiationCooldowns[clubId] ?? 0) > week;

  const getCountry = (code: string) => getFallbackCountry(countryMap, code);

  // 1. PRIORITY: Mentor Summon Offer (恩师召唤通道)
  const mentorManagers = Object.values(world.managers).filter(
    (m) =>
      m.relationshipTag === '恩师' &&
      m.currentClubId &&
      m.currentClubId !== currentClub.id &&
      !isClubOnCooldown(m.currentClubId),
  );

  for (const mentor of mentorManagers) {
    const mentorClub = world.clubs[mentor.currentClubId!];
    if (!mentorClub) continue;
    const mentorLeague = world.leagues[mentorClub.leagueId];
    if (!mentorLeague) continue;

    // Prioritize mentors now coaching at a higher platform (or equal+ when unhappy)
    const isHigherPlatform =
      mentorClub.reputation >= currentClub.reputation + 2 ||
      mentorClub.budgetTier > currentClub.budgetTier ||
      (player.lockerRoom.promiseTracker.justifiedTransferUnlocked &&
        mentorClub.reputation >= currentClub.reputation - 4);

    if (!isHigherPlatform) continue;

    const isOverseas = mentorClub.countryCode !== currentClub.countryCode;
    const offerType: 'transfer' | 'loan' | 'bosman' =
      bosmanEligible && isOverseas ? 'bosman' : summer || winter ? 'transfer' : 'bosman';
    if (offerType === 'bosman' && !(bosmanEligible && isOverseas)) continue;

    offers.push(
      buildOfferForClub({
        state,
        club: mentorClub,
        league: mentorLeague,
        country: getCountry(mentorClub.countryCode),
        offerType,
        rng,
        summonedByMentorId: mentor.id,
        summonedByMentorName: mentor.name,
        reasonText: `恩师${mentor.name}入主${mentorClub.name}后亲自致电邀约，希望与你再度携手冲击更高荣誉。`,
      }),
    );
    usedClubIds.add(mentorClub.id);
    break;
  }

  // 2. Release Clause Triggered Offers (标准 / 降级 / 欧冠专属违约金直砸)
  const candidateClubs = Object.values(world.clubs).filter(
    (c) => !usedClubIds.has(c.id) && !isClubOnCooldown(c.id) && Boolean(world.leagues[c.leagueId]),
  );
  const sellerLeague = world.leagues[currentClub.leagueId] ?? null;
  const sellerRank = getClubLeagueRank(state, currentClub);
  const marketVal = Math.max(
    player.marketValue || 0,
    estimatePlayerMarketValue(player, sellerLeague ?? undefined),
  );
  const clauseAmount = player.contract.releaseClauseAmount ?? 0;

  if (
    !player.contract.isLoan &&
    player.contract.releaseClauseType !== 'none' &&
    clauseAmount > 0 &&
    (summer || winter)
  ) {
    const clauseCandidates = candidateClubs
      .map((buyer) => {
        const buyerLeague = world.leagues[buyer.leagueId];
        if (!buyerLeague) return null;
        const buyerCountry = getCountry(buyer.countryCode);
        const buyerInUcl = isClubInUcl(state, buyer, buyerLeague, buyerCountry);
        const elig = resolveReleaseClauseEligibility(
          player.contract,
          buyer,
          currentClub,
          sellerRank,
          sellerLeague,
          buyerInUcl,
        );
        if (!elig.eligible || !elig.route) return null;

        const buyerAvg = getClubAverageRating(buyer);
        const wantsPlayer =
          player.ovr >= buyerAvg - 4 &&
          (buyer.reputation >= currentClub.reputation - 2 ||
            elig.route === 'relegation_clause' ||
            buyerInUcl);
        const canAfford =
          (marketVal >= clauseAmount * 0.9 && buyer.budgetTier >= 3) ||
          (buyer.budgetTier >= 5 && marketVal >= clauseAmount * 0.65) ||
          (elig.route === 'relegation_clause' && marketVal >= clauseAmount * 0.72 && buyer.budgetTier >= 2);
        if (!wantsPlayer || !canAfford) return null;

        return { buyer, buyerLeague, buyerCountry, route: elig.route };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.buyer.reputation - a.buyer.reputation);

    if (clauseCandidates.length > 0) {
      const picked = clauseCandidates[0];
      const clauseLabel =
        picked.route === 'relegation_clause'
          ? '降级解约金'
          : picked.route === 'ucl_clause'
            ? '欧冠专属解约金'
            : '解约金';
      offers.push(
        buildOfferForClub({
          state,
          club: picked.buyer,
          league: picked.buyerLeague,
          country: picked.buyerCountry,
          offerType: 'transfer',
          acquisitionRoute: picked.route,
          overrideTransferFee: clauseAmount,
          rng,
          reasonText: `重磅炸弹！${picked.buyer.name}决定直接砸下 €${Math.round(clauseAmount / 1_000_000)}M ${clauseLabel}（原合同条款触发），${currentClub.name}无权阻拦谈判，决定权完全掌握在你手中！`,
        }),
      );
      usedClubIds.add(picked.buyer.id);
    }
  }

  // 3. Bosman pre-contract offers (overseas clubs when last season & W27+)
  const playerFitScore = (c: ClubData): number => {
    const clubAvg = getClubAverageRating(c);
    const diff = Math.abs(player.ovr - clubAvg);
    const repBonus = player.reputation * 0.12 - Math.abs(c.reputation - (player.ovr * 0.92 + 4));
    return Math.max(1, 28 - diff * 2.2 + repBonus * 0.25);
  };

  if (bosmanEligible) {
    const overseasCandidates = candidateClubs
      .filter((c) => !usedClubIds.has(c.id) && c.countryCode !== currentClub.countryCode)
      .sort((a, b) => playerFitScore(b) - playerFitScore(a))
      .slice(0, 12);

    const bosmanTargets = rng.shuffle(overseasCandidates).slice(0, Math.min(2, overseasCandidates.length));
    for (const club of bosmanTargets) {
      if (usedClubIds.has(club.id)) continue;
      const league = world.leagues[club.leagueId];
      offers.push(
        buildOfferForClub({
          state,
          club,
          league,
          country: getCountry(club.countryCode),
          offerType: 'bosman',
          acquisitionRoute: 'bosman',
          rng,
          reasonText: `看中你合同即将到期的自由身机会，${club.name}递出博斯曼免签预合同报价。`,
        }),
      );
      usedClubIds.add(club.id);
    }
  }

  // 4. Regular Summer / Winter transfer & loan offers (respecting WinterExitPath)
  if (summer || winter) {
    const winterBonus =
      winterExitPath === 'public_request'
        ? 2
        : winterExitPath === 'agent_probe'
          ? 1
          : 0;
    const desiredTotal = clamp(
      (player.lockerRoom.promiseTracker.justifiedTransferUnlocked ? 4 : 3) +
        (player.agent.network >= 75 ? 1 : 0) +
        (player.ovr >= 80 ? 1 : 0) +
        winterBonus,
      2,
      6,
    );

    const currentAvg = getClubAverageRating(currentClub);
    const filteredCandidates = candidateClubs.filter((c) => {
      if (usedClubIds.has(c.id)) return false;
      if (winterExitPath === 'private_loan') {
        return getClubAverageRating(c) <= currentAvg + 1;
      }
      return true;
    });

    const scored = filteredCandidates
      .map((club) => ({
        item: club,
        weight:
          playerFitScore(club) +
          (winterExitPath === 'agent_probe' && club.countryCode !== currentClub.countryCode ? 6 : 0),
      }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, winterExitPath === 'agent_probe' ? 24 : 18);

    const pool = [...scored];
    while (offers.length < desiredTotal && pool.length > 0) {
      const picked = rng.weightedPick(pool);
      const idx = pool.findIndex((x) => x.item.id === picked.id);
      if (idx >= 0) pool.splice(idx, 1);
      if (usedClubIds.has(picked.id)) continue;

      const league = world.leagues[picked.leagueId];
      const clubAvg = getClubAverageRating(picked);
      const wantsLoan =
        !bosmanEligible &&
        (winterExitPath === 'private_loan'
          ? true
          : ((player.age <= 21 && player.ovr < currentAvg - 2) ||
              (player.lockerRoom.promiseTracker.actualStartRatio < 0.35 &&
                player.lockerRoom.promiseTracker.matchesEvaluated >= 4)) &&
            clubAvg <= currentAvg + 2 &&
            rng.chance(0.45));

      const offerType: 'transfer' | 'loan' = wantsLoan ? 'loan' : 'transfer';
      let reasonText: string;
      if (winterExitPath === 'private_loan') {
        reasonText = `通过低调私下租借渠道，${picked.name}愿为你提供宝贵的下半程稳定首发机会。`;
      } else if (winterExitPath === 'agent_probe') {
        reasonText = `经由经纪人暗中试探市场，${picked.name}对你的档案产生了兴趣（但消息可能引发媒体猜测）。`;
      } else if (winterExitPath === 'public_request') {
        reasonText = `你公开申请离队的消息震动转会市场，${picked.name}迅速递上正式报价试图抄底挖人！`;
      } else if (offerType === 'loan') {
        reasonText = `${picked.name}愿意提供稳定的上场锻炼机会，向你发起租借邀约。`;
      } else if (league.rules.wagePremiumMultiplier >= 1.6) {
        reasonText = `${picked.name}开出极具吸引力的免税高薪待遇，力邀你加盟。`;
      } else {
        reasonText = `${picked.name}球探部门对你长期追踪，认为你的风格非常适合球队补强计划。`;
      }

      offers.push(
        buildOfferForClub({
          state,
          club: picked,
          league,
          country: getCountry(picked.countryCode),
          offerType,
          acquisitionRoute: 'negotiated',
          rng,
          reasonText,
        }),
      );
      usedClubIds.add(picked.id);
    }
  }

  return offers;
}

// ============================================================================
// Free Agent Market Offers (Trial / Agent Pitch + Safety Net)
// ============================================================================

export function generateFreeAgentOffers(
  state: GameState,
  countryMap: Record<string, CountryData>,
  rng: SeededRNG,
  weeksUnemployed?: number,
): TransferOffer[] {
  const { player, world, week, season } = state;
  if (player.retired) return [];
  if (hasActiveClubRegistration(player) && player.contract.endSeason >= season) return [];

  const unemployedWeeks = Math.max(0, weeksUnemployed ?? Math.max(0, week - 1));
  const wageDecay = clamp(1 - unemployedWeeks * 0.035, 0.55, 1.0);
  const isClubOnCooldown = (clubId: string) =>
    (state.negotiationCooldowns[clubId] ?? 0) > week;

  const allClubs = Object.values(world.clubs).filter(
    (c) => !isClubOnCooldown(c.id) && Boolean(world.leagues[c.leagueId]),
  );
  if (allClubs.length === 0) return [];

  const scoreClub = (c: ClubData) => {
    const avg = getClubAverageRating(c);
    const diff = Math.abs(player.ovr - avg);
    const agePenalty = player.age >= 32 && c.reputation >= 82 ? 10 : 0;
    return Math.max(1, 30 - diff * 2.1 - agePenalty);
  };

  const targetCount = clamp(player.ovr >= 78 ? 3 : player.ovr >= 66 ? rng.int(2, 3) : rng.int(1, 2), 1, 3);
  const pickedClubs: ClubData[] = [];
  const usedIds = new Set<string>();

  // Guarantee at least 1 safety-net club (lower tier or lower reputation) so player never deadlocks
  const safetyNetPool = allClubs
    .filter((c) => {
      const league = world.leagues[c.leagueId];
      return league.tier === 2 || getClubAverageRating(c) <= player.ovr - 1;
    })
    .sort((a, b) => scoreClub(b) - scoreClub(a));

  if (safetyNetPool.length > 0) {
    const safePick = rng.pick(safetyNetPool.slice(0, Math.min(8, safetyNetPool.length)));
    pickedClubs.push(safePick);
    usedIds.add(safePick.id);
  }

  const remainingScored = allClubs
    .filter((c) => !usedIds.has(c.id))
    .map((c) => ({ item: c, weight: scoreClub(c) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 16);

  while (pickedClubs.length < targetCount && remainingScored.length > 0) {
    const chosen = rng.weightedPick(remainingScored);
    const idx = remainingScored.findIndex((x) => x.item.id === chosen.id);
    if (idx >= 0) remainingScored.splice(idx, 1);
    if (usedIds.has(chosen.id)) continue;
    pickedClubs.push(chosen);
    usedIds.add(chosen.id);
  }

  return pickedClubs.map((club, idx) => {
    const league = world.leagues[club.leagueId];
    const country = getFallbackCountry(countryMap, club.countryCode);
    const fairWage = estimateFairWeeklyWage(player, club, league, country);
    const discountedWage = roundWage(fairWage * wageDecay * rng.range(0.86, 0.98));
    const isSafetyNet = idx === 0 && league.tier === 2;
    const reasonText =
      unemployedWeeks >= 4
        ? `你已处于自由身 ${unemployedWeeks} 周，${club.name}借试训机会开出务实降薪免签合同，助你尽快重返赛场。`
        : isSafetyNet
          ? `${club.name}为你提供次级联赛主力保底合同，无需转会费即可火速注册复出。`
          : `经纪人为你牵线试训成功，${club.name}决定免签递上一份正式合同！`;

    return buildOfferForClub({
      state,
      club,
      league,
      country,
      offerType: 'transfer',
      acquisitionRoute: 'free_agent',
      overrideTransferFee: 0,
      overrideWageGross: discountedWage,
      rng,
      reasonText,
    });
  });
}

// ============================================================================
// Loan Buyout Decision Evaluation (Season End)
// ============================================================================

export function evaluateLoanBuyoutDecision(
  state: GameState,
  rng: SeededRNG,
): PendingLoanBuyout | null {
  const { player, world, season } = state;
  const contract = player.contract;
  if (player.retired || !contract.isLoan || !contract.parentClubId) return null;
  if (!contract.loanOptionType || contract.loanOptionType === 'pure') return null;

  const borrowerClubId = getRegisteredClubId(player);
  if (!borrowerClubId) return null;
  const borrowerClub = world.clubs[borrowerClubId];
  const parentClub = world.clubs[contract.parentClubId];
  if (!borrowerClub || !parentClub) return null;

  const borrowerLeague = world.leagues[borrowerClub.leagueId];
  if (!borrowerLeague) return null;
  const borrowerCountry: CountryData = {
    code: borrowerClub.countryCode,
    name: borrowerClub.countryCode,
    englishName: borrowerClub.countryCode,
    confederation: 'UEFA',
    isEU: true,
    taxRate: contract.taxRate,
    nationalTeamStrength: 70,
    commercialMarket: 60,
    ballonDorWeight: 0.8,
    firstNames: [],
    lastNames: [],
  };

  const ss = player.currentSeasonStats;
  const apps = ss.appearances;
  const mins = ss.minutes;
  const avgRating = ss.avgRating || 6.5;
  const marketVal = Math.max(player.marketValue || 0, estimatePlayerMarketValue(player, borrowerLeague));
  const buyoutFee = Math.max(
    500_000,
    Math.round(contract.loanBuyFee && contract.loanBuyFee > 0 ? contract.loanBuyFee : marketVal),
  );
  const manager = Object.values(world.managers).find((m) => m.currentClubId === borrowerClub.id);
  const trust = manager?.trustInPlayer ?? 55;

  const isMandatory = contract.loanOptionType === 'mandatory_buy';
  let trigger = false;
  let reasonText = '';

  if (isMandatory) {
    // Mandatory buyout clause triggers automatically once basic appearance/minute threshold is met
    if (apps >= 5 || mins >= 360) {
      trigger = true;
      reasonText = `本季代表${borrowerClub.name}出场 ${apps} 次（${mins} 分钟），正式触发合同中的强制买断条款（买断费 €${Math.round(buyoutFee / 1_000_000)}M）！`;
    }
  } else {
    // Optional buyout: evaluate playing time, rating, value surplus, club finances & manager trust
    const valueRatio = marketVal / Math.max(1, buyoutFee);
    const budgetScore = borrowerClub.budgetTier * 9;
    const perfScore = clamp((avgRating - 6.3) * 36, -18, 36);
    const appScore = clamp(apps * 1.4, 0, 28);
    const valueScore = clamp((valueRatio - 0.85) * 48, -22, 32);
    const trustScore = clamp((trust - 45) * 0.45, -16, 20);
    const totalScore = budgetScore + perfScore + appScore + valueScore + trustScore + rng.int(-6, 6);

    if (totalScore >= 58 && apps >= 6) {
      trigger = true;
      reasonText = `${borrowerClub.name}管理层与主帅对你的租借表现（${apps}场 · 均分${avgRating.toFixed(2)}）极为满意，决定激活 €${Math.round(buyoutFee / 1_000_000)}M 选择买断条款留住你！`;
    }
  }

  if (!trigger) return null;

  const fairWage = estimateFairWeeklyWage(player, borrowerClub, borrowerLeague, borrowerCountry);
  const years = player.age <= 23 ? 4 : player.age <= 28 ? 3 : 2;
  const proposedTerms = buildBaselineContractTerms(player, borrowerClub, borrowerLeague, borrowerCountry, season + 1, {
    type: 'transfer',
    wageGross: roundWage(Math.max(contract.weeklyWageGross, fairWage * 1.02)),
    years,
    squadStatus: inferExpectedSquadStatus(player, borrowerClub),
  });

  return {
    id: `buyout_${borrowerClub.id}_${season}`,
    season,
    borrowerClubId: borrowerClub.id,
    borrowerClubName: borrowerClub.name,
    parentClubId: parentClub.id,
    parentClubName: parentClub.name,
    buyoutFee,
    isMandatory,
    proposedTerms,
    reasonText,
  };
}

// ============================================================================
// Squad Status Promise Tracker
// ============================================================================

export interface SquadPromiseUpdateParams {
  started: boolean;
  playedMinutes?: number;
  eligible?: boolean;
  currentWeek?: number;
}

export function updateSquadPromiseTracker(
  player: PlayerState,
  paramsOrStarted: boolean | SquadPromiseUpdateParams,
): { unlockedJustifiedTransfer: boolean; message?: string } {
  const params: SquadPromiseUpdateParams =
    typeof paramsOrStarted === 'boolean'
      ? { started: paramsOrStarted, eligible: true }
      : paramsOrStarted;

  // Exclude injury, medical rest, and suspension matches from promise breach evaluation
  if (params.eligible === false) {
    return { unlockedJustifiedTransfer: false };
  }

  const started = Boolean(params.started);
  const currentWeek = params.currentWeek;
  const tracker = player.lockerRoom.promiseTracker;
  const promisedMeta = SQUAD_STATUS_META[tracker.promisedStatus];
  const prevMatches = tracker.matchesEvaluated;
  const prevStarts = Math.round(tracker.actualStartRatio * prevMatches);

  const nextMatches = prevMatches + 1;
  const nextStarts = prevStarts + (started ? 1 : 0);
  tracker.matchesEvaluated = nextMatches;
  tracker.eligibleMatches = (tracker.eligibleMatches ?? prevMatches) + 1;
  tracker.actualStartRatio = clamp(nextStarts / nextMatches, 0, 1);

  const expected = promisedMeta.expectedStartRatio;
  const isPromiseBreachedThisMatch =
    !started &&
    promisedMeta.rank >= SQUAD_STATUS_META.rotation.rank &&
    (tracker.actualStartRatio < expected - 0.08 || nextMatches <= 5);

  const alreadyCountedThisWeek =
    currentWeek !== undefined && tracker.lastEvaluatedWeek === currentWeek;

  if (isPromiseBreachedThisMatch) {
    if (!alreadyCountedThisWeek) {
      tracker.consecutiveWeeksBroken += 1;
      if (currentWeek !== undefined) {
        tracker.lastEvaluatedWeek = currentWeek;
      }
    }
  } else if (started) {
    if (tracker.actualStartRatio >= expected - 0.05) {
      tracker.consecutiveWeeksBroken = 0;
    } else if (!alreadyCountedThisWeek) {
      tracker.consecutiveWeeksBroken = Math.max(0, tracker.consecutiveWeeksBroken - 1);
      if (currentWeek !== undefined) {
        tracker.lastEvaluatedWeek = currentWeek;
      }
    }
  }

  const alreadyUnlocked = tracker.justifiedTransferUnlocked;
  if (
    !alreadyUnlocked &&
    promisedMeta.rank >= SQUAD_STATUS_META.rotation.rank &&
    (tracker.consecutiveWeeksBroken >= 6 ||
      (tracker.matchesEvaluated >= 8 &&
        tracker.actualStartRatio < expected * 0.5 &&
        tracker.consecutiveWeeksBroken >= 4))
  ) {
    tracker.justifiedTransferUnlocked = true;
    return {
      unlockedJustifiedTransfer: true,
      message: `俱乐部连续违背「${promisedMeta.label}」出场承诺，你已解锁“正当理由申请离队”权限！`,
    };
  }

  return { unlockedJustifiedTransfer: false };
}

// ============================================================================
// Lifestyle Ratchet & Private Staff
// ============================================================================

export function computePrivateStaffWeeklyFee(player: PlayerState): number {
  const ps = player.finance.privateStaff;
  return (
    PRIVATE_STAFF_WEEKLY_FEES.physio[ps.physioLevel] +
    PRIVATE_STAFF_WEEKLY_FEES.fitnessCoach[ps.fitnessCoachLevel] +
    PRIVATE_STAFF_WEEKLY_FEES.prTeam[ps.prTeamLevel]
  );
}

export function updateWeeklyFinances(
  player: PlayerState,
  countryCommercialMarket: number,
  rng: SeededRNG,
): {
  netWage: number;
  sponsorIncome: number;
  staffFee: number;
  expense: number;
  netCashflow: number;
  followerDelta: number;
  ratchetRaised: boolean;
} {
  const finance = player.finance;
  const tierMeta = LIFESTYLE_META[finance.lifestyleTier];
  const isFreeAgent = Boolean(player.isFreeAgent);
  const netWage = isFreeAgent ? 0 : Math.max(0, player.contract.weeklyWageNet);

  // Follower growth driven by reputation, lifestyle, and PR team
  const prLevel = finance.privateStaff.prTeamLevel;
  const repBase = Math.pow(Math.max(1, player.reputation), 2.15) * 0.6;
  const followerGrowth = Math.round(
    repBase * tierMeta.followerMult * (1 + prLevel * 0.28) * rng.range(0.75, 1.3),
  );
  finance.socialFollowers = Math.max(0, finance.socialFollowers + followerGrowth);

  // Commercial sponsorship income
  const marketFactor = 0.5 + clamp(countryCommercialMarket, 1, 100) / 100;
  // Free agents use a uniform commercial rights baseline (never inheriting old contract imageRightsPercent or taxRate)
  const imageShareFactor = isFreeAgent
    ? 0.75
    : 0.55 + clamp(player.contract.imageRightsPercent, 0, 100) / 140;
  const followerBonus = Math.sqrt(Math.max(0, finance.socialFollowers)) * 2.2;
  const sponsorRaw =
    (Math.pow(Math.max(0, player.reputation - 18), 1.95) * 8 + followerBonus) *
    marketFactor *
    tierMeta.sponsorMult *
    imageShareFactor *
    (1 + prLevel * 0.22) *
    rng.range(0.92, 1.08);
  const sponsorIncome = player.reputation >= 25 ? Math.round(sponsorRaw) : 0;

  const totalWeeklyIncome = netWage + sponsorIncome;
  const targetLifestyleSpend = Math.max(
    tierMeta.minWeeklyFloor,
    Math.round(totalWeeklyIncome * tierMeta.spendRatio),
  );

  // STRICT RATCHET: rises automatically with higher income, never falls automatically when income drops
  let ratchetRaised = false;
  if (targetLifestyleSpend > finance.ratchetFloorWeeklyExpense) {
    finance.ratchetFloorWeeklyExpense = targetLifestyleSpend;
    ratchetRaised = true;
  }

  const staffFee = computePrivateStaffWeeklyFee(player);
  const lifestyleSpend = Math.max(finance.ratchetFloorWeeklyExpense, targetLifestyleSpend);
  const expense = lifestyleSpend + staffFee;
  const netCashflow = totalWeeklyIncome - expense;

  finance.weeklySponsorshipIncome = sponsorIncome;
  finance.weeklyExpense = expense;
  finance.balance += netCashflow;
  finance.careerEarningsNet += totalWeeklyIncome;

  return {
    netWage,
    sponsorIncome,
    staffFee,
    expense,
    netCashflow,
    followerDelta: followerGrowth,
    ratchetRaised,
  };
}

export function changeLifestyleTier(
  player: PlayerState,
  newTier: LifestyleTier,
): {
  previousTier: LifestyleTier;
  newTier: LifestyleTier;
  moraleDelta: number;
  newFloor: number;
  message: string;
} {
  const previousTier = player.finance.lifestyleTier;
  if (previousTier === newTier) {
    return {
      previousTier,
      newTier,
      moraleDelta: 0,
      newFloor: player.finance.ratchetFloorWeeklyExpense,
      message: `维持当前「${LIFESTYLE_META[newTier].label}」生活方式。`,
    };
  }

  const prevMeta = LIFESTYLE_META[previousTier];
  const nextMeta = LIFESTYLE_META[newTier];
  const rankDiff = nextMeta.rank - prevMeta.rank;
  player.finance.lifestyleTier = newTier;

  let moraleDelta = 0;
  if (rankDiff < 0) {
    // Active downgrade hurts morale significantly (-8 per tier step)
    moraleDelta = rankDiff * 8;
    // Sticky ratchet relief: only trims part of fixed commitments
    const trimmed = Math.round(player.finance.ratchetFloorWeeklyExpense * Math.pow(0.75, Math.abs(rankDiff)));
    player.finance.ratchetFloorWeeklyExpense = Math.max(nextMeta.minWeeklyFloor, trimmed);
  } else {
    moraleDelta = rankDiff * 2;
    player.finance.ratchetFloorWeeklyExpense = Math.max(
      player.finance.ratchetFloorWeeklyExpense,
      nextMeta.minWeeklyFloor,
    );
  }

  player.morale = clamp(player.morale + moraleDelta, 0, 100);
  const staffFee = computePrivateStaffWeeklyFee(player);
  player.finance.weeklyExpense = player.finance.ratchetFloorWeeklyExpense + staffFee;

  const message =
    rankDiff < 0
      ? `主动将生活方式降档至「${nextMeta.label}」，生活开支缓慢回落，但士气受到 ${moraleDelta} 点打击。`
      : `升级生活方式至「${nextMeta.label}」，社媒曝光与商业吸引力提升，固定开支下限同步抬高。`;

  return {
    previousTier,
    newTier,
    moraleDelta,
    newFloor: player.finance.ratchetFloorWeeklyExpense,
    message,
  };
}

export function getPrivateStaffUpgradeCost(
  staffType: PrivateStaffType,
  currentLevel: 0 | 1 | 2 | 3,
): number {
  if (currentLevel === 3) return 0;
  return PRIVATE_STAFF_UPGRADE_COSTS[staffType][currentLevel];
}

export function upgradePrivateStaff(
  player: PlayerState,
  staffType: PrivateStaffType,
): {
  success: boolean;
  newLevel: 0 | 1 | 2 | 3;
  cost: number;
  message: string;
} {
  const key =
    staffType === 'physio'
      ? 'physioLevel'
      : staffType === 'fitnessCoach'
        ? 'fitnessCoachLevel'
        : 'prTeamLevel';
  const currentLevel = player.finance.privateStaff[key];
  const label = PRIVATE_STAFF_LABELS[staffType];

  if (currentLevel === 3) {
    return {
      success: false,
      newLevel: 3,
      cost: 0,
      message: `${label}已达顶级 Lv.3，无法继续升级。`,
    };
  }

  const cost = PRIVATE_STAFF_UPGRADE_COSTS[staffType][currentLevel];
  if (player.finance.balance < cost) {
    return {
      success: false,
      newLevel: currentLevel,
      cost,
      message: `资金不足，升级${label}至 Lv.${currentLevel + 1} 需要 €${cost.toLocaleString()}。`,
    };
  }

  const newLevel = (currentLevel + 1) as 0 | 1 | 2 | 3;
  player.finance.balance -= cost;
  player.finance.privateStaff[key] = newLevel;
  player.finance.weeklyExpense =
    player.finance.ratchetFloorWeeklyExpense + computePrivateStaffWeeklyFee(player);

  return {
    success: true,
    newLevel,
    cost,
    message: `成功将${label}升级至 Lv.${newLevel}，专业团队即刻投入运作。`,
  };
}

export type { AgentEntity };
