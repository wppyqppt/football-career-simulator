/**
 * Generates a realistic mid-career blind-playtest showcase save (`docs/playtest-midcareer-save.json`)
 * using ONLY real Pitchside Football Career engine APIs (zero hand-crafted fake states or IDs).
 *
 * Run with:
 *   npx vite-node scripts/generate-playtest-save.ts
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  acceptNegotiationDeal,
  acknowledgeSeasonSummary,
  advanceOneWeek,
  applyPacingPreset,
  finalizeCompletedLiveMatch,
  handlePreMatchMedicalDecision,
  openOfferNegotiation,
  openRenewalNegotiation,
  performLockerRoomInteraction,
  rejectOffer,
  resolvePendingStoryEvent,
  setTrainingPlan,
  skipRestOfLiveMatch,
  smartAdvance,
  walkAwayNegotiationDeal,
} from '../src/engine/gameController';
import {
  CAUSAL_EVENT_TEMPLATES,
  promoteRetiringMentorsToManagers,
} from '../src/engine/causalChains';
import { resolveStoryEventChoice } from '../src/engine/narrativeEngine';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
} from '../src/engine/scoutAndCreation';
import { SeededRNG } from '../src/engine/prng';
import { getRegisteredClubId } from '../src/engine/constants';
import {
  exportSaveToJson,
  importSaveFromJson,
} from '../src/storage/saveDb';
import type { GameState, TransferOffer } from '../src/engine/types';

const OUTPUT_PATH = resolve(process.cwd(), 'docs/playtest-midcareer-save.json');
const MAX_FILE_BYTES = 800 * 1024; // 800 KB

const CANDIDATE_SEEDS = ['PLAYTEST-9B-MID-05'];

function assertNoInvalidJsonTokens(
  value: unknown,
  path = 'root',
  forbidUndefined = true,
): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Invalid numeric value (${value}) at ${path}`);
    }
    return;
  }
  if (typeof value === 'undefined') {
    if (forbidUndefined) {
      throw new Error(`Found undefined value at ${path}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoInvalidJsonTokens(value[i], `${path}[${i}]`, forbidUndefined);
    }
    return;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      assertNoInvalidJsonTokens(obj[key], `${path}.${key}`, forbidUndefined);
    }
  }
}

function assertValidReferences(state: GameState): void {
  const { player, world } = state;

  if (player.retired) {
    throw new Error('Generated showcase save must NOT be retired.');
  }

  const regClubId = getRegisteredClubId(player);
  if (regClubId && !world.clubs[regClubId]) {
    throw new Error(`Broken club reference: player.clubId="${regClubId}" not found in world.clubs`);
  }
  if (player.contract.clubId && !world.clubs[player.contract.clubId]) {
    throw new Error(`Broken contract club reference: "${player.contract.clubId}"`);
  }
  if (player.lastClubId && !world.clubs[player.lastClubId]) {
    throw new Error(`Broken lastClubId reference: "${player.lastClubId}"`);
  }
  for (const formerId of player.formerClubIds ?? []) {
    if (!world.clubs[formerId]) {
      throw new Error(`Broken formerClubId reference: "${formerId}"`);
    }
  }

  for (const fx of state.fixtures) {
    if (fx.matchContext?.scope === 'international') continue;
    if (fx.homeClubId && !world.clubs[fx.homeClubId]) {
      throw new Error(`Broken fixture homeClubId: "${fx.homeClubId}" on ${fx.id}`);
    }
    if (fx.awayClubId && !world.clubs[fx.awayClubId]) {
      throw new Error(`Broken fixture awayClubId: "${fx.awayClubId}" on ${fx.id}`);
    }
  }

  for (const npc of state.relationships) {
    if (npc.retiredToManagerId && !world.managers[npc.retiredToManagerId]) {
      throw new Error(`Broken retiredToManagerId "${npc.retiredToManagerId}" on NPC ${npc.id}`);
    }
    if (npc.formerClubId && !world.clubs[npc.formerClubId]) {
      throw new Error(`Broken formerClubId "${npc.formerClubId}" on NPC ${npc.id}`);
    }
  }

  for (const echo of state.causalEchoes ?? []) {
    if (!echo.id || !echo.chainId || !echo.title) {
      throw new Error(`Malformed causalEcho entry: ${JSON.stringify(echo)}`);
    }
    if (echo.consequenceManagerId && !world.managers[echo.consequenceManagerId]) {
      throw new Error(
        `Broken consequenceManagerId "${echo.consequenceManagerId}" in echo "${echo.id}"`,
      );
    }
    if (echo.sourceClubId && !world.clubs[echo.sourceClubId]) {
      throw new Error(`Broken sourceClubId "${echo.sourceClubId}" in echo "${echo.id}"`);
    }
  }

  for (const offer of state.pendingOffers) {
    if (!world.clubs[offer.clubId]) {
      throw new Error(`Broken pendingOffer clubId "${offer.clubId}"`);
    }
    if (offer.summonedByMentorId && !world.managers[offer.summonedByMentorId]) {
      throw new Error(`Broken summonedByMentorId "${offer.summonedByMentorId}"`);
    }
  }
}

function resolveAnyLiveMatch(state: GameState): GameState {
  let cur = state;
  let guard = 0;
  while (cur.activeLiveMatch && guard < 12) {
    guard += 1;
    if (cur.activeLiveMatch.pendingPreMatchDilemma) {
      cur = handlePreMatchMedicalDecision(cur, 'bench').state;
      continue;
    }
    if (!cur.activeLiveMatch.finished) {
      cur = skipRestOfLiveMatch(cur).state;
      continue;
    }
    cur = finalizeCompletedLiveMatch(cur).state;
  }
  return cur;
}

function pickTransferOffer(state: GameState): TransferOffer | null {
  if (state.pendingOffers.length === 0) return null;
  const curClubId = getRegisteredClubId(state.player);
  const curClub = curClubId ? state.world.clubs[curClubId] : undefined;
  const curRep = curClub?.reputation ?? 60;
  const isFree = Boolean(state.player.isFreeAgent);

  // Encourage at least one realistic transfer during the early years so
  // formerClubIds / reunion / academy letter / reception chains emerge naturally.
  const hasTransferred = (state.player.formerClubIds?.length ?? 0) >= 2;
  const sorted = [...state.pendingOffers].sort((a, b) => {
    const repA = state.world.clubs[a.clubId]?.reputation ?? 50;
    const repB = state.world.clubs[b.clubId]?.reputation ?? 50;
    return repB - repA || b.initialTerms.weeklyWageGross - a.initialTerms.weeklyWageGross;
  });

  const best = sorted[0];
  const bestRep = state.world.clubs[best.clubId]?.reputation ?? 50;
  if (isFree) return best;
  if (bestRep >= curRep + 4) return best;
  if (!hasTransferred && bestRep >= curRep - 3 && state.player.age >= 20) return best;
  return null;
}

function handleOffers(state: GameState): GameState {
  let cur = state;
  if (cur.activeNegotiation) {
    const res = acceptNegotiationDeal(cur);
    cur = res.success ? res.state : walkAwayNegotiationDeal(cur).state;
  }

  const target = pickTransferOffer(cur);
  if (target) {
    const opened = openOfferNegotiation(cur, target.id);
    if (opened.state.activeNegotiation) {
      const accepted = acceptNegotiationDeal(opened.state);
      cur = accepted.success ? accepted.state : walkAwayNegotiationDeal(opened.state).state;
    }
  }

  // Reject any leftover pending offers so smartAdvance isn't blocked.
  const remainingIds = cur.pendingOffers.map((o) => o.id);
  for (const id of remainingIds) {
    cur = rejectOffer(cur, id);
  }
  return cur;
}

function handleRenewalIfNeeded(state: GameState): GameState {
  let cur = state;
  if (cur.player.isFreeAgent || cur.player.preSignedContract) return cur;
  if (cur.player.contract.endSeason - cur.season <= 2) {
    const opened = openRenewalNegotiation(cur);
    if (opened.state.activeNegotiation) {
      const accepted = acceptNegotiationDeal(opened.state);
      cur = accepted.success ? accepted.state : walkAwayNegotiationDeal(opened.state).state;
    }
  }
  return cur;
}

function maybeTriggerNaturalCausalEvent(state: GameState): { state: GameState; fired: string | null } {
  if (state.pendingEvent || state.activeLiveMatch || state.pendingSeasonSummary) {
    return { state, fired: null };
  }
  for (const tpl of CAUSAL_EVENT_TEMPLATES) {
    // Only invoke templates whose REAL engine condition is genuinely satisfied.
    if (!tpl.condition(state)) continue;
    const rng = new SeededRNG(state.prngState);
    const ev = tpl.build(state, rng);
    state.pendingEvent = ev;
    const chosenId = ev.choices[0].id;
    const res = resolveStoryEventChoice(state, chosenId, rng);
    state.prngState = rng.getState();
    if (res?.succeeded) {
      return { state, fired: tpl.id };
    }
  }
  return { state, fired: null };
}

function simulateCareerToMidPeak(seed: string): GameState {
  const draft = createInitialCreationDraft('modern', 2025, seed);
  draft.name = '林致远';
  draft.nationality = 'ENG';
  draft.position = 'ST';

  const offers = draft.generatedProfile?.academyOffers ?? [];
  if (offers.length === 0) {
    throw new Error(`Seed ${seed} produced no academy offers`);
  }
  const startClubId = offers[0].clubId;
  let state = createGameStateFromDraft(draft, startClubId);
  state = applyPacingPreset(state, 'balanced');
  state = setTrainingPlan(state, 'shooting', 'standard');

  const MAX_ITERATIONS = 600;
  let iterations = 0;

  // Target age 24-25 with >= 5 completed seasons
  while (iterations < MAX_ITERATIONS) {
    iterations += 1;

    // Stop advancing once we hit target window and have satisfied key prerequisites
    const storyEchoes = (state.causalEchoes ?? []).filter(
      (e) => e.chainId !== 'causal_mentor_becomes_manager',
    );
    const managerEchoes = (state.causalEchoes ?? []).filter(
      (e) => e.chainId === 'causal_mentor_becomes_manager',
    );
    const hasPromotedMentor = state.relationships.some(
      (r) => r.type === 'mentor' && Boolean(r.retiredToManagerId),
    );

    if (
      state.player.age >= 24 &&
      state.player.age <= 26 &&
      state.seasonHistory.length >= 4 &&
      storyEchoes.length >= 1 &&
      managerEchoes.length >= 1 &&
      hasPromotedMentor &&
      !state.pendingSeasonSummary &&
      !state.pendingEvent &&
      !state.activeLiveMatch &&
      !state.player.isFreeAgent
    ) {
      break;
    }

    if (state.player.age >= 26 && !state.player.isFreeAgent && state.seasonHistory.length >= 5) {
      break;
    }
    if (state.player.age >= 27) {
      break;
    }

    // Clear blockers cleanly using real engine APIs
    if (state.activeLiveMatch) {
      state = resolveAnyLiveMatch(state);
      continue;
    }

    if (state.pendingEvent) {
      const choiceId = state.pendingEvent.choices[0].id;
      state = resolvePendingStoryEvent(state, choiceId).state;
      continue;
    }

    if (state.pendingSeasonSummary) {
      // Naturally promote any retiring mentors >= 36 before rolling over
      promoteRetiringMentorsToManagers(state);
      state = acknowledgeSeasonSummary(state);
      state = handleRenewalIfNeeded(state);
      // Naturally build mentor relationship after rollover
      if (state.relationships.some((r) => r.type === 'mentor' && !r.retiredToManagerId)) {
        state = performLockerRoomInteraction(state, 'mentor_session').state;
      }
      continue;
    }

    if (state.pendingOffers.length > 0 || state.activeNegotiation) {
      state = handleOffers(state);
    }

    // Periodically talk to manager / mentor to build realistic locker-room depth
    if (state.week % 6 === 0 && !state.player.isFreeAgent) {
      state = performLockerRoomInteraction(state, 'talk_manager').state;
    }
    if (state.week % 5 === 2 && !state.player.isFreeAgent) {
      const mentorRes = performLockerRoomInteraction(state, 'mentor_session');
      if (mentorRes.success) state = mentorRes.state;
    }

    // Try triggering any naturally eligible causal story event (condition === true)
    if (storyEchoes.length < 2 && state.seasonHistory.length >= 2) {
      const causalCheck = maybeTriggerNaturalCausalEvent(state);
      if (causalCheck.fired) {
        state = causalCheck.state;
      }
    }

    // Check natural mentor-to-manager promotion once eligible
    promoteRetiringMentorsToManagers(state);

    const adv = smartAdvance(state, 12);
    state = adv.state;

    if (adv.stopReason === 'key_match') {
      state = resolveAnyLiveMatch(state);
    } else if (adv.stopReason === 'story_event' && state.pendingEvent) {
      const choiceId = state.pendingEvent.choices[0].id;
      state = resolvePendingStoryEvent(state, choiceId).state;
    } else if (adv.stopReason === 'transfer_offer') {
      state = handleOffers(state);
    } else if (adv.stopReason === 'contract_warning') {
      state = handleRenewalIfNeeded(state);
    } else if (adv.stopReason === 'season_end' && state.pendingSeasonSummary) {
      promoteRetiringMentorsToManagers(state);
      state = acknowledgeSeasonSummary(state);
    }
  }

  // Ensure any remaining modals are cleared
  state = resolveAnyLiveMatch(state);
  if (state.pendingEvent) {
    state = resolvePendingStoryEvent(state, state.pendingEvent.choices[0].id).state;
  }
  if (state.pendingSeasonSummary) {
    promoteRetiringMentorsToManagers(state);
    state = acknowledgeSeasonSummary(state);
  }
  promoteRetiringMentorsToManagers(state);

  // One more pass to see if a real causal story event is now eligible
  const finalStoryEchoes = (state.causalEchoes ?? []).filter(
    (e) => e.chainId !== 'causal_mentor_becomes_manager',
  );
  if (finalStoryEchoes.length === 0) {
    state = maybeTriggerNaturalCausalEvent(state).state;
  }

  // Advance cleanly to the doorstep of an upcoming key match (without finishing it!)
  // so testers importing this save immediately hit tactical clues & post-match debrief.
  let keySeekGuard = 0;
  while (keySeekGuard < 40) {
    keySeekGuard += 1;
    const hasPendingKeyMatch = state.fixtures.some(
      (f) =>
        !f.played &&
        f.week === state.week &&
        f.isKeyMatch &&
        f.matchContext?.scope !== 'international',
    );
    if (
      hasPendingKeyMatch &&
      !state.activeLiveMatch &&
      !state.pendingEvent &&
      !state.pendingSeasonSummary &&
      !state.player.medical.activeInjury &&
      !state.player.isFreeAgent
    ) {
      break;
    }

    if (state.activeLiveMatch) {
      // Stop right here if it's a key match that hasn't finished yet!
      if (!state.activeLiveMatch.finished) {
        if (state.activeLiveMatch.pendingPreMatchDilemma) {
          state = handlePreMatchMedicalDecision(state, 'bench').state;
        }
        break;
      }
      state = finalizeCompletedLiveMatch(state).state;
      continue;
    }
    if (state.pendingEvent) {
      state = resolvePendingStoryEvent(state, state.pendingEvent.choices[0].id).state;
      continue;
    }
    if (state.pendingSeasonSummary) {
      promoteRetiringMentorsToManagers(state);
      state = acknowledgeSeasonSummary(state);
      state = handleRenewalIfNeeded(state);
      continue;
    }
    if (state.pendingOffers.length > 0) {
      state = handleOffers(state);
    }

    const step = advanceOneWeek(state);
    state = step.state;
    if (step.stopReason === 'key_match' && !state.player.isFreeAgent) {
      // Stopped at the key match — ideal showcase state!
      if (state.activeLiveMatch?.pendingPreMatchDilemma) {
        state = handlePreMatchMedicalDecision(state, 'bench').state;
      }
      break;
    }
  }

  // Clear any residual pending offers only if free agent is not needed
  if (state.pendingOffers.length > 2) {
    for (const o of state.pendingOffers.slice(2)) {
      state = rejectOffer(state, o.id);
    }
  }

  // Clear pendingEvent if it happened to stop on same tick as activeLiveMatch
  if (state.activeLiveMatch && state.pendingEvent) {
    state = resolvePendingStoryEvent(state, state.pendingEvent.choices[0].id).state;
  }

  return state;
}

function scoreCandidate(state: GameState): number {
  const storyEchoes = (state.causalEchoes ?? []).filter(
    (e) => e.chainId !== 'causal_mentor_becomes_manager',
  );
  const managerEchoes = (state.causalEchoes ?? []).filter(
    (e) => e.chainId === 'causal_mentor_becomes_manager',
  );
  const hasPromotedMentor = state.relationships.some(
    (r) => r.type === 'mentor' && Boolean(r.retiredToManagerId),
  );
  const allEchoesPostStart = (state.causalEchoes ?? []).every(
    (e) => e.sourceSeason >= state.world.eraStartYear,
  );
  const hasUpcomingKeyMatch =
    Boolean(state.activeLiveMatch && !state.activeLiveMatch.finished) ||
    state.fixtures.some((f) => !f.played && f.week === state.week && f.isKeyMatch);

  let score = 0;
  if (state.player.age >= 24 && state.player.age <= 26) score += 100;
  if (state.seasonHistory.length >= 4 && state.seasonHistory.length <= 8) score += 80;
  if (storyEchoes.length >= 1) score += 200;
  if (storyEchoes.length >= 2) score += 40;
  if (allEchoesPostStart && storyEchoes.length >= 1) score += 120;
  if (managerEchoes.length >= 1 && hasPromotedMentor) score += 200;
  if (hasUpcomingKeyMatch) score += 150;
  if (!state.player.isFreeAgent) score += 40;
  if (!state.player.medical.activeInjury) score += 30;
  if (state.trophies.length > 0) score += 25;
  if (state.player.traits.length > 0) score += 15;
  if (state.player.nationalTeamCaps > 0) score += 15;
  if ((state.player.formerClubIds?.length ?? 0) >= 2) score += 20;
  return score;
}

function main(): void {
  let bestState: GameState | null = null;
  let bestSeed = '';
  let bestScore = -1;

  for (const seed of CANDIDATE_SEEDS) {
    const candidate = simulateCareerToMidPeak(seed);
    const score = scoreCandidate(candidate);
    const storyEchoes = (candidate.causalEchoes ?? []).filter(
      (e) => e.chainId !== 'causal_mentor_becomes_manager',
    ).length;
    const managerEchoes = (candidate.causalEchoes ?? []).filter(
      (e) => e.chainId === 'causal_mentor_becomes_manager',
    ).length;
    const hasKey =
      Boolean(candidate.activeLiveMatch && !candidate.activeLiveMatch.finished) ||
      candidate.fixtures.some((f) => !f.played && f.week === candidate.week && f.isKeyMatch);

    const regId = getRegisteredClubId(candidate.player);
    console.log(
      `[seed=${seed}] score=${score} age=${candidate.player.age} seasons=${candidate.seasonHistory.length} ` +
        `club=${regId ? (candidate.world.clubs[regId]?.name ?? 'FREE') : 'FREE'} ` +
        `ovr=${candidate.player.ovr} storyEchoes=${storyEchoes} mgrEchoes=${managerEchoes} ` +
        `trophies=${candidate.trophies.length} keyMatchReady=${hasKey} ` +
        `liveActive=${Boolean(candidate.activeLiveMatch)}`,
    );

    if (score > bestScore) {
      bestScore = score;
      bestState = candidate;
      bestSeed = seed;
    }

    // Early exit once we hit an ideal showcase state
    if (
      candidate.player.age >= 24 &&
      candidate.player.age <= 26 &&
      candidate.seasonHistory.length >= 4 &&
      storyEchoes >= 1 &&
      managerEchoes >= 1 &&
      hasKey &&
      !candidate.player.isFreeAgent &&
      !candidate.player.medical.activeInjury
    ) {
      break;
    }
  }

  if (!bestState) {
    throw new Error('Failed to generate any candidate mid-career save.');
  }

  console.log(`\nSelected best seed: ${bestSeed} (score=${bestScore})`);

  // Verify ALL hard requirements on the selected state
  const storyEchoes = (bestState.causalEchoes ?? []).filter(
    (e) => e.chainId !== 'causal_mentor_becomes_manager',
  );
  const managerEchoes = (bestState.causalEchoes ?? []).filter(
    (e) => e.chainId === 'causal_mentor_becomes_manager',
  );
  const promotedMentors = bestState.relationships.filter(
    (r) => r.type === 'mentor' && Boolean(r.retiredToManagerId),
  );
  const hasUpcomingKeyMatch =
    Boolean(bestState.activeLiveMatch && !bestState.activeLiveMatch.finished) ||
    bestState.fixtures.some((f) => !f.played && f.week === bestState.week && f.isKeyMatch);

  if (bestState.player.age < 23 || bestState.player.age > 27) {
    throw new Error(`Player age out of target range: ${bestState.player.age}`);
  }
  if (bestState.seasonHistory.length < 4) {
    throw new Error(`Season history too short: ${bestState.seasonHistory.length}`);
  }
  if (storyEchoes.length < 1) {
    throw new Error('Missing at least 1 resolved cross-season causal story echo.');
  }
  if (managerEchoes.length < 1 || promotedMentors.length < 1) {
    throw new Error('Missing at least 1 retired-to-manager mentor promotion.');
  }
  if (!hasUpcomingKeyMatch) {
    throw new Error('Missing an upcoming key match at current week.');
  }

  // Verification (d): zero NaN/Infinity on in-memory state & zero broken references
  assertNoInvalidJsonTokens(bestState, 'root', false);
  assertValidReferences(bestState);

  // Verification (a): exportSaveToJson produces valid compact JSON string
  const json = exportSaveToJson(bestState);
  if (json.includes('\n')) {
    throw new Error('Exported JSON is not compact (contains newlines).');
  }
  const byteSize = Buffer.byteLength(json, 'utf8');
  if (byteSize >= MAX_FILE_BYTES) {
    throw new Error(`Exported JSON too large: ${byteSize} bytes >= ${MAX_FILE_BYTES} bytes`);
  }

  // Re-parse raw JSON and strictly verify zero NaN/Infinity/undefined anywhere
  const parsed = JSON.parse(json) as Record<string, unknown>;
  assertNoInvalidJsonTokens(parsed, 'json', true);

  // Verification (b): importSaveFromJson succeeds with zero errors
  const imported = importSaveFromJson(json);
  assertValidReferences(imported);

  // Verification (c): advanceOneWeek(imported) executes cleanly with zero errors
  const afterAdvance = advanceOneWeek(imported);
  assertNoInvalidJsonTokens(afterAdvance.state, 'afterAdvance', false);
  assertValidReferences(afterAdvance.state);

  // Write output file
  writeFileSync(OUTPUT_PATH, json, 'utf8');

  const regIdFinal = getRegisteredClubId(imported.player);
  const regClub = regIdFinal ? imported.world.clubs[regIdFinal] : undefined;
  console.log('\n=== VERIFICATION SUMMARY ===');
  console.log(`Output file          : ${OUTPUT_PATH}`);
  console.log(`File size            : ${(byteSize / 1024).toFixed(1)} KB (${byteSize} bytes)`);
  console.log(`Compact JSON         : PASS (no newlines)`);
  console.log(`importSaveFromJson   : PASS`);
  console.log(`advanceOneWeek       : PASS (stopReason=${afterAdvance.stopReason ?? 'none'}, week=${afterAdvance.state.week})`);
  console.log(`Refs & NaN check     : PASS`);
  console.log(`Player               : ${imported.player.name} (${imported.player.nationality}, ${imported.player.position}, age ${imported.player.age}, OVR ${imported.player.ovr})`);
  console.log(`Club                 : ${regClub?.name ?? 'FREE'} (season ${imported.season}, week ${imported.week})`);
  console.log(`Season history       : ${imported.seasonHistory.length} seasons`);
  console.log(`Former clubs         : ${(imported.player.formerClubIds ?? []).map((id) => imported.world.clubs[id]?.name ?? id).join(', ')}`);
  console.log(`Trophies             : ${imported.trophies.length}`);
  console.log(`Traits               : ${imported.player.traits.map((t) => `${t.id}(S${t.stage})`).join(', ') || 'none'}`);
  console.log(`National team        : ${imported.player.nationalTeamCaps} caps, ${imported.player.nationalTeamGoals} goals`);
  console.log(`Causal echoes (${imported.causalEchoes?.length ?? 0}):`);
  for (const e of imported.causalEchoes ?? []) {
    console.log(`  - [${e.chainId}] ${e.title} (S${e.sourceSeason}->S${e.triggeredSeason} W${e.triggeredWeek})`);
  }
  console.log(`Promoted mentors (${promotedMentors.length}):`);
  for (const m of promotedMentors) {
    const mgr = imported.world.managers[m.retiredToManagerId!];
    console.log(`  - ${m.name} (age ${m.age}) -> ManagerEntity ${mgr.id} (${mgr.tacticalStyle}, club=${mgr.currentClubId ?? 'free'})`);
  }
  const upcomingFx = imported.fixtures.find((f) => !f.played && f.week === imported.week && f.isKeyMatch);
  console.log(`Active live match    : ${imported.activeLiveMatch ? `${imported.activeLiveMatch.fixture.opponentName} (min ${imported.activeLiveMatch.minute})` : 'none'}`);
  console.log(`Upcoming key match   : ${upcomingFx ? `${upcomingFx.competitionName} vs ${upcomingFx.opponentName} (W${upcomingFx.week})` : 'none'}`);
}

main();
