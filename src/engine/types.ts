// ============================================================================
// Pure TypeScript Canonical Types for Pitchside Football Career Simulator
// Zero React/DOM dependencies — shared across Engine, Data, Storage, and UI
// ============================================================================

export type Position =
  | 'ST'
  | 'LW'
  | 'RW'
  | 'CAM'
  | 'LM'
  | 'RM'
  | 'CM'
  | 'CDM'
  | 'LB'
  | 'RB'
  | 'CB'
  | 'GK';

export type PositionGroup = 'ATT' | 'MID' | 'DEF' | 'GK';

export type FootPreference = 'right' | 'left';
export type WeakFootLevel = 1 | 2 | 3 | 4 | 5;
export type GrowthCurve = 'early' | 'balanced' | 'late';

export type QualitativeOdds =
  | '十拿九稳'
  | '颇有把握'
  | '五五开'
  | '冒险一搏'
  | '孤注一掷';

export type GameMode = 'modern' | 'historical' | 'tutorial' | 'seed';
export type ThemeMode = 'dark' | 'light' | 'stealth';

export type BackgroundOrigin =
  | 'elite_academy'
  | 'grassroots_trial'
  | 'football_dynasty'
  | 'street_prodigy'
  | 'college_late_bloomer';

export interface CoreAttributes {
  pace: number;      // 1-99 (for GK: diving)
  shooting: number;  // 1-99 (for GK: handling)
  passing: number;   // 1-99 (for GK: kicking)
  dribbling: number; // 1-99 (for GK: reflexes)
  defending: number; // 1-99 (for GK: positioning)
  physical: number;  // 1-99 (for GK: command/aerial)
}

export interface MentalAttributes {
  composure: number;       // 1-99
  workRate: number;        // 1-99
  determination: number;   // 1-99
  ambition: number;        // 1-99
  loyalty: number;         // 1-99
  leadership: number;      // 1-99
  professionalism: number; // 1-99
  temperament: number;     // 1-99 (higher = calmer)
}

export interface HiddenProfile {
  ca: number;              // exact internal current ability (30-99)
  pa: number;              // exact internal potential ability (50-99) - NEVER expose directly
  growthCurve: GrowthCurve;
  injuryProneness: number; // 1-20 (higher = more injury-prone)
  bigMatchTendency: number;// 1-20
  consistency: number;     // 1-20
}

export type ScoutAccuracyLevel = '初步观察' | '持续追踪' | '深度球探' | '完全掌握';

export interface ScoutReport {
  accuracyLevel: ScoutAccuracyLevel;
  matchesObserved: number;
  perceivedPotentialTier: 1 | 2 | 3 | 4 | 5; // 5=世界级, 4=豪门主力, 3=顶级骨干, 2=次级核心, 1=潜力有限
  perceivedPotentialLabel: string;
  tierErrorOffset: -1 | 0 | 1;
  growthHint: string;
  personalitySummary: string;
  scoutNotes: string[];
  comparisonPlayer: string;
}

export type TraitCategory = 'positive' | 'double_edged' | 'negative';
export type TraitStage = 1 | 2 | 3; // 1=熟练(1.0x), 2=招牌(1.5x), 3=化境(2.2x)

export interface TraitDefinition {
  id: string;
  name: string;
  category: TraitCategory;
  description: string;
  stageEffects: [string, string, string];
  mutexGroup?: string;
  positions?: Position[];
  matchBonus: {
    goalMod?: number;
    assistMod?: number;
    ratingMod?: number;
    cardRiskMod?: number;
    fatigueMod?: number;
    injuryMod?: number;
    bigMatchMod?: number;
  };
}

export interface PlayerTrait {
  id: string;
  stage: TraitStage;
  xp: number; // 0-100 to reach stage 2, 100-250 to reach stage 3
  acquiredSeason: number;
  source: string;
}

export type CareerImprintId =
  | 'loyal_totem'
  | 'oathbreaker'
  | 'big_game_clutch'
  | 'glass_cannon'
  | 'iron_man'
  | 'media_darling'
  | 'enfant_terrible'
  | 'journeyman'
  | 'academy_son'
  | 'mercenary'
  | 'national_hero'
  | 'comeback_king';

export interface CareerImprint {
  id: CareerImprintId;
  name: string;
  description: string;
  polarity: 'positive' | 'negative' | 'mixed';
  earnedSeason: number;
  clubId?: string;
  clubName?: string;
  flippedFrom?: CareerImprintId;
}

export interface TacticalRoleDefinition {
  id: string;
  position: Position;
  name: string;
  englishName: string;
  description: string;
  attrWeights: CoreAttributes; // sum ~ 6.0
  preferredStyles: TacticalStyle[];
}

// ============================================================================
// Training, ACWR & Medical System
// ============================================================================

export type TrainingFocus =
  | 'pace'
  | 'shooting'
  | 'passing'
  | 'dribbling'
  | 'defending'
  | 'physical'
  | 'tactical'
  | 'recovery';

export type TrainingIntensity = 'light' | 'standard' | 'high' | 'extreme';

export type BodyPart =
  | 'hamstring'
  | 'quadriceps'
  | 'groin'
  | 'calf'
  | 'knee_meniscus'
  | 'knee_acl'
  | 'ankle'
  | 'shoulder'
  | 'back'
  | 'foot';

