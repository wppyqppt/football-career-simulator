import React, { useState } from 'react';
import type {
  ContractTerms,
  MatchFixture,
  MedicalProfile,
  NewsArticle,
  Position,
  TrainingFocus,
  TrainingIntensity,
} from '../../engine/types';
import {
  POSITION_META,
  SQUAD_STATUS_META,
  TRAINING_FOCUS_LABELS,
  TRAINING_INTENSITY_META,
  formatMoney,
  formatSeasonLabel,
  weekToCalendarLabel,
} from '../../engine/constants';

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
  financeBalance: number;
  weeklyExpense: number;
  pendingOffersCount: number;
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
  financeBalance,
  weeklyExpense,
  pendingOffersCount,
  upcomingFixtures,
  recentNews,
  seasonStatsSummary,
  pendingActions = [],
  canAdvance = true,
  onAdvanceWeek,
  onSmartAdvance,
  onChangeTrainingFocus,
  onChangeTrainingIntensity,
  onExitStealth,
  onSave,
  children,
  className = '',
}) => {
  const [activeTab, setActiveTab] = useState<StealthTab>('all');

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
        {/* Pending Action Notice Row */}
        {pendingActions.length > 0 && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              待处理事项 ({pendingActions.length})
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
                          处理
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
              <span>协议条款与个人账目</span>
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
                    <td className={tdCls}>{SQUAD_STATUS_META[contract.squadStatus].label}</td>
                    <td className={tdCls}>{contract.endSeason + 1}/06</td>
                    <td className={tdCls}>{formatMoney(contract.weeklyWageGross)}</td>
                    <td className={tdCls}>{formatMoney(contract.weeklyWageNet)}</td>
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
