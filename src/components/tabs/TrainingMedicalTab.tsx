import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Compass,
  Crosshair,
  Dumbbell,
  Flame,
  Footprints,
  HeartPulse,
  Megaphone,
  Shield,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Syringe,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { useGameStore } from '../../store/useGameStore';
import type {
  BodyPart,
  InjurySeverity,
  TrainingFocus,
  TrainingIntensity,
} from '../../engine/types';
import {
  BODY_PART_META,
  SQUAD_STATUS_META,
  TRAINING_INTENSITY_META,
  formatMoney,
  getAttrLabels,
  getRegisteredClubId,
} from '../../engine/constants';
import { getPendingSuspensionSummary } from '../../engine/discipline';
import {
  PRIVATE_STAFF_UPGRADE_COSTS,
  PRIVATE_STAFF_WEEKLY_FEES,
  type PrivateStaffType,
} from '../../engine/contractAndTransfer';
import { AcwrGauge } from '../common/AcwrGauge';
import { BodyInjuryMap } from '../common/BodyInjuryMap';

// ============================================================================
// Metadata & Config
// ============================================================================

const TRAINING_FOCUS_ORDER: TrainingFocus[] = [
  'pace',
  'shooting',
  'passing',
  'dribbling',
  'defending',
  'physical',
  'tactical',
  'recovery',
];

const FOCUS_META: Record<
  TrainingFocus,
  {
    desc: string;
    gkDesc?: string;
    accent: string;
    icon: React.FC<{ className?: string; style?: React.CSSProperties }>;
  }
> = {
  pace: {
    desc: '冲刺启动与折返爆发，拉开纵深空间',
    gkDesc: '侧扑腾空与爆发移动，拓展门线覆盖面',
    accent: 'var(--accent-sky)',
    icon: Zap,
  },
  shooting: {
    desc: '禁区终结、射门脚法与关键机会把握',
    gkDesc: '接球手型稳定性与脱手二点保护训练',
    accent: 'var(--accent-crimson)',
    icon: Crosshair,
  },
  passing: {
    desc: '长短传穿透、视野扫描与节奏转移',
    gkDesc: '后场精准出球与手抛反击发起',
    accent: 'var(--accent-emerald)',
    icon: Compass,
  },
  dribbling: {
    desc: '步频变向、贴身护球与一对一突破',
    gkDesc: '近距离折射反应与下地速度打磨',
    accent: 'var(--accent-gold)',
    icon: Footprints,
  },
  defending: {
    desc: '站位预判、协防补位与干净抢断',
    gkDesc: '门前站位角度修正与单刀出击判断',
    accent: 'var(--accent-sky)',
    icon: Shield,
  },
  physical: {
    desc: '核心对抗、空中争顶与耐力基础',
    gkDesc: '禁区高空球摘取与身体抗干扰能力',
    accent: 'var(--accent-amber)',
    icon: Dumbbell,
  },
  tactical: {
    desc: '加深主帅体系理解，小幅稳固全场表现',
    accent: 'var(--accent-gold)',
    icon: Brain,
  },
  recovery: {
    desc: '冷疗拉伸与筋膜放松，大幅降低本周负荷',
    accent: 'var(--accent-emerald)',
    icon: HeartPulse,
  },
};

const INTENSITY_ORDER: TrainingIntensity[] = ['light', 'standard', 'high', 'extreme'];

const INTENSITY_STYLE: Record<
  TrainingIntensity,
  { accent: string; hint: string }
> = {
  light: {
    accent: 'var(--accent-sky)',
    hint: '适合密集双赛周或复出观察期',
  },
  standard: {
    accent: 'var(--accent-emerald)',
    hint: '稳步成长与负荷控制的黄金基准',
  },
  high: {
    accent: 'var(--accent-amber)',
    hint: '年轻期提速成长，需关注 ACWR 变化',
  },
  extreme: {
    accent: 'var(--accent-crimson)',
    hint: '极致压榨潜力，拉伤风险显著上升',
  },
};

const SEVERITY_META: Record<InjurySeverity, { label: string; accent: string }> = {
  minor: { label: '轻伤', accent: 'var(--accent-gold)' },
  moderate: { label: '中度伤病', accent: 'var(--accent-amber)' },
  serious: { label: '重伤', accent: 'var(--accent-crimson)' },
  catastrophic: { label: '毁灭性重伤', accent: 'var(--accent-crimson)' },
};