export type InjurySeverity = 'minor' | 'moderate' | 'serious' | 'catastrophic';

export interface ActiveInjury {
  id: string;
  bodyPart: BodyPart;
  name: string;
  severity: InjurySeverity;
  weeksRemaining: number;
  totalWeeks: number;
  canPlayWithInjection: boolean;
  injectionRiskMultiplier: number;
  sustainedWeek: number;
  sustainedSeason: number;
}

export interface BodyPartHistory {
  count: number;
  totalWeeksMissed: number;
  chronicRisk: number; // 0-1 additive risk multiplier
  permanentPenalty: Partial<CoreAttributes>;
}

export interface MedicalProfile {
  condition: number;         // 0-100 match energy
  sharpness: number;         // 0-100 match rhythm
  acuteLoad7d: number;       // rolling 7-day load (~0-140)
  chronicLoad28d: number;    // rolling 28-day average load (~20-100)
  acwr: number;              // acute / chronic (sweet spot 0.8-1.3, danger > 1.5)
  weeklyLoadHistory: number[]; // last 8 weeks
  activeInjury: ActiveInjury | null;
  rehabObservationWeeks: number; // post-injury fragile return window (1-2 weeks)
  lastRecoveredBodyPart?: BodyPart | null; // remembers real recovered body part (no default hamstring bug)
  cumulativeFatigueWeeks?: number; // consecutive high-load weeks
  permanentLoss?: Partial<CoreAttributes>; // permanent ceiling loss from severe injuries
  bodyPartHistory: Record<BodyPart, BodyPartHistory>;
  totalInjuries: number;
  totalWeeksInjured: number;
  seasonWeeksInjured?: number; // current season actual injured weeks (separate from lifetime)
  injectionsTaken: number;
}

// ============================================================================
// Contracts, Transfers, Loans & Personal Finances
// ============================================================================

export type SquadStatus =
  | 'key_player'
  | 'first_team'
  | 'rotation'
  | 'impact_sub'
  | 'youth';

export type ReleaseClauseType = 'none' | 'standard' | 'relegation' | 'ucl_only';
export type LoanOptionType = 'pure' | 'buy_option' | 'mandatory_buy';

export interface ContractTerms {
  clubId: string;
  years: number;
  weeklyWageGross: number;
  taxRate: number;
  weeklyWageNet: number;
  signingBonus: number;
  agentFeePercent: number;
  squadStatus: SquadStatus;
  releaseClauseType: ReleaseClauseType;
  releaseClauseAmount: number;
  goalBonus: number;       // per goal (or clean sheet for GK/CB)
  appearanceFee: number;
  trophyBonus: number;
  annualWageRisePercent: number; // 0-15
  imageRightsPercent: number;    // 0-100 player share
  extensionOption: 'none' | 'club_1yr' | 'player_1yr';
  startSeason: number;
  endSeason: number;
  isLoan?: boolean;
  parentClubId?: string;
  loanOptionType?: LoanOptionType;
  loanBuyFee?: number;
}

export interface NegotiationLogItem {
  round: number;
  actor: 'club' | 'player' | 'agent';
  summary: string;
  patienceDelta: number;
}

export interface NegotiationSession {
  id: string;
  type: 'renewal' | 'transfer' | 'loan' | 'bosman';
  clubId: string;
  clubName: string;
  patience: number; // 0-100
  round: number;
  status: 'active' | 'accepted' | 'collapsed' | 'walked_away';
  clubOffer: ContractTerms;
  playerDemand: ContractTerms;
  agentAdvice: {
    recommendedWageGross: number;
    recommendedStatus: SquadStatus;
    assessment: string;
    leverageNote: string;
  };
  history: NegotiationLogItem[];
  transferFee?: number;
  loanOptionType?: LoanOptionType;
  loanBuyFee?: number;
  offerId?: string;
}

export interface CompetitorSnapshot {
  name: string;
  age: number;
  role: string;
  ovrEstimate: string; // fog of war label e.g. "实力略高于你" / "旗鼓相当"
  ovrInternal: number;
  radar: CoreAttributes;
}

export type AcquisitionRoute =
  | 'negotiated'
  | 'release_clause'
  | 'relegation_clause'
  | 'ucl_clause'
  | 'bosman'
  | 'free_agent';

export type WinterExitPath = 'private_loan' | 'agent_probe' | 'public_request';

export interface PendingLoanBuyout {
  id: string;
  season: number;
  borrowerClubId: string;
  borrowerClubName: string;
  parentClubId: string;
  parentClubName: string;
  buyoutFee: number;
  isMandatory: boolean;
  proposedTerms: ContractTerms;
  reasonText: string;
}

export interface TransferOffer {
  id: string;
  type: 'transfer' | 'loan' | 'bosman';
  acquisitionRoute?: AcquisitionRoute;
  clubId: string;
  clubName: string;
  leagueName: string;
  countryCode: string;
  transferFee: number;
  loanOptionType?: LoanOptionType;
  loanBuyFee?: number;
  initialTerms: ContractTerms;
  competitors: CompetitorSnapshot[];
  tacticalFitScore: number; // 0-100
  expectedPlayingTimeLabel: string;
  continentalQualification: 'UCL' | 'UEL' | 'UECL' | 'LIBERTADORES' | 'AFC' | 'NONE';
  clubFinancialHealth: '富裕' | '稳健' | '紧绷' | '危机';
  expiresWeek: number;
  summonedByMentorId?: string;
  summonedByMentorName?: string;
  reasonText: string;
}

