import React, { useState } from 'react';
import type {
  ActiveStoryEvent,
  ContractTerms,
  LiveMatchState,
  MatchFixture,
  MedicalProfile,
  NegotiationSession,
  NewsArticle,
  PendingLoanBuyout,
  Position,
  SeasonSummaryReport,
  SquadStatus,
  TrainingFocus,
  TrainingIntensity,
  TransferOffer,
} from '../../engine/types';
import type { LockerRoomInteractionAction } from '../../engine/gameController';
import {
  POSITION_META,
  SQUAD_STATUS_META,
  TRAINING_FOCUS_LABELS,
  TRAINING_INTENSITY_META,
  calculateContractEndSeason,
  formatMoney,
  formatSeasonLabel,
  formatWage,
  patienceToQualitativeLabel,
  weekToCalendarLabel,
} from '../../engine/constants';
import { computeNetWage } from '../../engine/contractAndTransfer';

export interface StealthPendingAction {
  id: string;
  label: string;
  detail?: string;
  onTrigger: () => void;
}

export interface StealthTableViewProps {
  season: number;
  week: number;
  playerName: string;
  nationalityLabel: string;
  position: Position;
  age: number;
  ovr: number;
  morale: number;
  reputation: number;
  marketValue: number;
  clubName: string;
  leagueName: string;
  potentialLabel: string;
  scoutAccuracy: string;
  medical: MedicalProfile;
  trainingFocus: TrainingFocus;
  trainingIntensity: TrainingIntensity;
  contract: ContractTerms;
  isFreeAgent?: boolean;
  financeBalance: number;
  weeklyExpense: number;
  pendingOffersCount: number;
  pendingOffers?: TransferOffer[];
  activeNegotiation?: NegotiationSession | null;
  activeLiveMatch?: LiveMatchState | null;
  pendingEvent?: ActiveStoryEvent | null;
  pendingLoanBuyout?: PendingLoanBuyout | null;
  pendingSeasonSummary?: SeasonSummaryReport | null;
  lastSaveError?: string | null;
  currentClubMentorCount?: number;
  upcomingFixtures: MatchFixture[];
  recentNews: NewsArticle[];
  seasonStatsSummary: {
    appearances: number;
    starts: number;
    goals: number;
    assists: number;
    avgRating: number;
  };
  pendingActions?: StealthPendingAction[];
  canAdvance?: boolean;
  onAdvanceWeek?: () => void;
  onSmartAdvance?: () => void;
  onChangeTrainingFocus?: (focus: TrainingFocus) => void;
  onChangeTrainingIntensity?: (intensity: TrainingIntensity) => void;
  onDecidePreMatchMedical?: (decision: 'rest' | 'bench' | 'inject') => void;
  onStepLiveMatch?: () => void;
  onMakeLiveMatchChoice?: (choiceId: string) => void;
  onSkipLiveMatch?: () => void;
  onFinishLiveMatch?: () => void;
  onChooseStoryOption?: (choiceId: string) => void;
  onRespondLoanBuyout?: (accept: boolean) => void;
  onStartOfferNegotiation?: (offerId: string) => void;
  onDeclineOffer?: (offerId: string) => void;
  onSubmitCounterOffer?: (demand: ContractTerms) => void;
  onAcceptDeal?: () => void;
  onWalkAwayDeal?: () => void;
  onLockerRoomAction?: (action: LockerRoomInteractionAction) => void;
  onConfirmSeasonSummary?: () => void;
  onExitStealth?: () => void;
  onSave?: () => void;
  children?: React.ReactNode;
  className?: string;
}

type StealthTab = 'all' | 'schedule' | 'training' | 'contract' | 'news';

const TAB_ITEMS: { id: StealthTab; label: string }[] = [
  { id: 'all', label: '综合报表' },
  { id: 'schedule', label: '日程记录' },
  { id: 'training', label: '指标与负荷' },
  { id: 'contract', label: '财务与协议' },
  { id: 'news', label: '信息简报' },
];

const FOCUS_OPTIONS = Object.keys(TRAINING_FOCUS_LABELS) as TrainingFocus[];
const INTENSITY_OPTIONS = Object.keys(TRAINING_INTENSITY_META) as TrainingIntensity[];