const STAFF_CARDS: {
  type: PrivateStaffType;
  levelKey: 'physioLevel' | 'fitnessCoachLevel' | 'prTeamLevel';
  title: string;
  tagline: string;
  icon: React.FC<{ className?: string; style?: React.CSSProperties }>;
  accent: string;
  tiers: [string, string, string];
}[] = [
  {
    type: 'physio',
    levelKey: 'physioLevel',
    title: '私人理疗师',
    tagline: '降低伤病发生率 · 加速伤后恢复与体能回血',
    icon: Stethoscope,
    accent: 'var(--accent-emerald)',
    tiers: [
      'Lv.1 伤病率小幅下降 · 周体能额外恢复 +1.5',
      'Lv.2 伤病率明显下降 · 伤停加速康复概率提升',
      'Lv.3 顶级运动医学团队 · 大幅降低复发风险',
    ],
  },
  {
    type: 'fitnessCoach',
    levelKey: 'fitnessCoachLevel',
    title: '私人体能教练',
    tagline: '提高体能恢复效率 · 延缓巅峰后身体机能衰老',
    icon: Dumbbell,
    accent: 'var(--accent-sky)',
    tiers: [
      'Lv.1 周期体能额外恢复 +2.5 · 轻量延缓下滑',
      'Lv.2 周期体能额外恢复 +5.0 · 显著抗衰维持',
      'Lv.3 巅峰续航大师 · 体能回血 +7.5 且巅峰更久',
    ],
  },
  {
    type: 'prTeam',
    levelKey: 'prTeamLevel',
    title: '私人公关团队',
    tagline: '缓冲负面舆论冲击 · 放大社媒增长与商业赞助',
    icon: Megaphone,
    accent: 'var(--accent-gold)',
    tiers: [
      'Lv.1 初步建立商业形象，小幅提升赞助收益',
      'Lv.2 专业公关护盘，负面新闻冲击明显减弱',
      'Lv.3 国际顶级经纪矩阵，商业价值最大化',
    ],
  },
];

// ============================================================================
// Component
// ============================================================================

