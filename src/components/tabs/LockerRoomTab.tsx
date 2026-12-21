import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Compass,
  Crown,
  Flame,
  GitBranch,
  Handshake,
  History,
  MessageCircle,
  Shield,
  Sparkles,
  Swords,
  UserCheck,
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
  TACTICAL_STYLE_LABELS,
  formatMoney,
  formatSeasonLabel,
  getRegisteredClubId,
} from '../../engine/constants';
import { evaluateEmergentCareerPath } from '../../engine/careerPaths';
import { useGameStore } from '../../store/useGameStore';
import { ClubCrest } from '../common/ClubCrest';

const TIER_ORDER: LockerRoomTier[] = [
  'youth_rookie',
  'fringe',
  'regular',
  'core_leader',
  'captain',
];

const TIER_LABELS: Record<
  LockerRoomTier,
  { shortReq: string }
> = {
  youth_rookie: { shortReq: '初入一线队' },
  fringe: { shortReq: '竞争边缘' },
  regular: { shortReq: '站稳轮换' },
  core_leader: { shortReq: '更衣室骨干' },
  captain: { shortReq: '袖标领袖' },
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
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span className="font-display text-sm font-bold leading-none tabular-nums" style={{ color: 'var(--text-primary)' }}>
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
  const performLockerRoomAction = useGameStore((s) => s.performLockerRoomAction);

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

  const recentCausalEchoes = useMemo(
    () => [...(game?.causalEchoes ?? [])].reverse().slice(0, 3),
    [game?.causalEchoes],
  );

  const emergentPath = useMemo(
    () => (game ? evaluateEmergentCareerPath(game) : null),
    [game],
  );

  if (!game) return null;

  const { player, world } = game;
  const registeredClubId = getRegisteredClubId(player);
  const isFreeAgent = registeredClubId === null;
  const club = registeredClubId ? world.clubs[registeredClubId] : undefined;
  const lr = player.lockerRoom;
  const agent = player.agent;

  const currentManager =
    !isFreeAgent && registeredClubId
      ? (club?.initialManagerId ? world.managers[club.initialManagerId] : undefined) ??
        Object.values(world.managers).find((m) => m.currentClubId === registeredClubId) ??
        null
      : null;

  const currentClubMentors = registeredClubId
    ? groupedNpcs.mentor.filter(
        (r) => r.clubId === registeredClubId && !r.retiredToManagerId,
      )
    : [];
  const absWeek = game.season * 52 + game.week;
  const mentorCdArc = game.storyArcs?.['__mentor_cd__'];
  const lastMentorAbsWeek =
    typeof mentorCdArc?.flags?.lastAbsWeek === 'number' ? mentorCdArc.flags.lastAbsWeek : -999;
  const mentorCooldownWeeksLeft = Math.max(0, 3 - (absWeek - lastMentorAbsWeek));

  const formerManagers = Object.values(world.managers).filter(
    (m) => m.workedWithPlayer && m.id !== currentManager?.id,
  );

  const curTierRank = LOCKER_TIER_META[lr.tier]?.rank ?? 1;
  const curTierIdx = TIER_ORDER.indexOf(lr.tier);
  const nextTierKey = curTierIdx >= 0 && curTierIdx < TIER_ORDER.length - 1 ? TIER_ORDER[curTierIdx + 1] : null;

  let seasonsAtClub = 1;
  if (registeredClubId) {
    for (let i = game.seasonHistory.length - 1; i >= 0; i--) {
      if (game.seasonHistory[i].clubId === registeredClubId) {
        seasonsAtClub += 1;
      } else {
        break;
      }
    }
  }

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

  // Qualitative fog-of-war dressing room feedback (zero raw formula or threshold leaks)
  const qualitativeNotes: { text: string; tone: 'good' | 'neutral' | 'warn' }[] = [];
  if (lr.tier === 'captain') {
    qualitativeNotes.push({
      text: '你已是更衣室绝对核心与袖标主人，全队遇事第一时间看向你的表态。',
      tone: 'good',
    });
  } else if (nextTierKey === 'captain') {
    if (lr.dressingRoomSupport >= 70 && player.mental.leadership >= 60 && (seasonsAtClub >= 2 || player.reputation >= 75)) {
      qualitativeNotes.push({
        text: '你已进入下一任队长候选范围，多位队友期待你扛起更大责任。',
        tone: 'good',
      });
    } else if (player.mental.leadership < 60) {
      qualitativeNotes.push({
        text: '主帅希望你在逆境下更多主动发声，展现更清晰的场上号召力。',
        tone: 'neutral',
      });
    } else if (seasonsAtClub < 2 && player.reputation < 75) {
      qualitativeNotes.push({
        text: '在队内沉淀更多赛季与关键战资历，将自然推动你走近队长袖标。',
        tone: 'neutral',
      });
    } else {
      qualitativeNotes.push({
        text: '距核心领袖仅一步之遥，保持高出勤与稳定发挥即可水到渠成。',
        tone: 'good',
      });
    }
  } else {
    if (lr.dressingRoomSupport >= 65) {
      qualitativeNotes.push({
        text: '多位核心元老认可你的场上表现，你的话语在更衣室愈发有分量。',
        tone: 'good',
      });
    } else if (lr.dressingRoomSupport >= 45) {
      qualitativeNotes.push({
        text: '队友对你态度友好，持续稳定的比赛贡献会帮助你升入更高层级。',
        tone: 'neutral',
      });
    } else {
      qualitativeNotes.push({
        text: '你在队内的根基仍偏浅，需要通过积极互动与球场发挥赢得信任。',
        tone: 'warn',
      });
    }
  }

  const weakestFaction = FACTION_IDS.map((fid) => lr.factions[fid]).sort(
    (a, b) => a.relation - b.relation,
  )[0];
  if (weakestFaction && weakestFaction.relation < 45) {
    qualitativeNotes.push({
      text: `部分${weakestFaction.name}成员对你仍持观望态度，适度主动沟通有助于缓和气氛。`,
      tone: 'warn',
    });
  } else if (lr.factions.veterans.relation >= 68) {
    qualitativeNotes.push({
      text: '更衣室老将群体乐于为你站台，面对舆论风波时你并不孤单。',
      tone: 'good',
    });
  }

  if (currentManager && currentManager.trustInPlayer < 45) {
    qualitativeNotes.push({
      text: '教练组近期对你的信任出现波动，私下沟通战术定位或许是个契机。',
      tone: 'warn',
    });
  } else if (currentManager && currentManager.trustInPlayer >= 75) {
    qualitativeNotes.push({
      text: '主帅在公开与私下场合均高度肯定你的职业素养与执行力。',
      tone: 'good',
    });
  }

  const finalQualitativeNotes = qualitativeNotes.slice(0, 3);

  // Exact buyout fee formula matching engine switchAgent()
  const rawBuyout = Math.round(
    Math.max(0, player.contract.weeklyWageGross * (agent.tier * 2 + (agent.loyalty >= 65 ? 2 : 0))),
  );
  const buyoutFee = Math.min(rawBuyout, Math.max(0, Math.round(player.finance.balance * 0.2)));

  const visibleNpcGroups =
    npcFilter === 'all' ? NPC_GROUPS : NPC_GROUPS.filter((g) => g.type === npcFilter);

  return (
    <div className="space-y-5 animate-stage-in">
      {/* Row 1: Current Manager (or Free Agent status) & Former Coaches */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {isFreeAgent ? (
          <div
            className="xl:col-span-7 rounded-2xl border border-l-2 p-5 flex flex-col justify-center gap-3 min-w-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              borderLeftColor: 'var(--accent-amber)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ClubCrest clubId="fa" clubName="自由球员" isFreeAgent size={32} />
              <h3 className="text-base font-extrabold break-words" style={{ color: 'var(--text-primary)' }}>
                自由球员状态：当前暂无所属俱乐部更衣室
              </h3>
            </div>
            <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
              你目前处于待签约求职期，暂不隶属于任何俱乐部的主帅体系、派系政治或队长阶梯，队内互动已自动停用。
              你仍可随时查看下方故人教练、历史宿敌与盟友档案、更换经纪人及管理个人媒体人设与生涯印记。
            </p>
          </div>
        ) : (
        <div
          className="xl:col-span-7 rounded-2xl border p-5 min-w-0"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2 min-w-0">
              <UserCheck className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
              <h3 className="text-base font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
                现任主教练档案与信任关系
              </h3>
            </div>
            {currentManager && (
              <span
                className="rounded-full px-3 py-0.5 text-xs font-bold shrink-0"
                style={{
                  color: RELATION_TAG_COLORS[currentManager.relationshipTag],
                  backgroundColor: `color-mix(in srgb, ${RELATION_TAG_COLORS[currentManager.relationshipTag]} 14%, transparent)`,
                }}
              >
                {currentManager.relationshipTag}
              </span>
            )}
          </div>

          {!currentManager ? (
            <div className="rounded-xl py-8 text-center text-xs" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
              俱乐部暂由看守教练组带队。
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl font-display text-2xl font-bold"
                    style={{
                      color: 'var(--accent-emerald)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, var(--bg-elevated))',
                    }}
                  >
                    {currentManager.name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-lg font-black leading-tight truncate" style={{ color: 'var(--text-primary)' }}>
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
                    className="rounded-lg px-2.5 py-1 text-xs font-bold"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--accent-sky)',
                    }}
                  >
                    {TACTICAL_STYLE_LABELS[currentManager.tacticalStyle]}
                  </span>
                  <span
                    className="rounded-lg px-2.5 py-1 font-display text-sm font-bold tracking-wide"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {currentManager.preferredFormation}
                  </span>
                </div>
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-0 sm:divide-x rounded-xl p-4"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="space-y-2.5 sm:pr-5" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    对你的信任度
                  </div>
                  <div className="flex items-end justify-between">
                    <span
                      className="font-display text-4xl font-bold tabular-nums leading-none"
                      style={{ color: RELATION_TAG_COLORS[currentManager.relationshipTag] }}
                    >
                      {Math.round(currentManager.trustInPlayer)}
                    </span>
                    <span className="font-display text-sm font-bold" style={{ color: 'var(--text-muted)' }}>/ 100</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-surface)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(0, Math.min(100, currentManager.trustInPlayer))}%`,
                        backgroundColor: RELATION_TAG_COLORS[currentManager.relationshipTag],
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-2.5 sm:pl-5" style={{ borderColor: 'var(--border-subtle)' }}>
                  <StatBar label="执教声望" value={currentManager.reputation} color="var(--accent-gold)" />
                  <StatBar label="提拔新人倾向" value={currentManager.youthTrust} color="var(--accent-emerald)" />
                  <StatBar label="纪律严厉度" value={currentManager.strictness} color="var(--accent-crimson)" />
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Former Mentors / Rivals Coaches */}
        <div
          className="xl:col-span-5 rounded-2xl border p-5 flex flex-col min-w-0"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-2.5 flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2 min-w-0">
              <History className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-gold)' }} />
              <h3 className="text-base font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
                足坛故人教练
              </h3>
            </div>
            <span className="font-display text-sm font-bold tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
              {formerManagers.length} 位
            </span>
          </div>
          <p className="mb-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            曾执教过你的恩师跳槽豪门后，转会窗可能会亲自致电召唤你加盟！
          </p>

          <div className="flex-1 divide-y max-h-[260px] overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>
            {formerManagers.length === 0 ? (
              <div className="rounded-xl py-10 text-center text-xs" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                随着教练席更迭与转会经历，此处将追踪故人主帅去向。
              </div>
            ) : (
              formerManagers.map((m) => {
                const nowClub = m.currentClubId ? world.clubs[m.currentClubId] : undefined;
                const tagColor = RELATION_TAG_COLORS[m.relationshipTag];
                return (
                  <div
                    key={m.id}
                    className="py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-2 min-w-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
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
                    <span className="font-display text-sm font-bold tabular-nums shrink-0" style={{ color: tagColor }}>
                      信任 {Math.round(m.trustInPlayer)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Emergent Career Path Card (.glass-hud spotlight, qualitative only — ZERO hidden numbers!) */}
      {emergentPath && (() => {
        const pathAccent =
          emergentPath.pathId === 'one_club_icon'
            ? 'var(--accent-gold)'
            : emergentPath.pathId === 'elite_nomad'
              ? 'var(--accent-sky)'
              : emergentPath.pathId === 'wandering_journeyman'
                ? 'var(--accent-emerald)'
                : 'var(--text-secondary)';
        return (
          <div
            data-testid="emergent-path-card"
            className="glass-hud rounded-2xl border-l-2 p-4 sm:p-5 space-y-3 min-w-0 overflow-hidden"
            style={{
              borderLeftColor:
                emergentPath.pathId === 'uncommitted'
                  ? 'var(--border-strong)'
                  : pathAccent,
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <Compass className="h-4 w-4 shrink-0" style={{ color: pathAccent }} />
                <h3 className="text-sm sm:text-base font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
                  自然涌现路线
                </h3>
              </div>
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-bold break-words max-w-full"
                style={{
                  color: pathAccent,
                  backgroundColor: `color-mix(in srgb, ${pathAccent} 14%, transparent)`,
                }}
              >
                {emergentPath.badgeText}
              </span>
            </div>
            <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
              {emergentPath.summary}
            </p>
            <div
              className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-0 md:divide-x border-t pt-3 min-w-0"
              style={{ borderColor: 'var(--glass-border)' }}
            >
              <div className="space-y-1 md:pr-4 min-w-0" style={{ borderColor: 'var(--glass-border)' }}>
                <div className="text-[11px] font-bold" style={{ color: 'var(--accent-emerald)' }}>
                  你获得了什么
                </div>
                <p className="text-[11.5px] leading-relaxed break-words" style={{ color: 'var(--text-primary)' }}>
                  {emergentPath.gainNote}
                </p>
              </div>
              <div className="space-y-1 md:pl-4 min-w-0" style={{ borderColor: 'var(--glass-border)' }}>
                <div className="text-[11px] font-bold" style={{ color: 'var(--accent-amber)' }}>
                  你放弃了什么
                </div>
                <p className="text-[11.5px] leading-relaxed break-words" style={{ color: 'var(--text-primary)' }}>
                  {emergentPath.sacrificeNote}
                </p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Row 2: Locker Room Hierarchy & Factions (only when registered at a club) */}
      {!isFreeAgent && (
      <div
        className="rounded-2xl border p-5 space-y-5 min-w-0"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b pb-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ClubCrest
              clubId={registeredClubId ?? 'fa'}
              clubName={club?.name ?? 'FC'}
              primaryColor={club?.primaryColor}
              secondaryColor={club?.secondaryColor}
              isFreeAgent={isFreeAgent}
              size={32}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-base font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
                  更衣室层级与派系政治
                </h3>
              </div>
              {club && (
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {club.name} · 效力第 {seasonsAtClub} 季
                </div>
              )}
            </div>
          </div>
          <div className="flex items-baseline gap-2 text-xs shrink-0">
            <span style={{ color: 'var(--text-muted)' }}>更衣室总支持度</span>
            <span className="font-display text-2xl font-bold leading-none tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
              {Math.round(lr.dressingRoomSupport)}
            </span>
            <span className="font-display text-xs font-bold" style={{ color: 'var(--text-muted)' }}>/ 100</span>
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
                className={`relative rounded-xl p-3 text-center transition-all ${isCurrent ? 'border' : ''}`}
                style={{
                  backgroundColor: isCurrent
                    ? 'color-mix(in srgb, var(--accent-emerald) 14%, var(--bg-elevated))'
                    : passed
                      ? 'color-mix(in srgb, var(--accent-emerald) 6%, var(--bg-elevated))'
                      : 'var(--bg-elevated)',
                  borderColor: isCurrent ? 'var(--accent-emerald)' : undefined,
                }}
              >
                <div
                  className="font-display text-[11px] font-bold uppercase tracking-wider tabular-nums mb-1"
                  style={{ color: isCurrent ? 'var(--accent-emerald)' : 'var(--text-muted)' }}
                >
                  Lv.{meta.rank} {isCurrent ? '· 当前' : ''}
                </div>
                <div className="text-xs font-extrabold leading-tight" style={{ color: isCurrent || passed ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                  {tierKey === 'captain' && <Crown className="inline h-3.5 w-3.5 mr-1" style={{ color: 'var(--accent-gold)' }} />}
                  {meta.label}
                </div>
                <div className="mt-1 text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {TIER_LABELS[tierKey].shortReq}
                </div>
              </div>
            );
          })}
        </div>

        {/* Qualitative Fog-of-War Locker Room Feedback */}
        <div
          className="rounded-xl border-l-2 px-4 py-3 space-y-2 text-xs"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderLeftColor: nextTierKey ? 'var(--accent-sky)' : 'var(--accent-gold)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold" style={{ color: nextTierKey ? 'var(--accent-sky)' : 'var(--accent-gold)' }}>
              {nextTierKey
                ? `队内风向与评价（下一阶：${LOCKER_TIER_META[nextTierKey].label}）`
                : '队内风向与评价：更衣室绝对领袖'}
            </span>
            <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              效力本队 {seasonsAtClub} 季
            </span>
          </div>
          <ul className="space-y-1.5">
            {finalQualitativeNotes.map((note, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 text-[11.5px] leading-snug"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span
                  className="mt-1.5 h-1.5 w-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      note.tone === 'good'
                        ? 'var(--accent-emerald)'
                        : note.tone === 'warn'
                          ? 'var(--accent-amber)'
                          : 'var(--accent-sky)',
                  }}
                />
                <span>{note.text}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Weekly Proactive Locker Room Interactions */}
        <div className="space-y-2.5 border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
              每周更衣室主动互动
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              主动经营关系网，每周可择一开展
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {(
              [
                {
                  action: 'talk_manager' as const,
                  title: '与主帅私下沟通',
                  desc: '澄清战术角色与期待，稳步拉升教练信任',
                  accent: 'var(--accent-emerald)',
                  icon: UserCheck,
                },
                {
                  action: 'mentor_session' as const,
                  title: '向本队导师请教加练',
                  desc:
                    currentClubMentors.length > 0
                      ? mentorCooldownWeeksLeft > 0
                        ? `仅限本队导师 · 3周冷却中（剩余 ${mentorCooldownWeeksLeft} 周）`
                        : `仅限本队导师（${currentClubMentors.map((m) => m.name).join('、')}）· 3周冷却 · 指向性特质加练`
                      : '当前注册俱乐部暂无可请教导师（旧部导师不计入）',
                  accent: 'var(--accent-gold)',
                  icon: Award,
                  disabled: currentClubMentors.length === 0 || mentorCooldownWeeksLeft > 0,
                },
                {
                  action: 'team_speech' as const,
                  title: '更衣室动员发言',
                  desc: '凝聚三大派系士气，树立领袖担当形象',
                  accent: 'var(--accent-sky)',
                  icon: MessageCircle,
                },
              ]
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.action}
                  type="button"
                  disabled={player.retired || isFreeAgent || Boolean('disabled' in item && item.disabled)}
                  onClick={() => performLockerRoomAction(item.action)}
                  className="text-left rounded-xl border border-t-2 p-3.5 transition-all cursor-pointer hover:-translate-y-0.5 disabled:opacity-45 disabled:cursor-not-allowed flex items-start gap-3 min-w-0"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    borderTopColor: item.accent,
                  }}
                >
                  <span
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                    style={{
                      backgroundColor: `color-mix(in srgb, ${item.accent} 15%, transparent)`,
                      color: item.accent,
                    }}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold break-words" style={{ color: 'var(--text-primary)' }}>
                      {item.title}
                    </div>
                    <p className="text-[11px] leading-snug mt-0.5 break-words" style={{ color: 'var(--text-muted)' }}>
                      {item.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3 Factions (Hairline Divided Strip) */}
        <div
          className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-0 md:divide-x rounded-xl p-4"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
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
                className="space-y-2.5 md:px-4 first:md:pl-0 last:md:pr-0 min-w-0"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                    {fac.name}
                  </span>
                  <span
                    className="font-display rounded px-2 py-0.5 text-xs font-bold tabular-nums shrink-0"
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
      )}

      {/* Row 3: Persistent Relationship Network */}
      <div
        className="rounded-2xl border p-5 space-y-4 min-w-0"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b pb-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-amber)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              持久化人际关系网
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setNpcFilter('all')}
              className="rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors"
              style={{
                backgroundColor: npcFilter === 'all' ? 'var(--accent-emerald)' : 'var(--bg-elevated)',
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
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${npcFilter === g.type ? 'border' : ''}`}
                style={{
                  backgroundColor: npcFilter === g.type ? `color-mix(in srgb, ${g.accent} 20%, var(--bg-elevated))` : 'var(--bg-elevated)',
                  borderColor: npcFilter === g.type ? g.accent : undefined,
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
              <div key={group.type} className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: group.accent }}>
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{group.label}</span>
                </div>
                {list.length === 0 ? (
                  <div className="rounded-xl px-4 py-3 text-xs" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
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
                          className="rounded-xl p-3.5 space-y-2.5 min-w-0"
                          style={{ backgroundColor: 'var(--bg-elevated)' }}
                        >
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold break-words" style={{ color: 'var(--text-primary)' }}>
                                  {rel.name}
                                </span>
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                                  style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                                >
                                  {POSITION_META[rel.position]?.name ?? rel.position} · {rel.age}岁
                                </span>
                                {rel.retiredToManagerId && (
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                                    style={{
                                      color: 'var(--accent-gold)',
                                      backgroundColor: 'color-mix(in srgb, var(--accent-gold) 16%, transparent)',
                                    }}
                                  >
                                    已转型主帅
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] mt-0.5 break-words" style={{ color: 'var(--text-muted)' }}>
                                {rel.clubName} · {COUNTRIES_MAP[rel.nationality]?.name ?? rel.nationality}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>好感</div>
                              <div className="font-display text-lg font-bold leading-none tabular-nums" style={{ color: affColor }}>
                                {rel.affinity > 0 ? `+${rel.affinity}` : rel.affinity}
                              </div>
                            </div>
                          </div>

                          {/* Mentor teachable trait */}
                          {rel.type === 'mentor' && (() => {
                            const isRetiredToManager = Boolean(rel.retiredToManagerId);
                            const isActiveClubMentor =
                              !isRetiredToManager &&
                              registeredClubId !== null &&
                              rel.clubId === registeredClubId;
                            return (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className="rounded-md px-2 py-0.5 text-[10px] font-bold"
                                  style={{
                                    color: isActiveClubMentor
                                      ? 'var(--accent-emerald)'
                                      : isRetiredToManager
                                        ? 'var(--accent-gold)'
                                        : 'var(--text-muted)',
                                    backgroundColor: isActiveClubMentor
                                      ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                                      : isRetiredToManager
                                        ? 'color-mix(in srgb, var(--accent-gold) 14%, transparent)'
                                        : 'var(--bg-surface)',
                                  }}
                                >
                                  {isRetiredToManager
                                    ? '已转型主帅（不再计入现役导师）'
                                    : isActiveClubMentor
                                      ? '本队导师（可指向性加练）'
                                      : '历史故人导师（仅存档）'}
                                </span>
                                {!isRetiredToManager && teachTrait && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-semibold"
                                    style={{
                                      color: 'var(--accent-gold)',
                                      backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)',
                                    }}
                                  >
                                    <Sparkles className="h-3 w-3 shrink-0" />
                                    <span>可传授特性：{teachTrait.name}</span>
                                  </span>
                                )}
                              </div>
                            );
                          })()}

                          {/* League Rival H2H */}
                          {rel.type === 'rival_league' && (
                            <div
                              className="grid grid-cols-3 divide-x rounded-lg py-2 text-center text-[11px] tabular-nums"
                              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                            >
                              <div style={{ borderColor: 'var(--border-subtle)' }}>
                                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>交手场次</div>
                                <div className="font-display text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{rel.headToHeadMatches} 场</div>
                              </div>
                              <div style={{ borderColor: 'var(--border-subtle)' }}>
                                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>胜负战绩</div>
                                <div className="font-display text-sm font-bold" style={{ color: 'var(--accent-emerald)' }}>
                                  {rel.playerWins} 胜 / {rel.npcWins} 负
                                </div>
                              </div>
                              <div style={{ borderColor: 'var(--border-subtle)' }}>
                                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>直接进球</div>
                                <div className="font-display text-sm font-bold" style={{ color: 'var(--accent-gold)' }}>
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
                                <MessageCircle className="h-3 w-3 shrink-0" />
                                <span>历史互动记录 ({rel.historyNotes.length})</span>
                                {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                              </button>
                              {expanded && (
                                <ul className="mt-2 space-y-1 border-l-2 pl-3 text-[11px]" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}>
                                  {rel.historyNotes.slice(-6).reverse().map((note, ni) => (
                                    <li key={ni} className="break-words">{note}</li>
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

        {recentCausalEchoes.length > 0 && (
          <div
            className="pt-4 border-t space-y-2.5 min-w-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold" style={{ color: 'var(--accent-sky)' }}>
                <GitBranch className="h-3.5 w-3.5 shrink-0" />
                <span>足坛旧缘回响</span>
              </div>
              <span className="font-display text-xs font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                最近 {recentCausalEchoes.length} 条
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {recentCausalEchoes.map((echo) => (
                <div
                  key={echo.id}
                  className="rounded-xl p-3 space-y-1 min-w-0"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span
                      className="text-xs font-bold break-words min-w-0"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {echo.title}
                    </span>
                    <span
                      className="font-display text-[11px] font-bold tabular-nums shrink-0"
                      style={{ color: 'var(--accent-sky)' }}
                    >
                      {formatSeasonLabel(echo.sourceSeason)}→{formatSeasonLabel(echo.triggeredSeason)}
                    </span>
                  </div>
                  <p
                    className="text-[11px] leading-snug break-words"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {echo.echoSummary}
                  </p>
                  {echo.choiceLabel && (
                    <div
                      className="text-[10.5px] font-medium break-words"
                      style={{ color: 'var(--accent-emerald)' }}
                    >
                      抉择：{echo.choiceLabel}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Row 4: Agent Profile & Media Persona / Career Imprints */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Agent Card */}
        <div
          className="xl:col-span-6 rounded-2xl border p-5 space-y-4 min-w-0"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-gold)' }} />
              <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                专属经纪人档案
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAgentDrawer((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer"
              style={{
                color: 'var(--accent-gold)',
                backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)',
              }}
            >
              <span>{showAgentDrawer ? '收起经纪人名单' : '更换经纪人'}</span>
              {showAgentDrawer ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: 'var(--bg-elevated)' }}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-lg font-black break-words" style={{ color: 'var(--text-primary)' }}>
                    {agent.name}
                  </span>
                  <span
                    className="font-display rounded px-1.5 py-0.5 text-[11px] font-bold shrink-0"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-gold) 18%, transparent)',
                      color: 'var(--accent-gold)',
                    }}
                  >
                    T{agent.tier}
                  </span>
                </div>
                <div className="text-xs break-words" style={{ color: 'var(--text-secondary)' }}>
                  {agent.agencyName}
                </div>
              </div>
              <div className="text-right text-xs tabular-nums shrink-0">
                <div style={{ color: 'var(--text-muted)' }}>抽成比例</div>
                <div className="font-display text-2xl font-bold leading-none mt-0.5" style={{ color: 'var(--accent-amber)' }}>
                  {agent.commissionPercent}%
                </div>
              </div>
            </div>
            <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
              {agent.bio}
            </p>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <StatBar label="豪门人脉" value={agent.network} color="var(--accent-sky)" />
              <StatBar label="谈判手腕" value={agent.negotiation} color="var(--accent-emerald)" />
              <StatBar label="逐利贪婪" value={agent.greed} color="var(--accent-crimson)" />
              <StatBar label="忠诚度" value={agent.loyalty} color="var(--accent-gold)" />
            </div>
            <div className="pt-2 border-t text-[11px] flex justify-between items-center" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
              <span>与你的关系度</span>
              <span className="font-display text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{agent.relationship} / 100</span>
            </div>
          </div>

          {showAgentDrawer && (
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              <div
                className="rounded-lg border-l-2 px-3 py-2 text-[11px]"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-amber) 10%, transparent)',
                  borderLeftColor: 'var(--accent-amber)',
                  color: 'var(--accent-amber)',
                }}
              >
                若解约当前经纪人，预计需支付违约金 <strong>{formatMoney(buyoutFee)}</strong>（已按账户余额 20% 封顶）。
              </div>
              <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {AGENT_CATALOG.filter((a) => a.id !== agent.id).map((cand) => (
                  <div
                    key={cand.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-3 min-w-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                          {cand.name}
                        </span>
                        <span className="font-display rounded px-1.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent-gold)' }}>
                          T{cand.tier}
                        </span>
                        <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          抽成 {cand.commissionPercent}%
                        </span>
                      </div>
                      <div className="text-[11px] mt-0.5 break-words" style={{ color: 'var(--text-secondary)' }}>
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
            </div>
          )}
        </div>

        {/* Media Persona & Career Imprints */}
        <div
          className="xl:col-span-6 rounded-2xl border p-5 space-y-4 min-w-0"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-sky)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              媒体人设与生涯印记
            </h3>
          </div>

          <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: 'var(--bg-elevated)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>当前公开人设</span>
              <span
                className="rounded-full px-3 py-0.5 text-xs font-black"
                style={{
                  color: 'var(--accent-sky)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-sky) 14%, transparent)',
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
            <div className="text-xs font-bold border-b pb-1.5" style={{ color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }}>
              已铭刻生涯印记 ({player.imprints.length})
            </div>
            {player.imprints.length === 0 ? (
              <div className="rounded-xl py-10 text-center text-xs px-4" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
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
                      className="rounded-xl border-l-2 p-3.5"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${color} 8%, var(--bg-elevated))`,
                        borderLeftColor: color,
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <span className="text-sm font-black break-words" style={{ color }}>
                          {imp.name}
                        </span>
                        <span className="font-display text-xs font-bold tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                          {formatSeasonLabel(imp.earnedSeason)}
                          {imp.clubName ? ` · ${imp.clubName}` : ''}
                        </span>
                      </div>

                      {fromName && (
                        <div
                          className="mb-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold"
                          style={{
                            backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 14%, var(--bg-surface))',
                            color: 'var(--accent-crimson)',
                          }}
                        >
                          <span>由「{fromName}」</span>
                          <ArrowRight className="h-3 w-3 shrink-0" />
                          <span>翻转为「{imp.name}」</span>
                        </div>
                      )}

                      <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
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
