import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Crown,
  Flame,
  Handshake,
  History,
  MessageCircle,
  Shield,
  Sparkles,
  Swords,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  FactionId,
  LockerRoomTier,
  ManagerRelationTag,
  NpcRelationType,
  NpcRelationship,
} from '../../engine/types';
import { COUNTRIES_MAP } from '../../data/countries';
import {
  AGENT_CATALOG,
  CAREER_IMPRINT_CATALOG,
  TRAITS_MAP,
} from '../../data/rolesAndTraits';
import {
  LOCKER_TIER_META,
  POSITION_META,
  SQUAD_STATUS_META,
  TACTICAL_STYLE_LABELS,
  clamp,
  formatMoney,
  formatSeasonLabel,
} from '../../engine/constants';
import { useGameStore } from '../../store/useGameStore';

const TIER_ORDER: LockerRoomTier[] = [
  'youth_rookie',
  'fringe',
  'regular',
  'core_leader',
  'captain',
];

const TIER_REQUIREMENTS: Record<
  LockerRoomTier,
  { shortReq: string; hint: string }
> = {
  youth_rookie: {
    shortReq: '初始层级',
    hint: '梯队新星起点',
  },
  fringe: {
    shortReq: '威望 ≥34',
    hint: '综合威望达到 34',
  },
  regular: {
    shortReq: '支持 ≥40 · 威望 ≥52',
    hint: '更衣室支持度 ≥40 且综合威望 ≥52',
  },
  core_leader: {
    shortReq: '支持 ≥62 · 威望 ≥72',
    hint: '更衣室支持度 ≥62 且综合威望 ≥72',
  },
  captain: {
    shortReq: '支持 ≥78 · 领导力 ≥65 · 队龄 ≥2季',
    hint: '支持度 ≥78、领导力 ≥65、综合威望 ≥92 且队龄 ≥2 季（或 ≥25 岁且声望 ≥80）',
  },
};

const FACTION_IDS: FactionId[] = ['academy', 'foreign', 'veterans'];

const RELATION_TAG_COLORS: Record<ManagerRelationTag, string> = {
  恩师: 'var(--accent-gold)',
  信任: 'var(--accent-emerald)',
  中立: 'var(--accent-sky)',
  怀疑: 'var(--accent-amber)',
  交恶: 'var(--accent-crimson)',
};

const NPC_GROUPS: {
  type: NpcRelationType;
  label: string;
  accent: string;
  icon: React.ComponentType<{ className?: string }>;
  emptyText: string;
}[] = [
  {
    type: 'rival_internal',
    label: '同队位置竞争者',
    accent: 'var(--accent-amber)',
    icon: Swords,
    emptyText: '队内暂无直接威胁你顺位的同位置竞争者。',
  },
  {
    type: 'rival_league',
    label: '联赛宿敌',
    accent: 'var(--accent-crimson)',
    icon: Flame,
    emptyText: '随着德比与强强对话展开，将陆续树立跨赛季宿敌。',
  },
  {
    type: 'mentor',
    label: '更衣室导师',
    accent: 'var(--accent-gold)',
    icon: Award,
    emptyText: '当前暂无结对老将导师。',
  },
  {
    type: 'ally',
    label: '更衣室盟友',
    accent: 'var(--accent-emerald)',
    icon: Handshake,
    emptyText: '积极配合更衣室与比赛协作可收获挚友。',
  },
];