export type LifestyleTier = 'frugal' | 'comfortable' | 'luxury' | 'extravagant';

export interface PrivateStaff {
  physioLevel: 0 | 1 | 2 | 3;
  fitnessCoachLevel: 0 | 1 | 2 | 3;
  prTeamLevel: 0 | 1 | 2 | 3;
}

export interface PersonalFinance {
  balance: number;
  careerEarningsNet: number;
  lifestyleTier: LifestyleTier;
  ratchetFloorWeeklyExpense: number;
  weeklyExpense: number;
  weeklySponsorshipIncome: number;
  socialFollowers: number;
  privateStaff: PrivateStaff;
  history: { season: number; endBalance: number; netEarned: number }[];
}

// ============================================================================
// Locker Room & Persistent Relationships
// ============================================================================

export type TacticalStyle =
  | 'gegenpress'
  | 'tiki_taka'
  | 'counter_attack'
  | 'wing_play'
  | 'catenaccio'
  | 'balanced';

export type ManagerRelationTag = '恩师' | '信任' | '中立' | '怀疑' | '交恶';

export interface ManagerEntity {
  id: string;
  name: string;
  nationality: string;
  age: number;
  reputation: number; // 1-100
  tacticalStyle: TacticalStyle;
  preferredFormation: string;
  youthTrust: number; // 1-100
  strictness: number; // 1-100
  currentClubId: string | null;
  trustInPlayer: number; // 0-100
  seasonsWorkedTogether: number;
  relationshipTag: ManagerRelationTag;
  formerClubIds: string[];
  workedWithPlayer: boolean;
}

export type NpcRelationType = 'rival_internal' | 'rival_league' | 'mentor' | 'ally';

export interface NpcRelationship {
  id: string;
  name: string;
  nationality: string;
  age: number;
  position: Position;
  clubId: string;
  clubName: string;
  type: NpcRelationType;
  ovr: number;
  affinity: number;  // -100 to 100
  intensity: number; // 0-100
  headToHeadMatches: number;
  playerWins: number;
  npcWins: number;
  draws?: number;
  playerGoalsAgainst: number;
  npcGoalsAgainst: number;
  teachableTraitId?: string;
  historyNotes: string[];
  firstMetSeason?: number;
  formerClubId?: string;
  retiredToManagerId?: string;
}

export interface AgentEntity {
  id: string;
  name: string;
  agencyName: string;
  tier: 1 | 2 | 3 | 4;
  network: number;      // 1-100
  negotiation: number;  // 1-100
  greed: number;        // 1-100
  loyalty: number;      // 1-100
  commissionPercent: number;
  relationship: number; // 0-100
  bio: string;
}

export type LockerRoomTier =
  | 'youth_rookie'
  | 'fringe'
  | 'regular'
  | 'core_leader'
  | 'captain';

export type FactionId = 'academy' | 'foreign' | 'veterans';

export interface LockerRoomState {
  tier: LockerRoomTier;
  dressingRoomSupport: number; // 0-100
  factions: Record<
    FactionId,
    { id: FactionId; name: string; influence: number; relation: number }
  >;
  promiseTracker: {
    promisedStatus: SquadStatus;
    actualStartRatio: number;
    matchesEvaluated: number;
    eligibleMatches?: number; // excludes injury, medical rest, suspension
    lastEvaluatedWeek?: number; // prevents double-incrementing in double gameweeks
    consecutiveWeeksBroken: number;
    justifiedTransferUnlocked: boolean;
    transferRequested: boolean;
  };
  mediaReputation: number; // 0-100
  fanApproval: number;     // 0-100
  mediaPersona: string;
  publicLoyaltyClubId: string | null; // set if player publicly pledged loyalty
}

// ============================================================================
// World Data, Leagues, Clubs, Competitions & Era Snapshots
// ============================================================================

export type Confederation = 'UEFA' | 'CONMEBOL' | 'AFC' | 'CAF' | 'CONCACAF';

export interface CountryData {
  code: string;
  name: string;
  englishName: string;
  confederation: Confederation;
  isEU: boolean;
  taxRate: number;         // top marginal effective football tax rate (0.0 - 0.52)
  nationalTeamStrength: number; // 45-92
  commercialMarket: number;     // 1-100
  ballonDorWeight: number;      // 0.35 - 1.0
  firstNames: string[];
  lastNames: string[];
}

export interface LeagueRules {
  teamCount: number;
  promotionSlots: number;
  playoffSlots: number;
  relegationSlots: number;
  uclSlots: number;
  uelSlots: number;
  ueclSlots: number;
  releaseClauseMandate: 'mandatory' | 'common' | 'rare';
  wagePremiumMultiplier: number; // e.g. KSA 2.4x, MLS 1.25x
  ballonDorLeagueWeight: number; // e.g. PL/LaLiga 1.0, KSA 0.55
  medalMinAppearances: number;   // e.g. PL 5, generic 8
  hasWinterBreak: boolean;
}