export const StealthTableView: React.FC<StealthTableViewProps> = ({
  season,
  week,
  playerName,
  nationalityLabel,
  position,
  age,
  ovr,
  morale,
  reputation,
  marketValue,
  clubName,
  leagueName,
  potentialLabel,
  scoutAccuracy,
  medical,
  trainingFocus,
  trainingIntensity,
  contract,
  isFreeAgent = false,
  financeBalance,
  weeklyExpense,
  pendingOffersCount,
  pendingOffers = [],
  activeNegotiation = null,
  activeLiveMatch = null,
  pendingEvent = null,
  pendingLoanBuyout = null,
  pendingSeasonSummary = null,
  lastSaveError = null,
  currentClubMentorCount = 0,
  upcomingFixtures,
  recentNews,
  seasonStatsSummary,
  pendingActions = [],
  canAdvance = true,
  onAdvanceWeek,
  onSmartAdvance,
  onChangeTrainingFocus,
  onChangeTrainingIntensity,
  onDecidePreMatchMedical,
  onStepLiveMatch,
  onMakeLiveMatchChoice,
  onSkipLiveMatch,
  onFinishLiveMatch,
  onChooseStoryOption,
  onRespondLoanBuyout,
  onStartOfferNegotiation,
  onDeclineOffer,
  onSubmitCounterOffer,
  onAcceptDeal,
  onWalkAwayDeal,
  onLockerRoomAction,
  onConfirmSeasonSummary,
  onExitStealth,
  onSave,
  children,
  className = '',
}) => {
  const [activeTab, setActiveTab] = useState<StealthTab>('all');
  const [counterWage, setCounterWage] = useState<number>(0);
  const [counterYears, setCounterYears] = useState<number>(3);
  const [counterStatus, setCounterStatus] = useState<SquadStatus>('first_team');
  const [lastNegKey, setLastNegKey] = useState<string>('');

  const curNegKey = activeNegotiation ? `${activeNegotiation.id}#${activeNegotiation.round}` : '';
  if (activeNegotiation && curNegKey !== lastNegKey) {
    setLastNegKey(curNegKey);
    setCounterWage(activeNegotiation.playerDemand.weeklyWageGross);
    setCounterYears(activeNegotiation.playerDemand.years);
    setCounterStatus(activeNegotiation.playerDemand.squadStatus);
  }

  const seasonLabel = formatSeasonLabel(season);
  const calendarLabel = weekToCalendarLabel(season, week);
  const posName = POSITION_META[position].name;

  const cellBorder = 'border border-[var(--border-subtle)]';
  const thCls = `${cellBorder} px-2.5 py-1.5 text-left font-semibold text-[11px] bg-[var(--bg-elevated)] text-[var(--text-secondary)] whitespace-nowrap`;
  const tdCls = `${cellBorder} px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] tabular-nums`;
  const btnCls =
    'px-2.5 py-1 text-[11px] font-medium border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer';

  const showSchedule = activeTab === 'all' || activeTab === 'schedule';
  const showTraining = activeTab === 'all' || activeTab === 'training';
  const showContract = activeTab === 'all' || activeTab === 'contract';
  const showNews = activeTab === 'all' || activeTab === 'news';

  return (
    <div
      className={`min-h-screen w-full text-[var(--text-primary)] bg-[var(--bg-canvas)] font-sans ${className}`}
    >
      {/* Top Spreadsheet Toolbar */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="text-[13px] font-bold tracking-tight truncate">
              人员绩效台账 / FY{seasonLabel}
            </span>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">
              W{String(week).padStart(2, '0')} · {calendarLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onAdvanceWeek && (
              <button
                type="button"
                className={btnCls}
                disabled={!canAdvance}
                onClick={onAdvanceWeek}
              >
                推进 +1周
              </button>
            )}
            {onSmartAdvance && (
              <button
                type="button"
                className={`${btnCls} font-semibold`}
                disabled={!canAdvance}
                onClick={onSmartAdvance}
              >
                快进至待办
              </button>
            )}
            {lastSaveError && onSave && (
              <button
                type="button"
                className={`${btnCls} font-bold`}
                style={{ color: 'var(--accent-crimson)', borderColor: 'var(--accent-crimson)' }}
                onClick={onSave}
                title={lastSaveError}
              >
                [存档异常]
              </button>
            )}
            {onSave && (
              <button type="button" className={btnCls} onClick={onSave}>
                保存
              </button>
            )}
            {onExitStealth && (
              <button type="button" className={btnCls} onClick={onExitStealth}>
                退出报表视图
              </button>
            )}
          </div>
        </div>

        {/* Minimal text tabs */}
        <nav
          className="max-w-6xl mx-auto mt-2 flex items-center gap-1 overflow-x-auto"
          aria-label="报表分区"
        >
          {TAB_ITEMS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 text-[11px] border whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold'
                    : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-3 py-3 flex flex-col gap-3">
        {/* Inline Live Match Spreadsheet Control (zero exit from stealth) */}
        {activeLiveMatch && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1.5 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <span className="tabular-nums">
                实时记录 [{activeLiveMatch.fixture.competitionName} · {activeLiveMatch.fixture.roundName}]：
                {activeLiveMatch.fixture.isHome ? clubName : activeLiveMatch.fixture.opponentName}{' '}
                {activeLiveMatch.homeScore}:{activeLiveMatch.awayScore}{' '}
                {!activeLiveMatch.fixture.isHome ? clubName : activeLiveMatch.fixture.opponentName}{' '}
                ({activeLiveMatch.finished ? 'FT 90\'' : `${activeLiveMatch.minute}'`})
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                {!activeLiveMatch.finished && !activeLiveMatch.pendingPreMatchDilemma && !activeLiveMatch.pendingMoment && onStepLiveMatch && (
                  <button type="button" className={btnCls} onClick={onStepLiveMatch}>
                    步进
                  </button>
                )}
                {!activeLiveMatch.finished && !activeLiveMatch.pendingPreMatchDilemma && onSkipLiveMatch && (
                  <button type="button" className={btnCls} onClick={onSkipLiveMatch}>
                    跳过
                  </button>
                )}
                {activeLiveMatch.finished && onFinishLiveMatch && (
                  <button type="button" className={`${btnCls} font-semibold`} onClick={onFinishLiveMatch}>
                    结束
                  </button>
                )}
              </span>
            </div>

            {activeLiveMatch.pendingPreMatchDilemma && onDecidePreMatchMedical && (
              <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-2 text-[11.5px]">
                <div className="font-semibold">
                  赛前医疗诊断：{activeLiveMatch.pendingPreMatchDilemma.injuryName} —{' '}
                  <span className="font-normal text-[var(--text-secondary)]">
                    {activeLiveMatch.pendingPreMatchDilemma.doctorAdvice}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeLiveMatch.pendingPreMatchDilemma.options.map((opt, idx) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={btnCls}
                      onClick={() => onDecidePreMatchMedical(opt.id)}
                    >
                      [{idx + 1}] {opt.label} ({opt.oddsLabel}) — {opt.riskText}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeLiveMatch.pendingMoment && onMakeLiveMatchChoice && (
              <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-2 text-[11.5px]">
                <div>
                  <span className="font-semibold tabular-nums">
                    [{activeLiveMatch.pendingMoment.minute}&apos;] {activeLiveMatch.pendingMoment.title}：
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {activeLiveMatch.pendingMoment.situation}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {activeLiveMatch.pendingMoment.choices.map((ch, idx) => (
                    <button
                      key={ch.id}
                      type="button"
                      className={`${btnCls} text-left`}
                      onClick={() => onMakeLiveMatchChoice(ch.id)}
                    >
                      [{idx + 1}] {ch.label} [{ch.oddsLabel}]
                      {ch.signatureTraitStage === 3
                        ? ' [化境]'
                        : ch.signatureTraitStage === 2
                          ? ' [招牌]'
                          : ''}
                      <div className="text-[10.5px] font-normal text-[var(--text-muted)] mt-0.5">
                        {ch.description}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeLiveMatch.finished && (
              <div className="px-2.5 py-2 border-b border-[var(--border-subtle)] text-[11.5px] tabular-nums space-y-1">
                <div>
                  终场统计：{activeLiveMatch.playerStats.minutes}&apos; | 进球 {activeLiveMatch.playerStats.goals} | 助攻 {activeLiveMatch.playerStats.assists} | 评分 {activeLiveMatch.playerStats.rating.toFixed(1)} | 体能 -{Math.round(activeLiveMatch.playerStats.fatigueCost)}
                </div>
                {activeLiveMatch.postMatchMedicalNote && (
                  <div className="text-[var(--text-secondary)]">
                    队医复查：{activeLiveMatch.postMatchMedicalNote}
                  </div>
                )}
              </div>
            )}

            <div className="max-h-40 overflow-y-auto">
              <table className="w-full border-collapse">
                <tbody>
                  {activeLiveMatch.events.slice(-8).reverse().map((ev, idx) => (
                    <tr key={`${ev.minute}-${idx}`} className="border-t border-[var(--border-subtle)] first:border-t-0">
                      <td className="px-2 py-1 text-[11px] tabular-nums w-12 text-[var(--text-muted)]">{ev.minute}&apos;</td>
                      <td className={`px-2 py-1 text-[11px] ${ev.isKey ? 'font-semibold' : 'text-[var(--text-secondary)]'}`}>
                        {ev.text}
                      </td>
                      <td className="px-2 py-1 text-[11px] tabular-nums text-right w-14 text-[var(--text-muted)]">
                        {ev.scoreSnapshot}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Inline Annual Performance Settlement (SeasonSummary) */}
        {pendingSeasonSummary && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1.5 text-[11px] font-bold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <span>
                年度考核结算 · FY{formatSeasonLabel(pendingSeasonSummary.season)}（{pendingSeasonSummary.clubName} / {pendingSeasonSummary.leagueName}）
              </span>
              {onConfirmSeasonSummary && (
                <button
                  type="button"
                  className={`${btnCls} font-semibold`}
                  onClick={onConfirmSeasonSummary}
                >
                  确认进入新财年
                </button>
              )}
            </div>
            <div className="p-2.5 space-y-2 text-[11.5px]">
              <div>
                <strong>{pendingSeasonSummary.narrativeHeadline}</strong> —{' '}
                <span className="text-[var(--text-secondary)]">{pendingSeasonSummary.narrativeBody}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[560px]">
                  <thead>
                    <tr>
                      <th className={thCls}>联赛排名</th>
                      <th className={thCls}>出场/首发</th>
                      <th className={thCls}>进球</th>
                      <th className={thCls}>助攻</th>
                      <th className={thCls}>均分</th>
                      <th className={thCls}>评级变动</th>
                      <th className={thCls}>荣誉/奖杯</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className={tdCls}>第 {pendingSeasonSummary.leagueFinish} 名</td>
                      <td className={tdCls}>
                        {pendingSeasonSummary.stats.appearances} / {pendingSeasonSummary.stats.starts}
                      </td>
                      <td className={tdCls}>{pendingSeasonSummary.stats.goals}</td>
                      <td className={tdCls}>{pendingSeasonSummary.stats.assists}</td>
                      <td className={tdCls}>{pendingSeasonSummary.stats.avgRating.toFixed(2)}</td>
                      <td className={tdCls}>
                        {pendingSeasonSummary.ovrDelta >= 0
                          ? `+${pendingSeasonSummary.ovrDelta}`
                          : pendingSeasonSummary.ovrDelta}
                      </td>
                      <td className={tdCls}>
                        {[
                          ...pendingSeasonSummary.trophiesWon,
                          ...pendingSeasonSummary.individualAwards,
                        ].join('、') || '无'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {(pendingSeasonSummary.promotedOrRelegated || pendingSeasonSummary.contractWarning) && (
                <div className="text-[11px] text-[var(--text-secondary)] space-x-3">
                  {pendingSeasonSummary.promotedOrRelegated && (
                    <span>[升降级] {pendingSeasonSummary.promotedOrRelegated}</span>
                  )}
                  {pendingSeasonSummary.contractWarning && (
                    <span>[合同提醒] {pendingSeasonSummary.contractWarning}</span>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Inline Loan Buyout Decision Row */}
        {pendingLoanBuyout && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              待办决议 · 租借买断协议 ({pendingLoanBuyout.isMandatory ? '强制买断' : '选择买断'})
            </div>
            <div className="p-2.5 text-[11.5px] space-y-2">
              <div className="tabular-nums">
                买断方：<strong>{pendingLoanBuyout.borrowerClubName}</strong> | 母队：{pendingLoanBuyout.parentClubName} | 买断费：<strong>{formatMoney(pendingLoanBuyout.buyoutFee)}</strong> | 新合同：{formatWage(pendingLoanBuyout.proposedTerms.weeklyWageNet)} 税后 / {pendingLoanBuyout.proposedTerms.years} 年 / {SQUAD_STATUS_META[pendingLoanBuyout.proposedTerms.squadStatus].label}
              </div>
              <div className="text-[var(--text-secondary)]">{pendingLoanBuyout.reasonText}</div>
              {onRespondLoanBuyout && (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={`${btnCls} font-semibold`} onClick={() => onRespondLoanBuyout(true)}>
                    [1] 接受买断正式加盟
                  </button>
                  <button type="button" className={btnCls} onClick={() => onRespondLoanBuyout(false)}>
                    [2] 拒绝买断返回母队
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Inline Story Event Decision Row */}
        {pendingEvent && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              待办事项 · {pendingEvent.title}
              {pendingEvent.speakerName ? `（${pendingEvent.speakerName}）` : ''}
            </div>
            <div className="p-2.5 text-[11.5px] space-y-2">
              <div className="text-[var(--text-secondary)] leading-snug">{pendingEvent.body}</div>
              {onChooseStoryOption && (
                <div className="flex flex-wrap gap-1.5">
                  {pendingEvent.choices.map((c, idx) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`${btnCls} text-left`}
                      onClick={() => onChooseStoryOption(c.id)}
                    >
                      [{idx + 1}] {c.label}
                      {c.oddsLabel ? ` [${c.oddsLabel}]` : ''}
                      <span className="ml-1 font-normal text-[var(--text-muted)]">({c.effectHint})</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Pending Action Notice Row (remaining non-inline actions) */}
        {pendingActions.length > 0 && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              提示事项 ({pendingActions.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <tbody>
                  {pendingActions.map((act) => (
                    <tr key={act.id} className="hover:bg-[var(--bg-hover)]">
                      <td className={`${tdCls} font-semibold w-48`}>{act.label}</td>
                      <td className={`${tdCls} text-[var(--text-secondary)]`}>
                        {act.detail ?? '需要人工确认'}
                      </td>
                      <td className={`${tdCls} text-right w-28`}>
                        <button type="button" className={btnCls} onClick={act.onTrigger}>
                          跳转
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Primary KPI Summary Sheet */}
        <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-x-auto">
          <table className="w-full border-collapse min-w-[680px]">
            <thead>
              <tr>
                <th className={thCls}>对象</th>
                <th className={thCls}>归属单位</th>
                <th className={thCls}>岗位</th>
                <th className={thCls}>年龄</th>
                <th className={thCls}>评级</th>
                <th className={thCls}>评估等级 ({scoutAccuracy})</th>
                <th className={thCls}>士气</th>
                <th className={thCls}>声望</th>
                <th className={thCls}>估值</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className={`${tdCls} font-semibold`}>
                  {playerName}{' '}
                  <span className="text-[11px] font-normal text-[var(--text-muted)]">
                    ({nationalityLabel})
                  </span>
                </td>
                <td className={tdCls}>
                  {clubName} / {leagueName}
                </td>
                <td className={tdCls}>
                  {position} ({posName})
                </td>
                <td className={tdCls}>{age}</td>
                <td className={`${tdCls} font-bold`}>{Math.round(ovr)}</td>
                <td className={tdCls}>{potentialLabel}</td>
                <td className={tdCls}>{Math.round(morale)}</td>
                <td className={tdCls}>{Math.round(reputation)}</td>
                <td className={tdCls}>{formatMoney(marketValue)}</td>
              </tr>
            </tbody>
          </table>
        </section>

        {/* Optional Embedded Interactive Slot (for events/live match/negotiations in stealth mode) */}
        {children && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3">
            {children}
          </section>
        )}

        {/* Compact Plain-Text Locker Room Interaction Row */}
        {onLockerRoomAction && (
          <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-[var(--text-secondary)]">更衣室互动：</span>
              {isFreeAgent ? (
                <span className="text-[var(--text-muted)]">（自由身暂无所属俱乐部更衣室，已停用）</span>
              ) : (
                <span className="text-[10.5px] text-[var(--text-muted)]">每周择一</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className={btnCls}
                disabled={isFreeAgent}
                onClick={() => onLockerRoomAction('talk_manager')}
              >
                [沟通主帅]
              </button>
              <button
                type="button"
                className={btnCls}
                disabled={isFreeAgent || currentClubMentorCount === 0}
                title={currentClubMentorCount === 0 ? '当前注册俱乐部暂无导师' : '仅限本队导师 · 3周冷却'}
                onClick={() => onLockerRoomAction('mentor_session')}
              >
                [导师加练]
              </button>
              <button
                type="button"
                className={btnCls}
                disabled={isFreeAgent}
                onClick={() => onLockerRoomAction('team_speech')}
              >
                [更衣室动员]
              </button>
            </div>
          </section>
        )}

        {/* Season Output & Upcoming Schedule */}
        {showSchedule && (
          <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between text-[var(--text-secondary)]">
              <span>本周期统计与后续日程</span>
              <span className="tabular-nums font-normal text-[var(--text-muted)]">
                出场 {seasonStatsSummary.appearances} (首发 {seasonStatsSummary.starts}) | 进球{' '}
                {seasonStatsSummary.goals} | 助攻 {seasonStatsSummary.assists} | 均分{' '}
                {seasonStatsSummary.avgRating.toFixed(2)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[600px]">
                <thead>
                  <tr>
                    <th className={thCls}>周次</th>
                    <th className={thCls}>项目</th>
                    <th className={thCls}>轮次</th>
                    <th className={thCls}>对手</th>
                    <th className={thCls}>场地</th>
                    <th className={thCls}>优先级</th>
                    <th className={thCls}>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {upcomingFixtures.length === 0 ? (
                    <tr>
                      <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={7}>
                        当前无待执行日程
                      </td>
                    </tr>
                  ) : (
                    upcomingFixtures.slice(0, activeTab === 'schedule' ? 20 : 6).map((fx, i) => (
                      <tr
                        key={fx.id}
                        className={i % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}
                      >
                        <td className={tdCls}>W{String(fx.week).padStart(2, '0')}</td>
                        <td className={tdCls}>{fx.competitionName}</td>
                        <td className={tdCls}>{fx.roundName}</td>
                        <td className={`${tdCls} font-medium`}>
                          {fx.opponentName}
                          {fx.isDerby ? ' [德比]' : ''}
                        </td>
                        <td className={tdCls}>{fx.isHome ? '主场' : '客场'}</td>
                        <td className={tdCls}>{fx.isKeyMatch ? '重点' : '常规'}</td>
                        <td className={tdCls}>
                          {fx.played && fx.result
                            ? `${fx.result.homeGoals}:${fx.result.awayGoals} (${fx.result.playerStats.rating.toFixed(1)})`
                            : '待执行'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Training & Medical Load Sheet */}
        {showTraining && (
          <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              训练排期与身体负荷指标
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[640px]">
                <thead>
                  <tr>
                    <th className={thCls}>体能 (Condition)</th>
                    <th className={thCls}>状态 (Sharpness)</th>
                    <th className={thCls}>7日急性</th>
                    <th className={thCls}>28日慢性</th>
                    <th className={thCls}>ACWR 比值</th>
                    <th className={thCls}>医疗状态</th>
                    <th className={thCls}>训练方向</th>
                    <th className={thCls}>强度档位</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className={tdCls}>{Math.round(medical.condition)}</td>
                    <td className={tdCls}>{Math.round(medical.sharpness)}</td>
                    <td className={tdCls}>{Math.round(medical.acuteLoad7d)}</td>
                    <td className={tdCls}>{Math.round(medical.chronicLoad28d)}</td>
                    <td className={`${tdCls} font-bold`}>
                      {medical.acwr.toFixed(2)}
                      <span className="ml-1 font-normal text-[10.5px] text-[var(--text-muted)]">
                        {medical.acwr > 1.5
                          ? '[高危]'
                          : medical.acwr > 1.3
                            ? '[警戒]'
                            : medical.acwr < 0.8
                              ? '[偏低]'
                              : '[正常]'}
                      </span>
                    </td>
                    <td className={tdCls}>
                      {medical.activeInjury
                        ? `伤停:${medical.activeInjury.name}(余${medical.activeInjury.weeksRemaining}周)`
                        : medical.rehabObservationWeeks > 0
                          ? `观察期(余${medical.rehabObservationWeeks}周)`
                          : '健康'}
                    </td>
                    <td className={tdCls}>
                      {onChangeTrainingFocus ? (
                        <select
                          aria-label="训练方向"
                          className="w-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]"
                          value={trainingFocus}
                          onChange={(e) => onChangeTrainingFocus(e.target.value as TrainingFocus)}
                        >
                          {FOCUS_OPTIONS.map((f) => (
                            <option key={f} value={f}>
                              {TRAINING_FOCUS_LABELS[f]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        TRAINING_FOCUS_LABELS[trainingFocus]
                      )}
                    </td>
                    <td className={tdCls}>
                      {onChangeTrainingIntensity ? (
                        <select
                          aria-label="训练强度"
                          className="w-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]"
                          value={trainingIntensity}
                          onChange={(e) =>
                            onChangeTrainingIntensity(e.target.value as TrainingIntensity)
                          }
                        >
                          {INTENSITY_OPTIONS.map((i) => (
                            <option key={i} value={i}>
                              {TRAINING_INTENSITY_META[i].label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        TRAINING_INTENSITY_META[trainingIntensity].label
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Contract & Personal Finance Sheet */}
        {showContract && (
          <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between text-[var(--text-secondary)]">
              <span>协议条款与个人账目{isFreeAgent ? ' [当前自由身]' : ''}</span>
              <span className="tabular-nums font-normal text-[var(--text-muted)]">
                待处理报价：{pendingOffersCount} 份
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[640px]">
                <thead>
                  <tr>
                    <th className={thCls}>承诺定位</th>
                    <th className={thCls}>合同期至</th>
                    <th className={thCls}>税前周薪</th>
                    <th className={thCls}>税后周薪</th>
                    <th className={thCls}>综合税率</th>
                    <th className={thCls}>解约金</th>
                    <th className={thCls}>周度支出</th>
                    <th className={thCls}>账户余额</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className={tdCls}>{isFreeAgent ? '自由球员' : SQUAD_STATUS_META[contract.squadStatus].label}</td>
                    <td className={tdCls}>{isFreeAgent ? '无合同' : `${contract.endSeason + 1}/06`}</td>
                    <td className={tdCls}>{formatMoney(isFreeAgent ? 0 : contract.weeklyWageGross)}</td>
                    <td className={tdCls}>{formatMoney(isFreeAgent ? 0 : contract.weeklyWageNet)}</td>
                    <td className={tdCls}>{Math.round(contract.taxRate * 100)}%</td>
                    <td className={tdCls}>
                      {contract.releaseClauseType === 'none'
                        ? '无'
                        : formatMoney(contract.releaseClauseAmount)}
                    </td>
                    <td className={tdCls}>{formatMoney(weeklyExpense)}</td>
                    <td className={`${tdCls} font-bold`}>{formatMoney(financeBalance)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Inline Pending Offers Table */}
            {pendingOffers.length > 0 && (
              <div className="border-t border-[var(--border-subtle)] overflow-x-auto">
                <div className="px-2.5 py-1 text-[10.5px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  收到的报价清单（内联处理）
                </div>
                <table className="w-full border-collapse min-w-[640px]">
                  <thead>
                    <tr>
                      <th className={thCls}>对方单位</th>
                      <th className={thCls}>方式</th>
                      <th className={thCls}>税后周薪</th>
                      <th className={thCls}>年限</th>
                      <th className={thCls}>承诺定位</th>
                      <th className={thCls}>契合度</th>
                      <th className={thCls}>费用</th>
                      <th className={thCls}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingOffers.map((o) => {
                      const routeText =
                        o.acquisitionRoute === 'release_clause'
                          ? '砸解约金'
                          : o.acquisitionRoute === 'relegation_clause'
                            ? '降级违约金'
                            : o.acquisitionRoute === 'ucl_clause'
                              ? '欧冠违约金'
                              : o.acquisitionRoute === 'free_agent'
                                ? '自由试训'
                                : o.type === 'bosman'
                                  ? '博斯曼'
                                  : o.type === 'loan'
                                    ? '租借'
                                    : '转会';
                      const netW = computeNetWage(o.initialTerms.weeklyWageGross, o.initialTerms.taxRate);
                      return (
                        <tr key={o.id} className="hover:bg-[var(--bg-hover)]">
                          <td className={`${tdCls} font-semibold`}>{o.clubName}</td>
                          <td className={tdCls}>{routeText}</td>
                          <td className={tdCls}>{formatWage(netW)}</td>
                          <td className={tdCls}>{o.initialTerms.years}年</td>
                          <td className={tdCls}>{SQUAD_STATUS_META[o.initialTerms.squadStatus].label}</td>
                          <td className={tdCls}>{o.tacticalFitScore}</td>
                          <td className={tdCls}>{o.type === 'bosman' || o.acquisitionRoute === 'free_agent' ? '€0' : formatMoney(o.transferFee)}</td>
                          <td className={`${tdCls} whitespace-nowrap space-x-1`}>
                            {onStartOfferNegotiation && (
                              <button
                                type="button"
                                className={btnCls}
                                disabled={Boolean(activeNegotiation)}
                                onClick={() => onStartOfferNegotiation(o.id)}
                              >
                                议价
                              </button>
                            )}
                            {onDeclineOffer && (
                              <button
                                type="button"
                                className={btnCls}
                                disabled={activeNegotiation?.offerId === o.id}
                                title={
                                  activeNegotiation?.offerId === o.id
                                    ? '该报价关联当前进行中谈判，请先在下方离席'
                                    : undefined
                                }
                                onClick={() => onDeclineOffer(o.id)}
                              >
                                {activeNegotiation?.offerId === o.id ? '谈判中' : '拒绝'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Inline Active Negotiation Desk */}
            {activeNegotiation && (
              <div className="border-t border-[var(--border-strong)] p-2.5 bg-[var(--bg-elevated)] space-y-2 text-[11.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    议价中：{activeNegotiation.clubName}（R{activeNegotiation.round} · {patienceToQualitativeLabel(activeNegotiation.patience).label}）
                  </span>
                  <span className="tabular-nums text-[var(--text-muted)]">
                    对方当前报价：{formatWage(activeNegotiation.clubOffer.weeklyWageGross)} 税前 / {activeNegotiation.clubOffer.years}年 / {SQUAD_STATUS_META[activeNegotiation.clubOffer.squadStatus].label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">反提周薪:</span>
                    <input
                      type="number"
                      min={300}
                      step={500}
                      value={counterWage}
                      onChange={(e) => setCounterWage(Math.max(300, Number(e.target.value)))}
                      className="w-24 border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] tabular-nums"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">年限:</span>
                    <select
                      value={counterYears}
                      onChange={(e) => setCounterYears(Number(e.target.value))}
                      className="border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px]"
                    >
                      {[1, 2, 3, 4, 5].map((y) => (
                        <option key={y} value={y}>{y}年</option>
                      ))}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">定位:</span>
                    <select
                      value={counterStatus}
                      onChange={(e) => setCounterStatus(e.target.value as SquadStatus)}
                      className="border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px]"
                    >
                      {(['key_player', 'first_team', 'rotation', 'impact_sub', 'youth'] as SquadStatus[]).map((st) => (
                        <option key={st} value={st}>{SQUAD_STATUS_META[st].label}</option>
                      ))}
                    </select>
                  </label>
                  {onSubmitCounterOffer && (
                    <button
                      type="button"
                      className={btnCls}
                      onClick={() =>
                        onSubmitCounterOffer({
                          ...activeNegotiation.playerDemand,
                          weeklyWageGross: counterWage,
                          weeklyWageNet: computeNetWage(counterWage, activeNegotiation.clubOffer.taxRate),
                          years: counterYears,
                          endSeason: calculateContractEndSeason(activeNegotiation.playerDemand.startSeason, counterYears),
                          squadStatus: counterStatus,
                        })
                      }
                    >
                      提交反提案
                    </button>
                  )}
                  {onAcceptDeal && (
                    <button type="button" className={`${btnCls} font-semibold`} onClick={onAcceptDeal}>
                      接受报价
                    </button>
                  )}
                  {onWalkAwayDeal && (
                    <button type="button" className={btnCls} onClick={onWalkAwayDeal}>
                      离席
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* News & Event Feed Table */}
        {showNews && (
          <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              近期动态记录
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[560px]">
                <thead>
                  <tr>
                    <th className={`${thCls} w-20`}>时间</th>
                    <th className={`${thCls} w-28`}>来源</th>
                    <th className={thCls}>摘要标题</th>
                    <th className={`${thCls} w-16`}>级别</th>
                  </tr>
                </thead>
                <tbody>
                  {recentNews.length === 0 ? (
                    <tr>
                      <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={4}>
                        暂无新记录
                      </td>
                    </tr>
                  ) : (
                    recentNews.slice(0, activeTab === 'news' ? 25 : 8).map((item, idx) => (
                      <tr
                        key={item.id}
                        className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}
                      >
                        <td className={tdCls}>
                          {item.season}/W{String(item.week).padStart(2, '0')}
                        </td>
                        <td className={`${tdCls} text-[var(--text-secondary)]`}>
                          {item.outletName}
                        </td>
                        <td className={tdCls} title={item.body}>
                          {item.headline}
                        </td>
                        <td className={tdCls}>{item.isImportant ? '重要' : '常规'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};

export default StealthTableView;