const StatBar: React.FC<{ label: string; value: number; color: string }> = ({
  label,
  value,
  color,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span className="font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
        {Math.round(value)}
      </span>
    </div>
    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-surface)' }}>
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${Math.max(0, Math.min(100, value))}%`, backgroundColor: color }}
      />
    </div>
  </div>
);

export const LockerRoomTab: React.FC = () => {
  const game = useGameStore((s) => s.game);
  const changeAgent = useGameStore((s) => s.changeAgent);

  const [npcFilter, setNpcFilter] = useState<'all' | NpcRelationType>('all');
  const [expandedNpcId, setExpandedNpcId] = useState<string | null>(null);
  const [showAgentDrawer, setShowAgentDrawer] = useState(false);

  const groupedNpcs = useMemo(() => {
    const map: Record<NpcRelationType, NpcRelationship[]> = {
      rival_internal: [],
      rival_league: [],
      mentor: [],
      ally: [],
    };
    if (!game) return map;
    for (const rel of game.relationships) {
      map[rel.type]?.push(rel);
    }
    return map;
  }, [game]);

  if (!game) return null;

  const { player, world } = game;
  const club = world.clubs[player.clubId];
  const lr = player.lockerRoom;
  const agent = player.agent;

  const currentManager =
    (club?.initialManagerId ? world.managers[club.initialManagerId] : undefined) ??
    Object.values(world.managers).find((m) => m.currentClubId === player.clubId) ??
    null;

  const formerManagers = Object.values(world.managers).filter(
    (m) => m.workedWithPlayer && m.id !== currentManager?.id,
  );

  const curTierRank = LOCKER_TIER_META[lr.tier]?.rank ?? 1;
  const curTierIdx = TIER_ORDER.indexOf(lr.tier);
  const nextTierKey = curTierIdx >= 0 && curTierIdx < TIER_ORDER.length - 1 ? TIER_ORDER[curTierIdx + 1] : null;

  // Match engine getSeasonsAtCurrentClub + updateLockerRoomStatus standingScore
  let seasonsAtClub = 1;
  for (let i = game.seasonHistory.length - 1; i >= 0; i--) {
    if (game.seasonHistory[i].clubId === player.clubId) {
      seasonsAtClub += 1;
    } else {
      break;
    }
  }
  const clubAvg = club ? club.attack * 0.35 + club.midfield * 0.35 + club.defense * 0.3 : player.ovr;
  const statusRank = SQUAD_STATUS_META[player.contract.squadStatus].rank;
  const standingScore = Math.round(
    lr.dressingRoomSupport * 0.55 +
      player.mental.leadership * 0.22 +
      clamp(seasonsAtClub, 0, 6) * 4.5 +
      clamp((player.ovr - clubAvg) * 1.6, -12, 16) +
      statusRank * 3.5,
  );

  // Normalize faction influence percentages (handles both 0..1 decimals and 0..100 values)
  const rawInfluences = FACTION_IDS.map((fid) => Math.max(0.01, lr.factions[fid].influence));
  const totalRawInfluence = rawInfluences.reduce((sum, v) => sum + v, 0);
  const exactPcts = rawInfluences.map((v) => (v / totalRawInfluence) * 100);
  const floorPcts = exactPcts.map((p) => Math.floor(p));
  let remainder = 100 - floorPcts.reduce((sum, v) => sum + v, 0);
  const orderByFrac = exactPcts
    .map((p, idx) => ({ idx, frac: p - Math.floor(p) }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < orderByFrac.length && remainder > 0; i++) {
    floorPcts[orderByFrac[i].idx] += 1;
    remainder -= 1;
  }
  const factionInfluencePct: Record<FactionId, number> = {
    academy: Math.max(1, floorPcts[0]),
    foreign: Math.max(1, floorPcts[1]),
    veterans: Math.max(1, floorPcts[2]),
  };

  // Build concrete checklist for next tier promotion
  const nextTierChecklist: { label: string; current: string; met: boolean }[] = [];
  if (nextTierKey === 'fringe') {
    nextTierChecklist.push({
      label: '综合威望 ≥ 34',
      current: `${standingScore}`,
      met: standingScore >= 34,
    });
  } else if (nextTierKey === 'regular') {
    nextTierChecklist.push(
      { label: '更衣室支持 ≥ 40', current: `${Math.round(lr.dressingRoomSupport)}`, met: lr.dressingRoomSupport >= 40 },
      { label: '综合威望 ≥ 52', current: `${standingScore}`, met: standingScore >= 52 },
    );
  } else if (nextTierKey === 'core_leader') {
    nextTierChecklist.push(
      { label: '更衣室支持 ≥ 62', current: `${Math.round(lr.dressingRoomSupport)}`, met: lr.dressingRoomSupport >= 62 },
      { label: '综合威望 ≥ 72', current: `${standingScore}`, met: standingScore >= 72 },
    );
  } else if (nextTierKey === 'captain') {
    const tenureMet = seasonsAtClub >= 2 || (player.age >= 25 && player.reputation >= 80);
    nextTierChecklist.push(
      { label: '更衣室支持 ≥ 78', current: `${Math.round(lr.dressingRoomSupport)}`, met: lr.dressingRoomSupport >= 78 },
      { label: '领导力 ≥ 65', current: `${Math.round(player.mental.leadership)}`, met: player.mental.leadership >= 65 },
      { label: '综合威望 ≥ 92', current: `${standingScore}`, met: standingScore >= 92 },
      {
        label: '队龄 ≥ 2 季（或 ≥25 岁且声望 ≥80）',
        current: `${seasonsAtClub} 季 / ${player.age} 岁 / 声望 ${Math.round(player.reputation)}`,
        met: tenureMet,
      },
    );
  }

  // Exact buyout fee formula matching engine switchAgent()
  const rawBuyout = Math.round(
    Math.max(0, player.contract.weeklyWageGross * (agent.tier * 2 + (agent.loyalty >= 65 ? 2 : 0))),
  );
  const buyoutFee = Math.min(rawBuyout, Math.max(0, Math.round(player.finance.balance * 0.2)));

  const visibleNpcGroups =
    npcFilter === 'all' ? NPC_GROUPS : NPC_GROUPS.filter((g) => g.type === npcFilter);

  return (
    <div className="space-y-5">
      {/* Row 1: Current Manager & Former Coaches */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div
          className="xl:col-span-7 rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
              <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                现任主教练档案与信任关系
              </h3>
            </div>
            {currentManager && (
              <span
                className="rounded-full border px-3 py-0.5 text-xs font-bold"
                style={{
                  color: RELATION_TAG_COLORS[currentManager.relationshipTag],
                  backgroundColor: `color-mix(in srgb, ${RELATION_TAG_COLORS[currentManager.relationshipTag]} 14%, transparent)`,
                  borderColor: `color-mix(in srgb, ${RELATION_TAG_COLORS[currentManager.relationshipTag]} 38%, transparent)`,
                }}
              >
                {currentManager.relationshipTag}
              </span>
            )}
          </div>

          {!currentManager ? (
            <div className="rounded-xl border border-dashed py-8 text-center text-xs" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}>
              俱乐部暂由看守教练组带队。
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border text-lg font-black"
                    style={{
                      color: 'var(--accent-emerald)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, var(--bg-surface))',
                      borderColor: 'color-mix(in srgb, var(--accent-emerald) 35%, transparent)',
                    }}
                  >
                    {currentManager.name.charAt(0)}
                  </div>
                  <div>
                    <div className="text-lg font-black leading-tight" style={{ color: 'var(--text-primary)' }}>
                      {currentManager.name}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      <span>{COUNTRIES_MAP[currentManager.nationality]?.name ?? currentManager.nationality}</span>
                      <span>·</span>
                      <span className="tabular-nums">{currentManager.age} 岁</span>
                      <span>·</span>
                      <span>共事 {currentManager.seasonsWorkedTogether} 季</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span
                    className="rounded-lg border px-2.5 py-1 text-xs font-bold"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--accent-sky)',
                    }}
                  >
                    {TACTICAL_STYLE_LABELS[currentManager.tacticalStyle]}
                  </span>
                  <span
                    className="rounded-lg border px-2.5 py-1 text-xs font-mono font-bold"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {currentManager.preferredFormation}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border p-3.5 space-y-2.5" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    对你的信任度
                  </div>
                  <div className="flex items-end justify-between">
                    <span className="text-3xl font-black tabular-nums leading-none" style={{ color: RELATION_TAG_COLORS[currentManager.relationshipTag] }}>
                      {Math.round(currentManager.trustInPlayer)}
                    </span>
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>/ 100</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-surface)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(0, Math.min(100, currentManager.trustInPlayer))}%`,
                        backgroundColor: RELATION_TAG_COLORS[currentManager.relationshipTag],
                      }}
                    />
                  </div>
                </div>

                <div className="rounded-xl border p-3.5 space-y-2" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <StatBar label="执教声望" value={currentManager.reputation} color="var(--accent-gold)" />
                  <StatBar label="提拔新人倾向" value={currentManager.youthTrust} color="var(--accent-emerald)" />
                  <StatBar label="纪律严厉度" value={currentManager.strictness} color="var(--accent-crimson)" />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Former Mentors / Rivals Coaches */}
        <div
          className="xl:col-span-5 rounded-2xl border p-5 flex flex-col"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
              <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                足坛故人教练
              </h3>
            </div>
            <span className="text-[11px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {formerManagers.length} 位
            </span>
          </div>
          <p className="mb-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            曾执教过你的恩师跳槽豪门后，转会窗可能会亲自致电召唤你加盟！
          </p>

          <div className="flex-1 space-y-2.5 max-h-[260px] overflow-y-auto">
            {formerManagers.length === 0 ? (
              <div className="rounded-xl border border-dashed py-10 text-center text-xs" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}>
                随着教练席更迭与转会经历，此处将追踪故人主帅去向。
              </div>
            ) : (
              formerManagers.map((m) => {
                const nowClub = m.currentClubId ? world.clubs[m.currentClubId] : undefined;
                const tagColor = RELATION_TAG_COLORS[m.relationshipTag];
                return (
                  <div
                    key={m.id}
                    className="rounded-xl border p-3 flex items-center justify-between gap-2"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                          {m.name}
                        </span>
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                          style={{
                            color: tagColor,
                            backgroundColor: `color-mix(in srgb, ${tagColor} 14%, transparent)`,
                          }}
                        >
                          {m.relationshipTag}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                        当前执教：{nowClub ? nowClub.name : '自由身待业'}
                      </div>
                    </div>
                    <span className="text-xs font-bold tabular-nums shrink-0" style={{ color: tagColor }}>
                      信任 {Math.round(m.trustInPlayer)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Locker Room Hierarchy & Factions */}
      <div
        className="rounded-2xl border p-5 space-y-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4" style={{ color: 'var(--accent-sky)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              更衣室层级与派系政治
            </h3>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span style={{ color: 'var(--text-muted)' }}>更衣室总支持度</span>
            <span className="text-base font-black tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
              {Math.round(lr.dressingRoomSupport)} / 100
            </span>
          </div>
        </div>

        {/* 5-tier captain ladder */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {TIER_ORDER.map((tierKey) => {
            const meta = LOCKER_TIER_META[tierKey];
            const isCurrent = tierKey === lr.tier;
            const passed = meta.rank < curTierRank;
            return (
              <div
                key={tierKey}
                className="relative rounded-xl border p-3 text-center transition-all"
                style={{
                  backgroundColor: isCurrent
                    ? 'color-mix(in srgb, var(--accent-emerald) 16%, var(--bg-elevated))'
                    : passed
                      ? 'color-mix(in srgb, var(--accent-emerald) 6%, var(--bg-elevated))'
                      : 'var(--bg-elevated)',
                  borderColor: isCurrent
                    ? 'var(--accent-emerald)'
                    : passed
                      ? 'color-mix(in srgb, var(--accent-emerald) 30%, transparent)'
                      : 'var(--border-subtle)',
                }}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider tabular-nums mb-1" style={{ color: isCurrent ? 'var(--accent-emerald)' : 'var(--text-muted)' }}>
                  Lv.{meta.rank} {isCurrent ? '· 当前' : ''}
                </div>
                <div className="text-xs font-extrabold leading-tight" style={{ color: isCurrent || passed ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                  {tierKey === 'captain' && <Crown className="inline h-3.5 w-3.5 mr-1" style={{ color: 'var(--accent-gold)' }} />}
                  {meta.label}
                </div>
                <div className="mt-1 text-[10px] tabular-nums leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {TIER_REQUIREMENTS[tierKey].shortReq}
                </div>
              </div>
            );
          })}
        </div>

        {/* Next Tier Promotion Hint Strip */}
        <div
          className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold" style={{ color: nextTierKey ? 'var(--accent-sky)' : 'var(--accent-gold)' }}>
              {nextTierKey
                ? `晋升「${LOCKER_TIER_META[nextTierKey].label}」条件：`
                : '已登顶更衣室最高层级：队内绝对领袖 / 队长'}
            </span>
            <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              当前综合威望 <strong style={{ color: 'var(--text-primary)' }}>{standingScore}</strong>
              {' · '}效力 <strong style={{ color: 'var(--text-primary)' }}>{seasonsAtClub}</strong> 季
            </span>
          </div>
          {nextTierChecklist.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {nextTierChecklist.map((cond) => (
                <span
                  key={cond.label}
                  className="rounded-md border px-2 py-0.5 text-[10.5px] font-semibold tabular-nums"
                  style={{
                    color: cond.met ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                    backgroundColor: cond.met
                      ? 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)'
                      : 'color-mix(in srgb, var(--accent-amber) 12%, transparent)',
                    borderColor: cond.met
                      ? 'color-mix(in srgb, var(--accent-emerald) 34%, transparent)'
                      : 'color-mix(in srgb, var(--accent-amber) 34%, transparent)',
                  }}
                >
                  {cond.met ? '✓ ' : '○ '}
                  {cond.label}（{cond.current}）
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 3 Factions */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {FACTION_IDS.map((fid) => {
            const fac = lr.factions[fid];
            const influencePct = factionInfluencePct[fid];
            const relColor =
              fac.relation >= 65
                ? 'var(--accent-emerald)'
                : fac.relation >= 40
                  ? 'var(--accent-amber)'
                  : 'var(--accent-crimson)';
            return (
              <div
                key={fid}
                className="rounded-xl border p-4 space-y-2.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    {fac.name}
                  </span>
                  <span
                    className="rounded px-2 py-0.5 text-[10px] font-bold tabular-nums"
                    style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                  >
                    话语权 {influencePct}%
                  </span>
                </div>
                <StatBar label="好感度" value={fac.relation} color={relColor} />
                <StatBar label="影响力占比" value={influencePct} color="var(--accent-sky)" />
              </div>
            );
          })}
        </div>
      </div>

      {/* Row 3: Persistent Relationship Network */}
      <div
        className="rounded-2xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4" style={{ color: 'var(--accent-amber)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              持久化人际关系网
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setNpcFilter('all')}
              className="rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer"
              style={{
                backgroundColor: npcFilter === 'all' ? 'var(--accent-emerald)' : 'var(--bg-elevated)',
                borderColor: npcFilter === 'all' ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                color: npcFilter === 'all' ? '#06150e' : 'var(--text-secondary)',
              }}
            >
              全部 ({game.relationships.length})
            </button>
            {NPC_GROUPS.map((g) => (
              <button
                key={g.type}
                type="button"
                onClick={() => setNpcFilter(g.type)}
                className="rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                style={{
                  backgroundColor: npcFilter === g.type ? `color-mix(in srgb, ${g.accent} 20%, var(--bg-elevated))` : 'var(--bg-elevated)',
                  borderColor: npcFilter === g.type ? g.accent : 'var(--border-subtle)',
                  color: npcFilter === g.type ? g.accent : 'var(--text-secondary)',
                }}
              >
                {g.label} ({groupedNpcs[g.type].length})
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {visibleNpcGroups.map((group) => {
            const Icon = group.icon;
            const list = groupedNpcs[group.type];
            return (
              <div key={group.type} className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: group.accent }}>
                  <Icon className="h-3.5 w-3.5" />
                  <span>{group.label}</span>
                </div>
                {list.length === 0 ? (
                  <div className="rounded-xl border border-dashed px-4 py-3 text-xs" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    {group.emptyText}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {list.map((rel) => {
                      const expanded = expandedNpcId === rel.id;
                      const teachTrait = rel.teachableTraitId ? TRAITS_MAP[rel.teachableTraitId] : undefined;
                      const affColor =
                        rel.affinity >= 25
                          ? 'var(--accent-emerald)'
                          : rel.affinity >= -15
                            ? 'var(--text-secondary)'
                            : 'var(--accent-crimson)';
                      return (
                        <div
                          key={rel.id}
                          className="rounded-xl border p-3.5 space-y-2.5"
                          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                                  {rel.name}
                                </span>
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                                  style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                                >
                                  {POSITION_META[rel.position]?.name ?? rel.position} · {rel.age}岁
                                </span>
                              </div>
                              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                {rel.clubName} · {COUNTRIES_MAP[rel.nationality]?.name ?? rel.nationality}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>好感</div>
                              <div className="text-sm font-black tabular-nums" style={{ color: affColor }}>
                                {rel.affinity > 0 ? `+${rel.affinity}` : rel.affinity}
                              </div>
                            </div>
                          </div>

                          {/* Mentor teachable trait */}
                          {rel.type === 'mentor' && teachTrait && (
                            <div
                              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
                              style={{
                                color: 'var(--accent-gold)',
                                backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)',
                                borderColor: 'color-mix(in srgb, var(--accent-gold) 32%, transparent)',
                              }}
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>可传授特性：{teachTrait.name}</span>
                            </div>
                          )}

                          {/* League Rival H2H */}
                          {rel.type === 'rival_league' && (
                            <div className="grid grid-cols-3 gap-2 rounded-lg border p-2 text-center text-[11px] tabular-nums" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                              <div>
                                <div style={{ color: 'var(--text-muted)' }}>交手场次</div>
                                <div className="font-bold" style={{ color: 'var(--text-primary)' }}>{rel.headToHeadMatches} 场</div>
                              </div>
                              <div>
                                <div style={{ color: 'var(--text-muted)' }}>胜负战绩</div>
                                <div className="font-bold" style={{ color: 'var(--accent-emerald)' }}>
                                  {rel.playerWins} 胜 / {rel.npcWins} 负
                                </div>
                              </div>
                              <div>
                                <div style={{ color: 'var(--text-muted)' }}>直接进球</div>
                                <div className="font-bold" style={{ color: 'var(--accent-gold)' }}>
                                  {rel.playerGoalsAgainst} : {rel.npcGoalsAgainst}
                                </div>
                              </div>
                            </div>
                          )}

                          {/* History toggle */}
                          {rel.historyNotes.length > 0 && (
                            <div>
                              <button
                                type="button"
                                onClick={() => setExpandedNpcId(expanded ? null : rel.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                                style={{ color: 'var(--accent-sky)' }}
                              >
                                <MessageCircle className="h-3 w-3" />
                                <span>历史互动记录 ({rel.historyNotes.length})</span>
                                {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                              </button>
                              {expanded && (
                                <ul className="mt-2 space-y-1 border-l-2 pl-3 text-[11px]" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}>
                                  {rel.historyNotes.slice(-6).reverse().map((note, ni) => (
                                    <li key={ni}>{note}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Row 4: Agent Profile & Media Persona / Career Imprints */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Agent Card */}
        <div
          className="xl:col-span-6 rounded-2xl border p-5 space-y-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
              <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                专属经纪人档案
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAgentDrawer((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer"
              style={{
                borderColor: 'color-mix(in srgb, var(--accent-gold) 42%, transparent)',
                color: 'var(--accent-gold)',
                backgroundColor: 'color-mix(in srgb, var(--accent-gold) 10%, transparent)',
              }}
            >
              <span>{showAgentDrawer ? '收起经纪人名单' : '更换经纪人'}</span>
              {showAgentDrawer ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="rounded-xl border p-4 space-y-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-black" style={{ color: 'var(--text-primary)' }}>
                    {agent.name}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-gold) 18%, transparent)',
                      color: 'var(--accent-gold)',
                    }}
                  >
                    Tier {agent.tier}
                  </span>
                </div>
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {agent.agencyName}
                </div>
              </div>
              <div className="text-right text-xs tabular-nums">
                <div style={{ color: 'var(--text-muted)' }}>抽成比例</div>
                <div className="text-base font-black" style={{ color: 'var(--accent-amber)' }}>
                  {agent.commissionPercent}%
                </div>
              </div>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {agent.bio}
            </p>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <StatBar label="豪门人脉" value={agent.network} color="var(--accent-sky)" />
              <StatBar label="谈判手腕" value={agent.negotiation} color="var(--accent-emerald)" />
              <StatBar label="逐利贪婪" value={agent.greed} color="var(--accent-crimson)" />
              <StatBar label="忠诚度" value={agent.loyalty} color="var(--accent-gold)" />
            </div>
            <div className="pt-1 border-t text-[11px] flex justify-between" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
              <span>与你的关系度</span>
              <span className="font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{agent.relationship} / 100</span>
            </div>
          </div>

          {showAgentDrawer && (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              <div
                className="rounded-lg border px-3 py-2 text-[11px]"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-amber) 10%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-amber) 32%, transparent)',
                  color: 'var(--accent-amber)',
                }}
              >
                若解约当前经纪人，预计需支付违约金 <strong>{formatMoney(buyoutFee)}</strong>（已按账户余额 20% 封顶）。
              </div>
              {AGENT_CATALOG.filter((a) => a.id !== agent.id).map((cand) => (
                <div
                  key={cand.id}
                  className="rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                        {cand.name}
                      </span>
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--accent-gold)' }}>
                        T{cand.tier}
                      </span>
                      <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        抽成 {cand.commissionPercent}%
                      </span>
                    </div>
                    <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {cand.agencyName} · 人脉 {cand.network} / 谈判 {cand.negotiation} / 贪婪 {cand.greed} / 忠诚 {cand.loyalty}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      changeAgent(cand.id);
                      setShowAgentDrawer(false);
                    }}
                    className="rounded-lg px-3 py-1.5 text-xs font-bold shrink-0 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent-emerald)', color: '#06150e' }}
                  >
                    签约（{buyoutFee > 0 ? formatMoney(buyoutFee) : '免违约金'}）
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Media Persona & Career Imprints */}
        <div
          className="xl:col-span-6 rounded-2xl border p-5 space-y-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--accent-sky)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              媒体人设与生涯印记
            </h3>
          </div>

          <div className="rounded-xl border p-4 space-y-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>当前公开人设</span>
              <span
                className="rounded-full border px-3 py-0.5 text-xs font-black"
                style={{
                  color: 'var(--accent-sky)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-sky) 14%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-sky) 36%, transparent)',
                }}
              >
                {lr.mediaPersona}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <StatBar label="媒体声誉" value={lr.mediaReputation} color="var(--accent-sky)" />
              <StatBar label="球迷支持度" value={lr.fanApproval} color="var(--accent-emerald)" />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
              已铭刻生涯印记 ({player.imprints.length})
            </div>
            {player.imprints.length === 0 ? (
              <div className="rounded-xl border border-dashed py-10 text-center text-xs" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}>
                尚未触发永久生涯印记。重要赛事表现、转会忠背与伤病抗争都将化为你的传奇标签！
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[300px] overflow-y-auto">
                {player.imprints.map((imp) => {
                  const color =
                    imp.polarity === 'positive'
                      ? 'var(--accent-emerald)'
                      : imp.polarity === 'negative'
                        ? 'var(--accent-crimson)'
                        : 'var(--accent-amber)';
                  const fromName = imp.flippedFrom ? CAREER_IMPRINT_CATALOG[imp.flippedFrom]?.name ?? imp.flippedFrom : null;
                  return (
                    <div
                      key={`${imp.id}-${imp.earnedSeason}`}
                      className="rounded-xl border p-3.5"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${color} 8%, var(--bg-elevated))`,
                        borderColor: `color-mix(in srgb, ${color} 38%, transparent)`,
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <span className="text-sm font-black" style={{ color }}>
                          {imp.name}
                        </span>
                        <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatSeasonLabel(imp.earnedSeason)}
                          {imp.clubName ? ` · ${imp.clubName}` : ''}
                        </span>
                      </div>

                      {fromName && (
                        <div
                          className="mb-2 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold"
                          style={{
                            backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 14%, var(--bg-surface))',
                            borderColor: 'color-mix(in srgb, var(--accent-crimson) 45%, transparent)',
                            color: 'var(--accent-crimson)',
                          }}
                        >
                          <span>由「{fromName}」</span>
                          <ArrowRight className="h-3 w-3" />
                          <span>翻转为「{imp.name}」</span>
                        </div>
                      )}

                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {imp.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LockerRoomTab;