export interface LeagueData {
  id: string;
  name: string;
  shortName: string;
  countryCode: string;
  tier: 1 | 2;
  reputation: number; // 1-100
  cupName: string;
  rules: LeagueRules;
  promotedToLeagueId?: string;
  relegatedToLeagueId?: string;
}

export interface ClubData {
  id: string;
  name: string;
  shortName: string;
  leagueId: string;
  countryCode: string;
  reputation: number;     // 1-100
  attack: number;         // 40-95
  midfield: number;       // 40-95
  defense: number;        // 40-95
  youthFacility: number;  // 1-100
  budgetTier: 1 | 2 | 3 | 4 | 5; // 5=Superclub
  primaryColor: string;
  secondaryColor: string;
  rivals: string[];       // club IDs
  stadiumName: string;
  initialManagerId?: string;
}

export interface LeagueTableRow {
  clubId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
}

export interface ContinentalBracketItem {
  round: string;
  homeClubId: string;
  awayClubId: string;
  homeScore: number;
  awayScore: number;
  winnerClubId: string;
}

export interface LeagueSeasonSchedule {
  leagueId: string;
  season: number;
  seasonSeed: number;
  scheduleVersion: number;
  orderedClubIds: string[]; // frozen order for deterministic Circle Method
  totalRounds: number;
  roundCalendar: Record<number, number[]>; // week -> roundIndices (0-based)
  nextRoundIndex: number; // next round to simulate for lightweight leagues
  settledFixtureIds: string[]; // idempotent guard against double-settling
}

export interface DomesticCupTie {
  id: string;
  roundIndex: number; // 0=R16, 1=QF, 2=SF, 3=Final
  roundName: string;
  week: number;
  homeClubId: string;
  awayClubId: string;
  played: boolean;
  homeScore?: number;
  awayScore?: number;
  decidedByPenalties?: boolean;
  winnerClubId?: string;
}

export interface DomesticCupState {
  countryCode: string;
  name: string;
  season: number;
  currentRoundIndex: number;
  ties: DomesticCupTie[];
  championClubId: string | null;
}

export interface ContinentalGroup {
  groupId: string; // 'A'..'H'
  clubIds: string[];
  table: LeagueTableRow[];
}

export interface ContinentalFixture {
  id: string;
  competitionId: 'ucl' | 'uel' | 'uecl' | 'libertadores' | 'afc_cl';
  stage: 'group' | 'league_phase' | 'playoff' | 'r16' | 'qf' | 'sf' | 'final';
  roundName: string;
  matchday: number;
  week: number;
  groupId?: string;
  tieId?: string; // links 2-legged knockout fixtures
  leg?: 1 | 2;
  homeClubId: string;
  awayClubId: string;
  played: boolean;
  homeScore?: number;
  awayScore?: number;
  decidedByPenalties?: boolean;
  winnerClubId?: string;
}

export interface ContinentalCompetitionState {
  id: 'ucl' | 'uel' | 'uecl' | 'libertadores' | 'afc_cl';
  name: string;
  format: 'group_32' | 'swiss_36' | 'knockout';
  participants: string[];
  groups?: ContinentalGroup[]; // populated for group_32 (8 groups of 4)
  fixtures?: ContinentalFixture[]; // authoritative fixtures for all stages
  leaguePhaseTable: LeagueTableRow[];
  knockoutRounds: ContinentalBracketItem[];
  championClubId: string | null;
}

export type InternationalTournamentType =
  | 'world_cup'
  | 'euro'
  | 'copa_america'
  | 'afcon'
  | 'asian_cup'
  | 'gold_cup';

export interface InternationalKnockoutMatch {
  id: string;
  tournamentId: string;
  stage: 'qf' | 'sf' | 'final';
  roundName: string;
  homeCountryCode: string;
  awayCountryCode: string;
  played: boolean;
  homeScore?: number;
  awayScore?: number;
  extraTime?: boolean;
  penaltyShootout?: { homePen: number; awayPen: number };
  winnerCountryCode?: string;
  tacticalDebrief?: string;
}

export interface InternationalTournamentState {
  tournamentId?: string;
  name: string;
  type: InternationalTournamentType;
  confederation?: Confederation | 'FIFA';
  year: number;
  calledUp: boolean;
  stageReached: string;
  championCountryCode: string | null;
  playerMatches: number;
  playerGoals: number;
  playerAssists: number;
  teams?: string[]; // 8 distinct qualified national team country codes
  matches?: InternationalKnockoutMatch[]; // 7 knockout matches (4 QF + 2 SF + 1 Final)
  currentStage?: 'qf' | 'sf' | 'final' | 'completed';
  activeFixtureId?: string | null;
  playerEliminated?: boolean;
  completed?: boolean;
}

export type DisciplineBucket = 'league' | 'domestic_cup' | 'continental' | 'international';

export interface PlayerDisciplineState {
  yellowsByBucket: Record<DisciplineBucket, number>;
  suspensionsByBucket: Record<DisciplineBucket, number>;
  totalYellowCards: number;
  totalRedCards: number;
  lastDismissalNote?: string;
}

export type CareerMemoryTag =
  | 'final_winner'
  | 'penalty_miss'
  | 'penalty_redemption'
  | 'former_club_away'
  | 'injured_trophy'
  | 'red_card_heartbreak'
  | 'loyalty_stand'
  | 'international_glory';