export const TrainingMedicalTab: React.FC = () => {
  const game = useGameStore((s) => s.game);
  const updateTrainingPlan = useGameStore((s) => s.updateTrainingPlan);
  const upgradeStaff = useGameStore((s) => s.upgradeStaff);

  const [selectedPart, setSelectedPart] = useState<BodyPart | null>(null);

  const problemParts = useMemo(() => {
    if (!game) return [];
    const entries = Object.entries(game.player.medical.bodyPartHistory) as [
      BodyPart,
      (typeof game.player.medical.bodyPartHistory)[BodyPart],
    ][];
    return entries
      .filter(([part, hist]) => {
        const isCurrent = game.player.medical.activeInjury?.bodyPart === part;
        const hasPenalty = Object.values(hist.permanentPenalty).some(
          (v) => typeof v === 'number' && v !== 0,
        );
        return isCurrent || hist.count > 0 || hist.chronicRisk > 0 || hasPenalty;
      })
      .sort((a, b) => {
        const aCur = game.player.medical.activeInjury?.bodyPart === a[0] ? 1 : 0;
        const bCur = game.player.medical.activeInjury?.bodyPart === b[0] ? 1 : 0;
        if (aCur !== bCur) return bCur - aCur;
        return b[1].totalWeeksMissed - a[1].totalWeeksMissed || b[1].count - a[1].count;
      });
  }, [game]);

  if (!game) {
    return (
      <div
        className="rounded-2xl border p-8 text-center text-sm"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        尚未载入职业生涯存档。
      </div>
    );
  }

  const { player } = game;
  const med = player.medical;
  const attrLabels = getAttrLabels(player.position);
  const isGK = player.position === 'GK';
  const focusLabelMap: Record<TrainingFocus, string> = {
    pace: attrLabels.pace,
    shooting: attrLabels.shooting,
    passing: attrLabels.passing,
    dribbling: attrLabels.dribbling,
    defending: attrLabels.defending,
    physical: attrLabels.physical,
    tactical: '战术磨合',
    recovery: '专项恢复',
  };

  const activeInjury = med.activeInjury;
  const isHighAcwr = med.acwr > 1.5;
  const isCautionAcwr = med.acwr >= 1.3 && med.acwr <= 1.5;
  const isRiskyCombo =
    (isHighAcwr || !!activeInjury || med.rehabObservationWeeks > 0) &&
    (player.trainingIntensity === 'high' || player.trainingIntensity === 'extreme');

  const playedFixturesCount = Math.max(
    1,
    game.fixtures.filter((f) => f.played).length,
  );
  const actualStartRatio = player.currentSeasonStats.starts / playedFixturesCount;
  const actualAppRatio = player.currentSeasonStats.appearances / playedFixturesCount;
  const isFreeAgent = getRegisteredClubId(player) === null || Boolean(player.isFreeAgent);
  const pendingSuspensions = getPendingSuspensionSummary(player);
  const promisedMeta = SQUAD_STATUS_META[player.contract.squadStatus];
  const appearanceHealth =
    actualAppRatio >= 0.7
      ? { label: '成长主权充沛', accent: 'var(--accent-emerald)' }
      : actualAppRatio >= 0.4
        ? { label: '成长节奏稳定', accent: 'var(--accent-sky)' }
        : { label: '出场偏少·成长受限', accent: 'var(--accent-amber)' };

  const activeIntensityMeta = TRAINING_INTENSITY_META[player.trainingIntensity];

  // Forecast load trend for the next 1-2 weeks
  const upcomingWeekMatches = game.fixtures.filter(
    (f) => !f.played && f.week >= game.week && f.week <= game.week + 1,
  ).length;
  const nextWeekOnlyMatches = game.fixtures.filter(
    (f) => !f.played && f.week === game.week,
  ).length;
  const focusLoadOffset = player.trainingFocus === 'recovery' ? -10 : 0;
  const estMatchLoad = activeInjury ? 0 : nextWeekOnlyMatches * 22;
  const estWeeklyLoad = Math.max(8, activeIntensityMeta.loadAdd + focusLoadOffset + estMatchLoad);
  const projectedAcute = Math.round(med.acuteLoad7d * 0.55 + estWeeklyLoad * 0.45);
  const baseChronic = Math.max(20, med.chronicLoad28d);
  const projectedAcwr = Number((projectedAcute / baseChronic).toFixed(2));
  const forecastTone =
    projectedAcwr > 1.5
      ? { label: '过载高危趋势', accent: 'var(--accent-crimson)', advice: '建议立刻降为轻度恢复' }
      : projectedAcwr > 1.3
        ? { label: '偏高警戒趋势', accent: 'var(--accent-amber)', advice: '赛程较密，可适当留力' }
        : projectedAcwr < 0.8
          ? { label: '负荷偏低', accent: 'var(--accent-sky)', advice: '健康时可适度加量维持节奏' }
          : { label: '甜区稳健', accent: 'var(--accent-emerald)', advice: '负荷与成长处于理想区间' };

  const permanentLossEntries = (
    Object.entries(med.permanentLoss ?? {}) as [keyof typeof attrLabels, number | undefined][]
  ).filter(([, val]) => typeof val === 'number' && val > 0);

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* ====================================================================
          1. SCIENTIFIC LOAD & INJURY DASHBOARD (ACWR + Current Status Card)
      ==================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-4 items-stretch">
        <AcwrGauge medical={med} />

        <div className="flex flex-col gap-4">
          {/* Current Injury / Recovery Hero Card */}
          <section
            className="rounded-2xl border p-4 flex flex-col gap-3 flex-1 justify-between"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: activeInjury
                ? 'color-mix(in srgb, var(--accent-crimson) 48%, transparent)'
                : med.rehabObservationWeeks > 0
                  ? 'color-mix(in srgb, var(--accent-amber) 42%, transparent)'
                  : 'color-mix(in srgb, var(--accent-emerald) 30%, var(--border-subtle))',
            }}
          >
            {activeInjury ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 15%, transparent)',
                        color: 'var(--accent-crimson)',
                      }}
                    >
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-crimson)' }}>
                        当前伤病状态 · 伤停康复中
                      </div>
                      <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                        {activeInjury.name}
                      </h3>
                    </div>
                  </div>
                  <span
                    className="px-2 py-0.5 rounded-full text-[10.5px] font-bold border shrink-0"
                    style={{
                      color: SEVERITY_META[activeInjury.severity].accent,
                      backgroundColor: `color-mix(in srgb, ${SEVERITY_META[activeInjury.severity].accent} 14%, transparent)`,
                      borderColor: `color-mix(in srgb, ${SEVERITY_META[activeInjury.severity].accent} 38%, transparent)`,
                    }}
                  >
                    {SEVERITY_META[activeInjury.severity].label}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    className="rounded-xl border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      受伤部位
                    </div>
                    <div className="text-xs font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                      {BODY_PART_META[activeInjury.bodyPart].label}
                    </div>
                  </div>
                  <div
                    className="rounded-xl border px-3 py-2"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      预计剩余
                    </div>
                    <div className="text-sm font-black tabular-nums mt-0.5" style={{ color: 'var(--accent-crimson)' }}>
                      {activeInjury.weeksRemaining} 周
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1 tabular-nums">
                    <span style={{ color: 'var(--text-secondary)' }}>康复进度</span>
                    <span style={{ color: 'var(--text-primary)' }}>
                      {Math.max(0, activeInjury.totalWeeks - activeInjury.weeksRemaining)} / {activeInjury.totalWeeks} 周
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            6,
                            ((activeInjury.totalWeeks - activeInjury.weeksRemaining) /
                              Math.max(1, activeInjury.totalWeeks)) *
                              100,
                          ),
                        )}%`,
                        backgroundColor: 'var(--accent-crimson)',
                      }}
                    />
                  </div>
                </div>

                <div
                  className="rounded-xl border px-3 py-2 text-xs flex items-center gap-2"
                  style={{
                    backgroundColor: activeInjury.canPlayWithInjection
                      ? 'color-mix(in srgb, var(--accent-amber) 11%, transparent)'
                      : 'color-mix(in srgb, var(--accent-crimson) 11%, transparent)',
                    borderColor: activeInjury.canPlayWithInjection
                      ? 'color-mix(in srgb, var(--accent-amber) 35%, transparent)'
                      : 'color-mix(in srgb, var(--accent-crimson) 35%, transparent)',
                    color: activeInjury.canPlayWithInjection
                      ? 'var(--accent-amber)'
                      : 'var(--accent-crimson)',
                  }}
                >
                  <Syringe className="w-4 h-4 shrink-0" />
                  <span>
                    {activeInjury.canPlayWithInjection
                      ? '关键战允许打封闭针强行出战，但将带来极高复发与折损风险。'
                      : '队医严禁打封闭出战，必须耐心完成康复周期。'}
                  </span>
                </div>
              </>
            ) : med.rehabObservationWeeks > 0 ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--accent-amber) 16%, transparent)',
                        color: 'var(--accent-amber)',
                      }}
                    >
                      <Activity className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-amber)' }}>
                        复出观察期 · 脆弱窗口
                      </div>
                      <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                        伤愈归队第 {med.rehabObservationWeeks} 周倒计时
                      </h3>
                    </div>
                  </div>
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums border"
                    style={{
                      color: 'var(--accent-amber)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-amber) 14%, transparent)',
                      borderColor: 'color-mix(in srgb, var(--accent-amber) 38%, transparent)',
                    }}
                  >
                    剩 {med.rehabObservationWeeks} 周
                  </span>
                </div>

                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  身体刚解除伤停限制，肌腱与韧带仍处于二次拉伤敏感期。建议本周采用
                  <strong style={{ color: 'var(--text-primary)' }}>「轻度恢复」</strong>或
                  <strong style={{ color: 'var(--text-primary)' }}>「标准合练」</strong>，并谨慎面对高强度对抗。
                </p>

                <div
                  className="rounded-xl border px-3 py-2 text-[11.5px] flex items-center gap-2"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                  度过观察期后，旧伤部位急性复发风险将回归正常水平。
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 15%, transparent)',
                        color: 'var(--accent-emerald)',
                      }}
                    >
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-emerald)' }}>
                        健康状态 · 可正常出战
                      </div>
                      <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                        无活跃伤病
                      </h3>
                    </div>
                  </div>
                  <span
                    className="px-2 py-0.5 rounded-full text-[10.5px] font-bold border"
                    style={{
                      color: isHighAcwr
                        ? 'var(--accent-crimson)'
                        : isCautionAcwr
                          ? 'var(--accent-amber)'
                          : 'var(--accent-emerald)',
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {isHighAcwr ? '负荷过载' : isCautionAcwr ? '注意轮换' : '随时待命'}
                  </span>
                </div>

                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  身体机能良好，可承接全队合练与正式比赛负荷。将 ACWR 控制在
                  <strong className="tabular-nums" style={{ color: 'var(--accent-emerald)' }}> 0.8–1.3 </strong>
                  甜区，即可兼顾属性成长与长期出勤率。
                </p>

                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: '当前体能', value: Math.round(med.condition), accent: med.condition >= 75 ? 'var(--accent-emerald)' : 'var(--accent-amber)' },
                    { label: '竞技状态', value: Math.round(med.sharpness), accent: 'var(--accent-sky)' },
                    { label: '打封闭史', value: `${med.injectionsTaken}次`, accent: med.injectionsTaken > 0 ? 'var(--accent-amber)' : 'var(--text-primary)' },
                  ].map((k) => (
                    <div
                      key={k.label}
                      className="rounded-xl border px-2.5 py-2 text-center"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {k.label}
                      </div>
                      <div className="text-sm font-black tabular-nums mt-0.5" style={{ color: k.accent }}>
                        {k.value}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* Growth Tip Card: Playing Time Governs Growth */}
          <section
            className="rounded-2xl border p-4 flex flex-col gap-2.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent-gold)' }} />
                <h3 className="text-xs font-bold tracking-wider uppercase" style={{ color: 'var(--text-secondary)' }}>
                  成长机制 · 出场时间决定成长主权
                </h3>
              </div>
              <span
                className="px-2 py-0.5 rounded-full text-[10.5px] font-bold"
                style={{
                  color: appearanceHealth.accent,
                  backgroundColor: `color-mix(in srgb, ${appearanceHealth.accent} 14%, transparent)`,
                }}
              >
                {appearanceHealth.label}
              </span>
            </div>

            <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              训练负责定向雕刻属性比例，而真正决定成长上限速度的是
              <strong style={{ color: 'var(--text-primary)' }}>正式比赛出场与高质量评分</strong>。
              长期枯坐板凳即使魔鬼加练，收益也会大幅缩水。
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              {[
                {
                  label: '本季出场',
                  value: `${player.currentSeasonStats.appearances}场`,
                },
                {
                  label: '首发次数',
                  value: `${player.currentSeasonStats.starts}次`,
                },
                {
                  label: '当前首发率',
                  value: `${Math.round(actualStartRatio * 100)}%`,
                  accent: appearanceHealth.accent,
                },
                {
                  label: '承诺地位',
                  value: isFreeAgent ? '无（自由身）' : promisedMeta.label,
                },
              ].map((cell) => (
                <div
                  key={cell.label}
                  className="rounded-lg border px-2 py-1.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    {cell.label}
                  </div>
                  <div
                    className="text-xs font-extrabold tabular-nums mt-0.5"
                    style={{ color: cell.accent ?? 'var(--text-primary)' }}
                  >
                    {cell.value}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Disciplinary Suspension Notice Banner */}
      {pendingSuspensions.length > 0 && (
        <section
          aria-label="纪律停赛警示"
          className="rounded-2xl border px-4 py-3 flex flex-wrap items-start justify-between gap-2.5 text-xs"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 10%, var(--bg-surface))',
            borderColor: 'color-mix(in srgb, var(--accent-crimson) 42%, transparent)',
            color: 'var(--accent-crimson)',
          }}
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-extrabold">当前处于纪律停赛状态</div>
              <div className="text-[11.5px] opacity-90 flex flex-wrap items-center gap-1.5">
                {pendingSuspensions.map((s) => (
                  <span
                    key={s.bucket}
                    className="px-2 py-0.5 rounded-full font-bold tabular-nums"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 16%, transparent)',
                    }}
                  >
                    {s.label} 停赛剩余 {s.games} 场
                  </span>
                ))}
              </div>
              {player.discipline?.lastDismissalNote && (
                <div className="text-[11px] opacity-80 break-words">
                  最近记录：{player.discipline.lastDismissalNote}
                </div>
              )}
            </div>
          </div>
          <span className="text-[10.5px] font-semibold opacity-85 shrink-0">
            停赛期间仍可正常训练维持状态
          </span>
        </section>
      )}

      {/* ====================================================================
          2. WEEKLY TRAINING PLAN MATRIX (8 Focus Modules + 4 Intensities)
      ==================================================================== */}
      <section
        className="rounded-2xl border p-4 flex flex-col gap-4"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold tracking-wider uppercase" style={{ color: 'var(--text-secondary)' }}>
              周度训练计划矩阵
            </h3>
            <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              当前方案：
              <strong style={{ color: 'var(--text-primary)' }}>
                {focusLabelMap[player.trainingFocus]}
              </strong>
              {' · '}
              <strong style={{ color: INTENSITY_STYLE[player.trainingIntensity].accent }}>
                {activeIntensityMeta.label}
              </strong>
              {isGK ? '（已自动切换为门将专属训练项）' : ''}
            </p>
          </div>
          <span
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold tabular-nums border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-gold)' }} />
            成长系数 ×{activeIntensityMeta.growthMult.toFixed(2)}
          </span>
        </div>

        {/* Scientific High-ACWR Warning Banner */}
        {(isHighAcwr || isCautionAcwr || isRiskyCombo) && (
          <div
            className="rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 text-xs"
            style={{
              backgroundColor: isHighAcwr || isRiskyCombo
                ? 'color-mix(in srgb, var(--accent-crimson) 10%, var(--bg-elevated))'
                : 'color-mix(in srgb, var(--accent-amber) 10%, var(--bg-elevated))',
              borderColor: isHighAcwr || isRiskyCombo
                ? 'color-mix(in srgb, var(--accent-crimson) 42%, transparent)'
                : 'color-mix(in srgb, var(--accent-amber) 42%, transparent)',
              color: isHighAcwr || isRiskyCombo
                ? 'var(--accent-crimson)'
                : 'var(--accent-amber)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong>运动科学负荷预警：</strong>
              {activeInjury
                ? '当前仍处于伤停期间，高强度训练无法加速复出，建议切至「专项恢复 + 轻度恢复」。'
                : isHighAcwr
                  ? `ACWR 已高达 ${med.acwr.toFixed(2)}（高危拉伤区 > 1.5），继续加练将导致肌腱撕裂风险急剧攀升，强烈建议切换为「轻度恢复」！`
                  : med.rehabObservationWeeks > 0
                    ? `当前处于伤愈复出观察期（剩 ${med.rehabObservationWeeks} 周），高强度训练极易诱发旧伤复发！`
                    : `ACWR 达到 ${med.acwr.toFixed(2)}（警戒区 1.3–1.5），建议密切关注体能并考虑适度降强度缓冲。`}
            </div>
          </div>
        )}

        {/* 8 Training Focus Cards */}
        <div>
          <div className="text-[11px] font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>
            1. 选择主攻模块（点击即时生效）
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {TRAINING_FOCUS_ORDER.map((focus) => {
              const meta = FOCUS_META[focus];
              const Icon = meta.icon;
              const selected = player.trainingFocus === focus;
              const desc = isGK && meta.gkDesc ? meta.gkDesc : meta.desc;

              return (
                <button
                  key={focus}
                  type="button"
                  onClick={() => updateTrainingPlan(focus, player.trainingIntensity)}
                  className="text-left rounded-xl border p-3 transition-all cursor-pointer flex flex-col gap-2 hover:-translate-y-0.5"
                  style={{
                    backgroundColor: selected
                      ? `color-mix(in srgb, ${meta.accent} 12%, var(--bg-elevated))`
                      : 'var(--bg-elevated)',
                    borderColor: selected ? meta.accent : 'var(--border-subtle)',
                    boxShadow: selected
                      ? `0 0 0 1px color-mix(in srgb, ${meta.accent} 32%, transparent)`
                      : 'none',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${meta.accent} 16%, transparent)`,
                        color: meta.accent,
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    {selected && (
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                        style={{
                          backgroundColor: meta.accent,
                          color: '#09110c',
                        }}
                      >
                        当前主攻
                      </span>
                    )}
                  </div>
                  <div>
                    <div
                      className="text-xs font-extrabold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {focusLabelMap[focus]}
                    </div>
                    <p
                      className="mt-1 text-[11px] leading-snug"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 4 Training Intensity Selectors */}
        <div className="pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="text-[11px] font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>
            2. 选择周训练强度
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {INTENSITY_ORDER.map((intensity) => {
              const meta = TRAINING_INTENSITY_META[intensity];
              const style = INTENSITY_STYLE[intensity];
              const selected = player.trainingIntensity === intensity;
              const isDangerTier =
                (intensity === 'high' || intensity === 'extreme') &&
                (isHighAcwr || isCautionAcwr);

              return (
                <button
                  key={intensity}
                  type="button"
                  onClick={() => updateTrainingPlan(player.trainingFocus, intensity)}
                  className="text-left rounded-xl border p-3 transition-all cursor-pointer flex flex-col gap-2"
                  style={{
                    backgroundColor: selected
                      ? `color-mix(in srgb, ${style.accent} 13%, var(--bg-elevated))`
                      : 'var(--bg-elevated)',
                    borderColor: selected ? style.accent : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold" style={{ color: selected ? style.accent : 'var(--text-primary)' }}>
                      {intensity === 'extreme' && <Flame className="w-3.5 h-3.5" />}
                      {meta.label}
                    </span>
                    {isDangerTier && (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-crimson)' }} />
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums">
                    <div className="rounded-md py-1" style={{ backgroundColor: 'var(--bg-surface)' }}>
                      <div className="text-[9px]" style={{ color: 'var(--text-muted)' }}>
                        负荷
                      </div>
                      <div className="text-[11px] font-bold" style={{ color: style.accent }}>
                        +{meta.loadAdd}
                      </div>
                    </div>
                    <div className="rounded-md py-1" style={{ backgroundColor: 'var(--bg-surface)' }}>
                      <div className="text-[9px]" style={{ color: 'var(--text-muted)' }}>
                        成长
                      </div>
                      <div className="text-[11px] font-bold" style={{ color: 'var(--text-primary)' }}>
                        ×{meta.growthMult.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-md py-1" style={{ backgroundColor: 'var(--bg-surface)' }}>
                      <div className="text-[9px]" style={{ color: 'var(--text-muted)' }}>
                        体能
                      </div>
                      <div
                        className="text-[11px] font-bold"
                        style={{
                          color:
                            meta.fatigueDelta > 0
                              ? 'var(--accent-emerald)'
                              : meta.fatigueDelta === 0
                                ? 'var(--text-secondary)'
                                : 'var(--accent-crimson)',
                        }}
                      >
                        {meta.fatigueDelta > 0 ? `+${meta.fatigueDelta}` : meta.fatigueDelta}
                      </div>
                    </div>
                  </div>

                  <div className="text-[10.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                    {style.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Next-Week Load Forecast */}
        <div
          className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: `color-mix(in srgb, ${forecastTone.accent} 32%, var(--border-subtle))`,
          }}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
              下周负荷预测
            </span>
            <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              本周待战 <strong>{nextWeekOnlyMatches}</strong> 场 · 未来两周共{' '}
              <strong>{upcomingWeekMatches}</strong> 场
            </span>
            <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              预计周负荷 <strong style={{ color: 'var(--text-primary)' }}>{estWeeklyLoad}</strong>
            </span>
            <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              预计 ACWR 走向{' '}
              <strong style={{ color: forecastTone.accent }}>
                {med.acwr.toFixed(2)} → ~{projectedAcwr.toFixed(2)}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className="px-2 py-0.5 rounded-full text-[10.5px] font-bold border"
              style={{
                color: forecastTone.accent,
                backgroundColor: `color-mix(in srgb, ${forecastTone.accent} 12%, transparent)`,
                borderColor: `color-mix(in srgb, ${forecastTone.accent} 36%, transparent)`,
              }}
            >
              {forecastTone.label}
            </span>
            <span className="hidden sm:inline text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {forecastTone.advice}
            </span>
          </div>
        </div>
      </section>

      {/* ====================================================================
          3. INTERACTIVE BODY INJURY HISTORY MAP & CAREER MEDICAL LOG
      ==================================================================== */}
      <section className="flex flex-col gap-3">
        {/* Career Medical Summary Strip */}
        <div
          className="rounded-2xl border p-4 grid grid-cols-2 lg:grid-cols-4 gap-2.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {[
            {
              label: '生涯总伤停次数',
              value: `${med.totalInjuries}`,
              unit: '次',
              accent: med.totalInjuries >= 5 ? 'var(--accent-crimson)' : 'var(--text-primary)',
            },
            {
              label: '累计缺阵周数',
              value: `${med.totalWeeksInjured}`,
              unit: '周',
              accent: med.totalWeeksInjured >= 16 ? 'var(--accent-amber)' : 'var(--text-primary)',
            },
            {
              label: '打封闭强行出战',
              value: `${med.injectionsTaken}`,
              unit: '次',
              accent: med.injectionsTaken > 0 ? 'var(--accent-crimson)' : 'var(--accent-emerald)',
            },
            {
              label: '需留心隐患部位',
              value: `${problemParts.length}`,
              unit: '/ 10',
              accent: problemParts.length >= 3 ? 'var(--accent-amber)' : 'var(--accent-emerald)',
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border px-3 py-2.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                {kpi.label}
              </div>
              <div className="mt-0.5 flex items-baseline gap-1 tabular-nums">
                <span className="text-xl font-black leading-none" style={{ color: kpi.accent }}>
                  {kpi.value}
                </span>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {kpi.unit}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Interactive Anatomical Map (includes diagnostic detail panel) */}
        <BodyInjuryMap
          medical={med}
          selectedPart={selectedPart}
          onSelectPart={setSelectedPart}
        />

        {permanentLossEntries.length > 0 && (
          <div
            className="rounded-2xl border px-4 py-3 flex flex-wrap items-start gap-2.5 text-xs"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 8%, var(--bg-surface))',
              borderColor: 'color-mix(in srgb, var(--accent-crimson) 38%, transparent)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-crimson)' }} />
            <div className="space-y-1 flex-1 min-w-0">
              <div className="font-bold" style={{ color: 'var(--accent-crimson)' }}>
                重大伤病永久机能折损记录
              </div>
              <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                历次重伤或带伤打封闭已对身体上限造成不可逆影响：
                <span className="ml-1.5 inline-flex flex-wrap gap-1.5 align-middle">
                  {permanentLossEntries.map(([attrKey, loss]) => (
                    <span
                      key={attrKey}
                      className="px-2 py-0.5 rounded-md font-bold tabular-nums border"
                      style={{
                        color: 'var(--accent-crimson)',
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'color-mix(in srgb, var(--accent-crimson) 32%, transparent)',
                      }}
                    >
                      {attrLabels[attrKey]} -{loss}
                    </span>
                  ))}
                </span>
              </p>
            </div>
          </div>
        )}

        {problemParts.length > 0 && (
          <div
            className="rounded-2xl border px-4 py-3 flex flex-wrap items-center gap-2"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              重点关注部位：
            </span>
            {problemParts.map(([part, hist]) => {
              const isCurrent = med.activeInjury?.bodyPart === part;
              return (
                <button
                  key={part}
                  type="button"
                  onClick={() => setSelectedPart(part)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer tabular-nums"
                  style={{
                    color: isCurrent ? 'var(--accent-crimson)' : 'var(--accent-amber)',
                    backgroundColor: isCurrent
                      ? 'color-mix(in srgb, var(--accent-crimson) 12%, transparent)'
                      : 'color-mix(in srgb, var(--accent-amber) 12%, transparent)',
                    borderColor: isCurrent
                      ? 'color-mix(in srgb, var(--accent-crimson) 38%, transparent)'
                      : 'color-mix(in srgb, var(--accent-amber) 38%, transparent)',
                  }}
                >
                  {BODY_PART_META[part].label} · {hist.count}次 / {hist.totalWeeksMissed}周
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ====================================================================
          4. PRIVATE MEDICAL & SUPPORT TEAM UPGRADES
      ==================================================================== */}
      <section
        className="rounded-2xl border p-4 flex flex-col gap-3.5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold tracking-wider uppercase" style={{ color: 'var(--text-secondary)' }}>
              私人医疗与保障团队
            </h3>
            <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              自费组建顶尖个人团队（Lv.0–Lv.3），投资身体寿命与商业声誉
            </p>
          </div>
          <div
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold tabular-nums"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Wallet className="w-3.5 h-3.5" style={{ color: 'var(--accent-gold)' }} />
            个人存款：{formatMoney(player.finance.balance)}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {STAFF_CARDS.map((card) => {
            const Icon = card.icon;
            const currentLevel = player.finance.privateStaff[card.levelKey];
            const isMax = currentLevel >= 3;
            const currentWeeklyFee = PRIVATE_STAFF_WEEKLY_FEES[card.type][currentLevel];
            const nextCost =
              currentLevel === 3
                ? 0
                : PRIVATE_STAFF_UPGRADE_COSTS[card.type][currentLevel];
            const nextWeeklyFee =
              currentLevel === 3
                ? currentWeeklyFee
                : PRIVATE_STAFF_WEEKLY_FEES[card.type][(currentLevel + 1) as 1 | 2 | 3];
            const canAfford = !isMax && player.finance.balance >= nextCost;

            return (
              <div
                key={card.type}
                className="rounded-xl border p-4 flex flex-col gap-3"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor:
                    currentLevel > 0
                      ? `color-mix(in srgb, ${card.accent} 38%, transparent)`
                      : 'var(--border-subtle)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${card.accent} 16%, transparent)`,
                        color: card.accent,
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div>
                      <h4 className="text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                        {card.title}
                      </h4>
                      <div className="flex items-center gap-1 mt-1">
                        {[1, 2, 3].map((pip) => (
                          <span
                            key={pip}
                            className="w-5 h-1.5 rounded-full"
                            style={{
                              backgroundColor:
                                pip <= currentLevel ? card.accent : 'var(--bg-surface)',
                              border: `1px solid ${pip <= currentLevel ? card.accent : 'var(--border-subtle)'}`,
                            }}
                          />
                        ))}
                        <span
                          className="ml-1 text-[10.5px] font-bold tabular-nums"
                          style={{ color: card.accent }}
                        >
                          Lv.{currentLevel}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <p className="text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  {card.tagline}
                </p>

                <ul className="space-y-1 text-[11px] flex-1">
                  {card.tiers.map((tierText, idx) => {
                    const unlocked = idx + 1 <= currentLevel;
                    return (
                      <li
                        key={idx}
                        className="flex items-start gap-1.5"
                        style={{
                          color: unlocked ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        <span
                          className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: unlocked ? card.accent : 'var(--border-strong)',
                          }}
                        />
                        <span>{tierText}</span>
                      </li>
                    );
                  })}
                </ul>

                <div
                  className="pt-2.5 border-t flex items-center justify-between text-[11px] tabular-nums"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>每周维护费</span>
                  <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                    {formatMoney(currentWeeklyFee)} / 周
                    {!isMax && (
                      <span style={{ color: 'var(--text-muted)' }}>
                        {' '}
                        → {formatMoney(nextWeeklyFee)}
                      </span>
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isMax || !canAfford}
                  onClick={() => upgradeStaff(card.type)}
                  className="w-full py-2.5 rounded-xl text-xs font-extrabold cursor-pointer transition-all disabled:opacity-45 disabled:cursor-not-allowed hover:opacity-92 tabular-nums"
                  style={{
                    backgroundColor: isMax
                      ? 'var(--bg-surface)'
                      : canAfford
                        ? card.accent
                        : 'var(--bg-surface)',
                    color: isMax
                      ? 'var(--text-muted)'
                      : canAfford
                        ? '#09110c'
                        : 'var(--text-muted)',
                    border:
                      isMax || !canAfford
                        ? '1px solid var(--border-subtle)'
                        : 'none',
                  }}
                >
                  {isMax
                    ? '已达顶级配置 (MAX)'
                    : canAfford
                      ? `升级至 Lv.${currentLevel + 1} · ${formatMoney(nextCost)}`
                      : `存款不足（需 ${formatMoney(nextCost)}）`}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export default TrainingMedicalTab;