export interface CareerMatchMemory {
  id: string;
  fixtureId: string;
  season: number;
  week: number;
  competitionId: string;
  competitionName: string;
  opponentId: string;
  opponentName: string;
  minute: number;
  tag: CareerMemoryTag;
  scoreline: string;
  headline: string;
  importance: 1 | 2 | 3 | 4 | 5;
  consequenceIds: string[];
  bodyPart?: BodyPart;
}

export type CausalChainId =
  | 'causal_mentor_summons'
  | 'causal_displaced_teammate_reunion'
  | 'causal_injured_trophy_echo'
  | 'causal_mentor_becomes_manager'
  | 'causal_penalty_redemption_arc'
  | 'causal_former_club_reception'
  | 'causal_academy_letter'
  | 'causal_national_hero_return'
  | 'causal_red_card_maturity'
  | 'causal_decade_rival_respect';

export interface CausalEchoRecord {
  id: string;
  chainId: CausalChainId;
  title: string;
  originSummary: string;
  echoSummary: string;
  choiceLabel?: string;
  sourceSeason: number;
  triggeredSeason: number;
  triggeredWeek: number;
  sourceNpcId?: string;
  sourceNpcName?: string;
  sourceClubId?: string;
  sourceFixtureId?: string;
  sourceMemoryId?: string;
  bodyPart?: BodyPart;
  consequenceManagerId?: string;
  consequenceOfferId?: string;
}

export type TacticalClueTone = 'emerald' | 'amber' | 'crimson' | 'sky';

export interface TacticalContextClue {
  id: string;
  tag: string;
  text: string;
  tone: TacticalClueTone;
}

export type OpponentTacticalProfile = 'gegenpress' | 'catenaccio' | 'high_line' | 'wing_play' | 'balanced';
export type TacticalInstructionChoice = 'obey_defend' | 'hold_counter' | 'high_press';

export type MatchContext =
  | { scope: 'club'; clubId: string }
  | { scope: 'international'; countryCode: string; tournamentId: string };

export type SaveReceipt =
  | { kind: 'persistent'; savedAt: number; revision: number }
  | { kind: 'memory'; savedAt: number; revision: number }
  | { kind: 'failed'; error: string; revision: number };

export interface WorldAwardEntry {
  season: number;
  ballonDor: { name: string; clubName: string; countryCode: string; isPlayer: boolean; score: number }[];
  goldenBoy: { name: string; clubName: string; countryCode: string; isPlayer: boolean };
  europeanGoldenShoe: { name: string; clubName: string; goals: number; isPlayer: boolean };
  leagueTopScorer: { leagueId: string; name: string; clubName: string; goals: number; isPlayer: boolean }[];
}

export interface WorldTransferLogItem {
  season: number;
  week: number;
  playerName: string;
  fromClubName: string;
  toClubName: string;
  feeMillion: number;
  isPlayer?: boolean;
}

export interface EraSnapshot {
  startYear: number; // 2014 .. 2025
  label: string;     // e.g. "2015/16 · 莱斯特城奇迹与MSN时代"
  description: string;
  uclFormat: 'group_32' | 'swiss_36';
  clubOverrides: Record<
    string,
    { leagueId?: string; reputationDelta?: number; strengthDelta?: number; budgetTier?: 1 | 2 | 3 | 4 | 5 }
  >;
  managerAssignments: Record<string, string>; // clubId -> managerId
  iconicStars: { name: string; clubId: string; countryCode: string; position: Position; ovr: number; age: number }[];
}

// ============================================================================
// Matches, Live Commentary, Events & News
// ============================================================================

export type MatchCompetitionType =
  | 'league'
  | 'domestic_cup'
  | 'ucl'
  | 'uel'
  | 'uecl'
  | 'libertadores'
  | 'afc_cl'
  | 'world_cup'
  | 'continental_cup'
  | 'friendly';

export interface PlayerMatchStats {
  minutes: number;
  started: boolean;
  rating: number;
  goals: number;
  assists: number;
  xg: number;
  xa: number;
  keyPasses: number;
  dribbles: number;
  tackles: number;
  saves: number;
  yellowCards: number;
  redCard: boolean;
  fatigueCost: number;
  playedWithInjection: boolean;
}

export interface MatchResult {
  homeGoals: number;
  awayGoals: number;
  extraTime?: boolean;
  penaltyShootout?: { homePen: number; awayPen: number };
  winnerTeamId?: string;
  playerStats: PlayerMatchStats;
  manOfTheMatch: boolean;
  summaryLine: string;
  tacticalDebrief?: string;
}

export interface MatchFixture {
  id: string;
  season: number;
  week: number;
  competitionId?: string; // e.g. 'eng_1', 'cup_ENG', 'ucl', 'wc_2026'
  competitionType: MatchCompetitionType;
  competitionName: string;
  roundName: string;
  roundIndex?: number;
  tieLeg?: 1 | 2;
  firstLegScore?: {
    homeClubId: string;
    awayClubId: string;
    homeGoals: number;
    awayGoals: number;
  };
  matchContext?: MatchContext;
  opponentTacticalProfile?: OpponentTacticalProfile;
  homeClubId: string;
  awayClubId: string;
  opponentName: string;
  isHome: boolean;
  isDerby: boolean;
  isKeyMatch: boolean;
  keyMatchReason?: string;
  importance: 1 | 2 | 3 | 4 | 5;
  played: boolean;
  result?: MatchResult;
}

export type MatchSelectionStatus =
  | 'starter'
  | 'bench'
  | 'not_selected'
  | 'injured_out'
  | 'suspended';

export type AutoPlayStyle = 'balanced' | 'cautious' | 'creative' | 'aggressive';

export interface MomentOutcome {
  scoreDeltaPlayerTeam: number;
  scoreDeltaOpponentTeam: number;
  ratingDelta: number;
  trustDelta: number;
  moraleDelta: number;
  injuryExposure: number;
  traitXpId?: string;
  traitXpAmount?: number;
  yellowCard?: boolean;
  goal?: boolean;
  assist?: boolean;
  keyPass?: boolean;
  tackle?: boolean;
  save?: boolean;
}

export interface LiveMatchEvent {
  minute: number;
  type: 'kickoff' | 'goal' | 'chance' | 'card' | 'save' | 'injury' | 'sub' | 'decision' | 'whistle' | 'commentary';
  isKey: boolean;
  team: 'player' | 'opponent' | 'neutral';
  text: string;
  scoreSnapshot: string;
}

export interface KeyMomentChoice {
  id: string;
  label: string;
  description: string;
  oddsLabel: QualitativeOdds;
  internalSuccessProb: number; // NEVER displayed directly in UI
  styleTag: string;
  statHint: string;
  riskWarning?: string;
  signatureTraitId?: string;
  signatureTraitName?: string;
  signatureTraitStage?: 2 | 3; // 2=招牌专属, 3=化境专属
  /** Wave 11: qualitative mind-game badge (zero numbers/percentages) */
  mindGameTag?: string;
  mindGameTone?: TacticalClueTone;
  /** Wave 11: marks a counter-feint / anti-adaptation play for in-match tactical memory */
  isCounterFeint?: boolean;
  onSuccess: {
    goal?: boolean;
    assist?: boolean;
    keyPass?: boolean;
    tackle?: boolean;
    save?: boolean;
    ratingDelta: number;
    trustDelta: number;
    moraleDelta: number;
    traitXpId?: string;
    commentary: string;
  };
  onFailure: {
    concede?: boolean;
    yellowCard?: boolean;
    injuryRisk?: boolean;
    ratingDelta: number;
    trustDelta: number;
    moraleDelta: number;
    commentary: string;
  };
}

export type TacticalPatternId =
  | 'direct_finish'
  | 'playmake_link'
  | 'dribble_feint'
  | 'aggressive_duel'
  | 'composed_read';

export interface MatchTacticalPatternEntry {
  minute: number;
  pattern: TacticalPatternId;
  choiceId: string;
  succeeded: boolean;
  wasCounterFeint?: boolean;
}

export interface MatchTacticalMemory {
  recentPatterns: MatchTacticalPatternEntry[];
  anticipatedPattern: TacticalPatternId | null;
  adaptationLevel: 0 | 1 | 2;
  feintsSucceeded: number;
  timesReadByOpponent: number;
  lastMindGameNote?: string;
}

export interface KeyMomentPrompt {
  id: string;
  minute: number;
  title: string;
  situation: string;
  contextClues?: TacticalContextClue[];
  choices: KeyMomentChoice[];
}

export interface PreMatchMedicalDilemma {
  fixtureId: string;
  matchLabel: string;
  injuryName: string;
  bodyPart: BodyPart;
  isRehabWindow: boolean;
  doctorAdvice: string;
  options: {
    id: 'rest' | 'bench' | 'inject';
    label: string;
    description: string;
    oddsLabel: QualitativeOdds;
    riskText: string;
  }[];
}

export interface LiveMatchState {
  fixtureId: string; // authoritative ID (JSON round-trip safe!)
  fixture: MatchFixture; // read-only display snapshot
  minute: number;
  homeScore: number;
  awayScore: number;
  events: LiveMatchEvent[];
  pendingPreMatchDilemma: PreMatchMedicalDilemma | null;
  pendingMoment: KeyMomentPrompt | null;
  momentsRemaining: number[];
  playedWithInjection: boolean;
  injectionTargetPart?: BodyPart;
  injectionRiskProb?: number; // single-source prob carried from pre-match to post-match review
  plannedMinutesLimit?: number;
  selectionStatus?: MatchSelectionStatus;
  enteredAt?: number | null; // minute player entered pitch (0 for starter, ~60 for sub, null if unused)
  exitedAt?: number | null;  // minute player left pitch (90 or subbed off)
  startedAsSub: boolean;
  injuryExposureAccumulated?: number; // live moment risk + injection exposure settled post-match
  pendingTrustDelta?: number; // accumulated trust delta applied once in settleFixture
  pendingMoraleDelta?: number;
  pendingTraitXp?: { traitId: string; amount: number }[];
  dismissedAtMinute?: number | null; // set when sent off (2nd yellow or straight red)
  opponentTacticalProfile?: OpponentTacticalProfile;
  activeInstruction?: TacticalInstructionChoice | null;
  /** Wave 11: transient in-match tactical adaptation & counter-feint memory (released at FT) */
  tacticalMemory?: MatchTacticalMemory;
  extraTimePlayed?: boolean;
  penaltyShootout?: { homePen: number; awayPen: number } | null;
  winnerTeamId?: string | null;
  memoryTagsTriggered?: { tag: CareerMemoryTag; minute: number; headline: string }[];
  postMatchMedicalNote?: string;
  tacticalDebrief?: string;
  finalResult?: MatchResult; // generated exactly once at FT
  playerStats: PlayerMatchStats;
  finished: boolean;
  decisionOutcomes: string[];
}

export type NewsVoice = 'tactical' | 'tabloid' | 'ultras' | 'official';

export interface NewsArticle {
  id: string;
  season: number;
  week: number;
  voice: NewsVoice;
  outletName: string;
  headline: string;
  body: string;
  tags: string[];
  isImportant: boolean;
}

export interface EventChoice {
  id: string;
  label: string;
  description: string;
  oddsLabel?: QualitativeOdds;
  effectHint: string;
}

export type EventPriority = 'S' | 'A' | 'B' | 'C';
export type PacingPreset = 'immersive' | 'balanced' | 'fast';

export interface ActiveStoryEvent {
  id: string;
  arcId?: string;
  arcStage?: number;
  priority?: EventPriority;
  title: string;
  category: 'locker_room' | 'media' | 'manager' | 'agent' | 'personal' | 'national_team' | 'rival' | 'medical' | 'tutorial';
  body: string;
  speakerName?: string;
  speakerRole?: string;
  choices: EventChoice[];
  causalMeta?: {
    echoId: string;
    chainId: CausalChainId;
    sourceNpcId?: string;
    sourceClubId?: string;
    sourceFixtureId?: string;
    sourceMemoryId?: string;
    bodyPart?: BodyPart;
    builtWeek?: number;
    builtSeason?: number;
  };
}

export interface StoryArcProgress {
  arcId: string;
  stage: number;
  completed: boolean;
  flags: Record<string, string | number | boolean>;
  lastTriggeredSeason: number;
}

// ============================================================================
// Career Records, Season Summaries, Hall of Fame & Master Game State
// ============================================================================

export interface SeasonStats {
  season: number;
  age: number;
  clubId: string;
  clubName: string;
  leagueId: string;
  leagueName: string;
  isLoan: boolean;
  appearances: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  xg: number;
  xa: number;
  avgRating: number;
  manOfTheMatch: number;
  yellowCards: number;
  redCards: number;
  cleanSheets: number;
  trophies: string[];
  leaguePosition: number;
  endOvr: number;
  nationalCaps: number;
  nationalGoals: number;
}

export interface TrophyRecord {
  id: string;
  season: number;
  name: string;
  competitionType: MatchCompetitionType | 'award';
  clubName: string;
  tier: 'legendary' | 'major' | 'minor' | 'individual';
}

export interface CareerMilestone {
  season: number;
  week: number;
  title: string;
  detail: string;
  category: 'debut' | 'transfer' | 'trophy' | 'injury' | 'record' | 'imprint' | 'international' | 'retirement';
}

export interface SeasonSummaryReport {
  season: number;
  clubName: string;
  leagueName: string;
  leagueFinish: number;
  stats: SeasonStats;
  trophiesWon: string[];
  individualAwards: string[];
  ovrDelta: number;
  attributeDeltas: Partial<CoreAttributes>;
  traitEvolutions: string[];
  narrativeHeadline: string;
  narrativeBody: string;
  contractWarning?: string;
  promotedOrRelegated?: string;
}

export interface PlayerCompetitionStats {
  season: number;
  clubId: string;
  clubName: string;
  competitionId: string;
  competitionType: MatchCompetitionType;
  appearances: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  ratingSum: number;
}

export interface WeekContext {
  season: number;
  week: number;
  completedFixtureIds: string[];
  matchLoad: number;
  matchMinutes: number;
  injectionExposure: number;
  trainingSettled: boolean;
}

export interface SchedulerBudgetState {
  season: number;
  aTierStopsUsed: number;
  aTierBudgetMax: number;
  lastATierStopWeek: number;
  keyMatchesPausedUsed?: number;
  keyMatchesBudgetMax?: number;
  lastHighAcwrAlertWeek: number;
  lastContractAlertSeason: number;
}

export interface AutoStopSettings {
  preset?: PacingPreset;
  stopOnKeyMatch: boolean;
  stopOnHighAcwrOrInjury: boolean;
  stopOnTransferOrContract: boolean;
  stopOnStoryEvent: boolean;
  stopOnTransferWindow: boolean;
  stopOnMonthEnd: boolean;
  autoPlayStyle?: AutoPlayStyle;
}

export interface PlayerState {
  name: string;
  nationality: string;
  position: Position;
  roleId: string;
  shirtNumber: number;
  age: number;
  birthSeason: number;
  preferredFoot: FootPreference;
  weakFoot: WeakFootLevel;
  origin: BackgroundOrigin;
  attributes: CoreAttributes;
  mental: MentalAttributes;
  hidden: HiddenProfile;
  ovr: number;
  morale: number;        // 0-100
  reputation: number;    // 0-100 (local -> global icon)
  marketValue: number;   // EUR
  scoutReport: ScoutReport;
  traits: PlayerTrait[];
  imprints: CareerImprint[];
  medical: MedicalProfile;
  clubId: string;
  lastClubId?: string; // preserves historical last club when player becomes Free Agent
  isFreeAgent?: boolean; // derived / synced when contract expired without club
  contract: ContractTerms;
  parentContract?: ContractTerms | null; // preserved parent club contract during active loan
  preSignedContract: ContractTerms | null; // Bosman next-season contract
  formerClubIds?: string[]; // authoritative career club history
  finance: PersonalFinance;
  lockerRoom: LockerRoomState;
  agent: AgentEntity;
  nationalTeamCaps: number;
  nationalTeamGoals: number;
  nationalTeamAssists: number;
  nationalTeamCallUp: boolean;
  currentSeasonStats: SeasonStats;
  competitionStats?: Record<string, PlayerCompetitionStats>; // key: `${season}|${clubId}|${competitionId}`
  discipline?: PlayerDisciplineState;
  paidTrophyBonusIds?: string[]; // idempotent ledger of paid contractual trophy bonuses
  careerMemories?: CareerMatchMemory[]; // high-impact match memories persisted across career
  trainingFocus: TrainingFocus;
  trainingIntensity: TrainingIntensity;
  retired: boolean;
  retirementReason?: string;
  retirementBiography?: string;
}

export interface WorldRuntimeState {
  eraStartYear: number;
  clubs: Record<string, ClubData>;
  leagues: Record<string, LeagueData>;
  standings: Record<string, LeagueTableRow[]>;
  leagueSchedules?: Record<string, LeagueSeasonSchedule>;
  domesticCups?: Record<string, DomesticCupState>; // countryCode -> cup bracket
  managers: Record<string, ManagerEntity>;
  continental: Record<string, ContinentalCompetitionState>;
  internationalTournament: InternationalTournamentState | null;
  awardsHistory: WorldAwardEntry[];
  transferLog: WorldTransferLogItem[];
  iconicStars: { name: string; clubId: string; countryCode: string; position: Position; ovr: number; age: number }[];
}

export interface GameState {
  saveId: string;
  version: string;
  schemaVersion?: number;
  mode: GameMode;
  seed: string;
  prngState: number;
  season: number;      // e.g. 2025 means 2025/26
  week: number;        // 1..52
  player: PlayerState;
  world: WorldRuntimeState;
  relationships: NpcRelationship[];
  fixtures: MatchFixture[];
  weekContext?: WeekContext;
  schedulerBudget?: SchedulerBudgetState;
  activeLiveMatch: LiveMatchState | null;
  pendingOffers: TransferOffer[];
  pendingLoanBuyout?: PendingLoanBuyout | null;
  activeNegotiation: NegotiationSession | null;
  negotiationCooldowns: Record<string, number>; // clubId -> week until retry
  pendingEvent: ActiveStoryEvent | null;
  storyArcs: Record<string, StoryArcProgress>;
  triggeredEventIds: string[];
  causalEchoes?: CausalEchoRecord[];
  news: NewsArticle[];
  seasonHistory: SeasonStats[];
  trophies: TrophyRecord[];
  milestones: CareerMilestone[];
  pendingSeasonSummary: SeasonSummaryReport | null;
  pendingInternationalTournament?: InternationalTournamentState | null;
  autoStop: AutoStopSettings;
  tutorialStep: number;
  lastUpdatedAt: number;
}

export interface SaveSlotSummary {
  saveId: string;
  playerName: string;
  nationality: string;
  position: Position;
  age: number;
  ovr: number;
  clubName: string;
  season: number;
  week: number;
  mode: GameMode;
  seed: string;
  retired: boolean;
  lastUpdatedAt: number;
}

export interface HallOfFameEntry {
  id: string;
  playerName: string;
  nationality: string;
  position: Position;
  seed: string;
  startSeason: number;
  retireSeason: number;
  retireAge: number;
  peakOvr: number;
  totalAppearances: number;
  totalGoals: number;
  totalAssists: number;
  nationalCaps: number;
  nationalGoals: number;
  trophiesCount: number;
  ballonDors: number;
  clubsPlayed: string[];
  imprints: string[];
  legacyScore: number;
  legacyTier: '足坛传奇' | '一代宗师' | '顶级名宿' | '联赛名将' | '职业旅人';
  biography: string;
  recordedAt: number;
}

// Creation Wizard Draft
export interface CreationDraft {
  mode: GameMode;
  startYear: number;
  seed: string;
  name: string;
  nationality: string;
  position: Position;
  roleId: string;
  shirtNumber: number;
  preferredFoot: FootPreference;
  weakFoot: WeakFootLevel;
  rerollsRemaining: number;
  generatedProfile: {
    attributes: CoreAttributes;
    mental: MentalAttributes;
    hidden: HiddenProfile;
    ovr: number;
    origin: BackgroundOrigin;
    scoutReport: ScoutReport;
    initialTraits: PlayerTrait[];
    academyOffers: {
      clubId: string;
      clubName: string;
      leagueName: string;
      pitch: string;
      tag: string;
      expectedPath: string;
      youthFacility: number;
      clubReputation: number;
      initialTerms: ContractTerms;
    }[];
  } | null;
}

// Custom World Data Pack Schema
export interface CustomWorldPack {
  packName: string;
  packVersion: string;
  author?: string;
  description?: string;
  clubs?: Partial<ClubData>[];
  managers?: Partial<ManagerEntity>[];
  leagues?: Partial<LeagueData>[];
}
