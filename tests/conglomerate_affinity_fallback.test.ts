import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  acquireTargetCompany,
  advanceOneStep,
  applyActionAffinity,
  BUSINESS_ORDER,
  buildFabLine,
  createNewGameState,
  createPlayerCoin,
  declineAcquisitionOffers,
  designCustomComponentBlueprint,
  evaluateAcquisitionPreference,
  executeSpotBuy,
  formatAcquisitionsReport,
  generateAcquisitionBoard,
  getOwnedBusinessIds,
  MIN_MEANINGFUL_AFFINITY_SCORE,
  PASSIVE_CATEGORY_CAP,
  queueFabProduction,
  recordAffinitySignals,
  recordMeaningfulActionAffinity,
  recordStepPassiveAffinity,
  refreshAcquisitionMarket,
  resolvePendingEvent,
  runPrototypeTest,
  sellCustomAsicsWholesale,
} from '../src/engine/simulation';
import { formatTargetDueDiligence } from '../src/engine/acquisitions';
import { launchShellCoin } from '../src/engine/underground';
import { createScenarioState } from '../src/engine/scenarios';
import {
  hydrateSavedState,
  serializeSaveEnvelope,
  validateAndParseImportedSave,
} from '../src/engine/saveSystem';
import type { BusinessId, GameState } from '../src/types/game';

function stepUntil(state: GameState, targetStep: number): GameState {
  let cur = state;
  while (cur.stepCount < targetStep) {
    if (cur.pendingEvent) {
      cur = resolvePendingEvent(cur, cur.pendingEvent.options[0].key).nextState;
    } else {
      cur = advanceOneStep(cur).nextState;
    }
  }
  return cur;
}

describe('Phase 10+ — Affinity Balancing, Neutral Acquisition Fallback & Save Migration', () => {
  // ── AFFINITY TESTS (1-8) ─────────────────────────────────────────────────────

  it('A1. Meaningful actions provide substantially more affinity than passive simulation steps', () => {
    // Passive path: 5 passive steps of running an analyst
    let passiveState = createNewGameState('STANDARD', false, 'AFF_A1_PASSIVE', undefined, null, 'VETERAN');
    passiveState = {
      ...passiveState,
      cash: 1_000_000,
      employees: [
        {
          id: 'emp_analyst',
          name: 'Quant',
          role: 'ANALYST',
          shift: 'DAY',
          priority: 'HASHRATE_TUNING',
          morale: 90,
          skillLevel: 1,
          experienceXp: 0,
          hiredStep: 0,
        },
      ],
    };
    passiveState = stepUntil(passiveState, 5);
    const passiveGain = passiveState.conglomerate!.affinity.scores.MARKET_INTEL;

    // Meaningful action path: launching a custom coin
    let actionState = createNewGameState('STANDARD', false, 'AFF_A1_ACTION', undefined, null, 'VETERAN');
    actionState = {
      ...actionState,
      cash: 1_000_000,
      unlockedResearch: ['res_coin_foundry', 'res_silicon_fab', 'res_wafer_lithography'],
    };
    const coinRes = createPlayerCoin(actionState, {
      symbol: 'QNTX',
      name: 'QuantX',
      algorithm: 'SHA256',
      initialLiquidityUsd: 25_000,
    });
    assert.equal(coinRes.ok, true, coinRes.summary);
    const actionGain = coinRes.nextState.conglomerate!.affinity.scores.MARKET_INTEL;

    assert.ok(
      actionGain > passiveGain * 3,
      `Meaningful action gain (${actionGain}) must substantially exceed 5 passive steps (${passiveGain})`
    );
  });

  it('A2. Passive affinity demonstrates strict diminishing returns per repeated step', () => {
    let profile = createNewGameState('STANDARD', false, 'AFF_A2').conglomerate!.affinity;

    const deltas: number[] = [];
    for (let step = 1; step <= 40; step += 1) {
      const before = profile.passiveScores?.MARKET_INTEL ?? 0;
      profile = recordStepPassiveAffinity(profile, { MARKET_INTEL: 0.5 }, step);
      const after = profile.passiveScores?.MARKET_INTEL ?? 0;
      deltas.push(after - before);
    }

    const firstDelta = deltas[0];
    const midDelta = deltas[19];
    const lateDelta = deltas[39];

    assert.ok(firstDelta > midDelta, `First passive delta (${firstDelta}) > step 20 (${midDelta})`);
    assert.ok(midDelta > lateDelta, `Step 20 delta (${midDelta}) > step 40 (${lateDelta})`);
  });

  it('A3. Passive affinity cannot accumulate indefinitely and respects PASSIVE_CATEGORY_CAP', () => {
    let profile = createNewGameState('STANDARD', false, 'AFF_A3').conglomerate!.affinity;

    for (let step = 1; step <= 800; step += 1) {
      profile = recordStepPassiveAffinity(
        profile,
        {
          MINING: 0.6,
          MARKET_INTEL: 0.6,
          HARDWARE_ENG: 0.6,
          MANUFACTURING: 0.6,
          MINING_SERVICES: 0.6,
          UNDERGROUND: 0.6,
        },
        step
      );
    }

    for (const id of BUSINESS_ORDER) {
      const pScore = profile.passiveScores?.[id] ?? 0;
      assert.ok(
        pScore <= PASSIVE_CATEGORY_CAP + 0.001,
        `${id} passive score (${pScore}) exceeded PASSIVE_CATEGORY_CAP (${PASSIVE_CATEGORY_CAP})`
      );
      assert.ok(
        profile.scores[id] <= PASSIVE_CATEGORY_CAP + 0.001,
        `Pure passive total score (${profile.scores[id]}) must remain capped`
      );
    }
  });

  it('A4. Different business-focused playstyles produce distinct affinity rankings', () => {
    // Playstyle 1: Hardware Engineering & Manufacturing
    let hwState = createNewGameState('STANDARD', false, 'AFF_A4_HW', undefined, null, 'VETERAN');
    hwState = {
      ...hwState,
      facilityId: 'fac_warehouse',
      cash: 5_000_000,
      unlockedResearch: ['res_silicon_fab', 'res_wafer_lithography'],
    };
    const fabRes = buildFabLine(hwState);
    assert.equal(fabRes.ok, true, fabRes.summary);
    hwState = fabRes.nextState;
    const bpRes = designCustomComponentBlueprint(hwState, {
      name: 'Helios X1',
      partCategory: 'compute',
      architecture: 'ASIC_BLADE',
      processNode: '5nm',
      focus: 'SHA256',
      profile: 'EFF',
    });
    assert.equal(bpRes.ok, true, bpRes.summary);
    hwState = bpRes.nextState;
    const testRes = runPrototypeTest(hwState, 0, 'PASSED');
    assert.equal(testRes.ok, true, testRes.summary);
    hwState = testRes.nextState;

    const hwTop = evaluateAcquisitionPreference(hwState.conglomerate!.affinity, {
      excludeIds: ['MINING'],
      runSeed: hwState.runSeed,
      step: hwState.stepCount,
    }).orderedCandidates[0]?.businessId;
    assert.ok(
      hwTop === 'HARDWARE_ENG' || hwTop === 'MANUFACTURING',
      `HW/Fab playstyle ranked ${hwTop} #1 instead of HARDWARE_ENG/MANUFACTURING`
    );

    // Playstyle 2: Underground focus
    let ugState = createNewGameState('STANDARD', false, 'AFF_A4_UG', undefined, null, 'VETERAN');
    ugState = { ...ugState, cash: 5_000_000 };
    const shellRes = launchShellCoin(ugState, 'SHDW', 'Shadow Rug');
    assert.equal(shellRes.ok, true, shellRes.ok ? shellRes.summary : shellRes.reason);
    if (!shellRes.ok) return;
    ugState = shellRes.nextState;
    const ugTop = evaluateAcquisitionPreference(ugState.conglomerate!.affinity, {
      excludeIds: ['MINING'],
      runSeed: ugState.runSeed,
      step: ugState.stepCount,
    }).orderedCandidates[0]?.businessId;
    assert.equal(ugTop, 'UNDERGROUND');

    // Playstyle 3: Market Intel focus
    let mktState = createNewGameState('STANDARD', false, 'AFF_A4_MKT', undefined, null, 'VETERAN');
    mktState = { ...mktState, cash: 5_000_000, unlockedResearch: ['res_coin_foundry'] };
    const mktCoin = createPlayerCoin(mktState, {
      symbol: 'ALPH',
      name: 'Alpha Desk',
      algorithm: 'SHA256',
      initialLiquidityUsd: 20_000,
    });
    assert.equal(mktCoin.ok, true, mktCoin.summary);
    mktState = mktCoin.nextState;
    const mktTop = evaluateAcquisitionPreference(mktState.conglomerate!.affinity, {
      excludeIds: ['MINING'],
      runSeed: mktState.runSeed,
      step: mktState.stepCount,
    }).orderedCandidates[0]?.businessId;
    assert.equal(mktTop, 'MARKET_INTEL');
  });

  it('A5. Diversified playstyles produce reasonably balanced scores across categories', () => {
    let state = createNewGameState('STANDARD', false, 'AFF_A5_DIV', undefined, null, 'VETERAN');
    state = applyActionAffinity(state, 'div_mkt', { MARKET_INTEL: 10 }, { oneTime: true });
    state = applyActionAffinity(state, 'div_hw', { HARDWARE_ENG: 10 }, { oneTime: true });
    state = applyActionAffinity(state, 'div_mfg', { MANUFACTURING: 10 }, { oneTime: true });
    state = applyActionAffinity(state, 'div_srv', { MINING_SERVICES: 10 }, { oneTime: true });
    state = applyActionAffinity(state, 'div_ug', { UNDERGROUND: 10 }, { oneTime: true });

    const scores = state.conglomerate!.affinity.scores;
    const values = BUSINESS_ORDER.filter((id) => id !== 'MINING').map((id) => scores[id]);
    const min = Math.min(...values);
    const max = Math.max(...values);
    assert.equal(min, 10);
    assert.equal(max, 10);
  });

  it('A6. Repeated trivial actions hit cooldown/decay gates and cannot farm unlimited affinity', () => {
    let profile = createNewGameState('STANDARD', false, 'AFF_A6').conglomerate!.affinity;

    for (let step = 1; step <= 50; step += 1) {
      profile = recordMeaningfulActionAffinity(
        profile,
        'spot_trade',
        { MARKET_INTEL: 1.5 },
        step * 5,
        { cooldownWindowSteps: 4, maxInWindow: 1, trivialDecay: true }
      );
    }

    assert.ok(
      profile.scores.MARKET_INTEL < 12,
      `Trivial spot_trade spam score (${profile.scores.MARKET_INTEL}) should decay & cap strictly < 12`
    );

    let tradeState = createNewGameState('STANDARD', false, 'AFF_A6_EXCH', undefined, null, 'VETERAN');
    tradeState = { ...tradeState, cash: 500_000 };
    for (let i = 0; i < 6; i += 1) {
      const r = executeSpotBuy(tradeState, 'BTC', 1000);
      assert.equal(r.ok, true);
      tradeState = r.nextState;
    }
    assert.ok(
      tradeState.conglomerate!.affinity.scores.MARKET_INTEL < 3,
      `Same-step exchange spam (${tradeState.conglomerate!.affinity.scores.MARKET_INTEL}) must be bounded`
    );
  });

  it('A7. Affinity split fields (actionScores, passiveScores, actionHistory) persist across save/load', () => {
    let state = createNewGameState('STANDARD', false, 'AFF_A7_SAVE', undefined, null, 'VETERAN');
    state = applyActionAffinity(state, 'contract_complete_1', { MINING_SERVICES: 12 }, { oneTime: true });
    state = {
      ...state,
      conglomerate: {
        ...state.conglomerate!,
        affinity: recordStepPassiveAffinity(state.conglomerate!.affinity, { MINING_SERVICES: 0.4, MARKET_INTEL: 0.3 }, 4),
      },
    };

    const envelopeJson = serializeSaveEnvelope(state);
    const parsed = validateAndParseImportedSave(envelopeJson);
    assert.equal(parsed.ok, true, parsed.error);
    const loaded = parsed.state!;

    assert.equal(loaded.conglomerate?.affinity.scores.MINING_SERVICES, state.conglomerate?.affinity.scores.MINING_SERVICES);
    assert.equal(loaded.conglomerate?.affinity.actionScores?.MINING_SERVICES, 12);
    assert.ok((loaded.conglomerate?.affinity.passiveScores?.MARKET_INTEL ?? 0) > 0);
    assert.equal(loaded.conglomerate?.affinity.actionHistory?.['contract_complete_1']?.totalCount, 1);
  });

  it('A8. Legacy pre-update saves migrate without resetting existing affinity scores', () => {
    const legacyState = createNewGameState('STANDARD', false, 'AFF_A8_LEGACY', undefined, null, 'VETERAN');
    const legacyRaw = JSON.parse(serializeSaveEnvelope({
      ...legacyState,
      conglomerate: {
        ...legacyState.conglomerate!,
        affinity: {
          scores: {
            MINING: 18,
            MARKET_INTEL: 42,
            HARDWARE_ENG: 11,
            MANUFACTURING: 5,
            MINING_SERVICES: 2,
            UNDERGROUND: 0,
          },
          signalCounts: {
            MINING: 6,
            MARKET_INTEL: 14,
            HARDWARE_ENG: 4,
            MANUFACTURING: 2,
            MINING_SERVICES: 1,
            UNDERGROUND: 0,
          },
          lastUpdatedStep: 50,
          dominantBusinessId: 'MARKET_INTEL',
        },
        acquisitions: {
          expansionOpportunityUnlocked: true,
          expansionOfferStep: 40,
          availableTargets: legacyState.conglomerate!.acquisitions.availableTargets,
          lastRefreshStep: 40,
          completedCount: 0,
        },
      },
    }));

    const migrated = hydrateSavedState(legacyRaw);
    assert.ok(migrated, 'Legacy V2 save must hydrate cleanly');
    assert.equal(migrated.conglomerate?.affinity.scores.MARKET_INTEL, 42);
    assert.equal(migrated.conglomerate?.affinity.actionScores?.MARKET_INTEL, 42);
    assert.equal(migrated.conglomerate?.affinity.dominantBusinessId, 'MARKET_INTEL');
    const evalPref = evaluateAcquisitionPreference(migrated.conglomerate!.affinity, {
      excludeIds: ['MINING'],
      runSeed: migrated.runSeed,
      step: migrated.stepCount,
    });
    assert.equal(evalPref.mode, 'AFFINITY');
  });

  // ── ACQUISITION TESTS (1-7) ──────────────────────────────────────────────────

  it('Q1. Player with a clear industry preference receives that industry as prioritized #1 offer', () => {
    let state = createNewGameState('STANDARD', false, 'ACQ_Q1_PREF', undefined, null, 'VETERAN');
    state = {
      ...state,
      cash: 8_000_000,
      unlockedResearch: ['res_gen5_exascale'],
      conglomerate: {
        ...state.conglomerate!,
        affinity: recordAffinitySignals(
          state.conglomerate!.affinity,
          { MINING_SERVICES: 28, HARDWARE_ENG: 6 },
          10
        ),
      },
    };

    state = stepUntil(state, 1);
    const acq = state.conglomerate!.acquisitions;
    assert.equal(acq.selectionMode, 'AFFINITY');
    assert.equal(acq.availableTargets[0].businessId, 'MINING_SERVICES');
    assert.notEqual(acq.availableTargets[0].isNeutralOffer, true);
    assert.ok(acq.availableTargets[0].affinityMatchPct > 0);
  });

  it('Q2. Player with no meaningful affinity (pure vanilla miner) receives a neutral multi-industry offer at Gen 5', () => {
    let state = createNewGameState('STANDARD', false, 'ACQ_Q2_NEUTRAL', undefined, null, 'VETERAN');
    state = {
      ...state,
      cash: 8_000_000,
      unlockedResearch: ['res_cryo_cooling', 'res_gen4_hyperhash', 'res_gen5_exascale'],
    };

    state = stepUntil(state, 5);
    const pref = evaluateAcquisitionPreference(state.conglomerate!.affinity, {
      excludeIds: ['MINING'],
      runSeed: state.runSeed,
      step: state.stepCount,
    });
    assert.equal(pref.mode, 'NEUTRAL');
    assert.ok(
      pref.topScore < MIN_MEANINGFUL_AFFINITY_SCORE,
      `Expected unowned affinity below threshold ${MIN_MEANINGFUL_AFFINITY_SCORE}, got ${pref.topScore}`
    );

    const acq = state.conglomerate!.acquisitions;
    assert.equal(acq.expansionOpportunityUnlocked, true);
    assert.equal(acq.selectionMode, 'NEUTRAL');
    assert.equal(acq.availableTargets.length, 5, 'Neutral board should present distressed choices across all 5 unowned industries');
    const uniqueBizIds = new Set(acq.availableTargets.map((t) => t.businessId));
    assert.equal(uniqueBizIds.size, 5, 'Neutral targets must come from distinct unowned industries');
    for (const t of acq.availableTargets) {
      assert.equal(t.isNeutralOffer, true);
      assert.equal(t.affinityMatchPct, 0);
      assert.equal(t.businessId !== 'MINING', true);
    }

    const report = formatAcquisitionsReport(state);
    assert.match(report, /Neutral Open Market/i);
    assert.doesNotMatch(report, /STRATEGIC FIT/);
    const dd = formatTargetDueDiligence(acq.availableTargets[0], state);
    assert.match(dd, /Neutral open-market opportunity/i);
  });

  it('Q3. Tied affinity scores are handled fairly across seeds (never biased to fixed BUSINESS_ORDER)', () => {
    const winners = new Set<BusinessId>();
    const seeds = ['TIE_ALPHA', 'TIE_BETA', 'TIE_GAMMA', 'TIE_DELTA', 'TIE_EPSILON', 'TIE_ZETA', 'TIE_ETA', 'TIE_THETA'];
    for (const seed of seeds) {
      let state = createNewGameState('STANDARD', false, seed, undefined, null, 'VETERAN');
      state = {
        ...state,
        unlockedResearch: ['res_gen5_exascale'],
        conglomerate: {
          ...state.conglomerate!,
          affinity: recordAffinitySignals(
            state.conglomerate!.affinity,
            {
              MARKET_INTEL: 20,
              HARDWARE_ENG: 20,
              MANUFACTURING: 20,
              MINING_SERVICES: 20,
              UNDERGROUND: 20,
            },
            5
          ),
        },
      };
      const evalRes = evaluateAcquisitionPreference(state.conglomerate!.affinity, {
        excludeIds: ['MINING'],
        runSeed: state.runSeed,
        step: state.stepCount,
      });
      assert.equal(evalRes.mode, 'TIE_ROTATION');
      assert.equal(evalRes.tiedLeaderIds.length, 5);
      const board = generateAcquisitionBoard(state, state.conglomerate);
      winners.add(board[0].businessId);
    }

    assert.ok(
      winners.size >= 2,
      `Tied scores across ${seeds.length} distinct seeds should pick multiple different industries, got only [${[...winners].join(', ')}]`
    );
  });

  it('Q4. Already-owned businesses (ACTIVE or RECOVERING) are excluded from prioritized and neutral boards', () => {
    let state = createNewGameState('STANDARD', false, 'ACQ_Q4_EXCLUDE', undefined, null, 'VETERAN');
    state = {
      ...state,
      cash: 20_000_000,
      unlockedResearch: ['res_gen5_exascale'],
    };
    state = stepUntil(state, 1);

    const firstTarget = state.conglomerate!.acquisitions.availableTargets[0].businessId;
    const buy1 = acquireTargetCompany(state, firstTarget);
    assert.equal(buy1.ok, true);
    state = buy1.nextState;

    const refreshed = refreshAcquisitionMarket(state).nextState;
    const listedBiz = refreshed.conglomerate!.acquisitions.availableTargets.map((t) => t.businessId);
    assert.equal(listedBiz.includes('MINING'), false, 'MINING must never appear on board');
    assert.equal(listedBiz.includes(firstTarget), false, 'Owned RECOVERING business must be excluded');
  });

  it('Q5. Declining offers does not permanently lock the player out and works in Sandbox & Career', () => {
    let career = createNewGameState('STANDARD', false, 'ACQ_Q5_DECLINE', undefined, null, 'VETERAN');
    career = { ...career, cash: 8_000_000, unlockedResearch: ['res_gen5_exascale'] };
    career = stepUntil(career, 1);
    assert.ok(career.conglomerate!.acquisitions.availableTargets.length > 0);

    const declined = declineAcquisitionOffers(career);
    assert.equal(declined.ok, true, declined.summary);
    career = declined.nextState;
    assert.equal(career.conglomerate!.acquisitions.availableTargets.length, 0);
    assert.equal(getOwnedBusinessIds(career).length, 1, 'Declining should not auto-assign any business');

    const cooldownUntil = career.conglomerate!.acquisitions.declinedUntilStep ?? 0;
    assert.ok(cooldownUntil > career.stepCount);

    career = stepUntil(career, cooldownUntil);
    assert.ok(
      career.conglomerate!.acquisitions.availableTargets.length > 0,
      'Offers must reopen once decline cooldown passes'
    );

    career = declineAcquisitionOffers(career).nextState;
    assert.equal(career.conglomerate!.acquisitions.availableTargets.length, 0);
    const refreshed = refreshAcquisitionMarket(career);
    assert.equal(refreshed.ok, true);
    assert.ok(refreshed.nextState.conglomerate!.acquisitions.availableTargets.length > 0);

    const sandboxGen5 = createScenarioState('GEN5');
    assert.equal(sandboxGen5.conglomerate?.acquisitions.selectionMode, 'NEUTRAL');
    const sbDecline = declineAcquisitionOffers(sandboxGen5);
    assert.equal(sbDecline.ok, true);
    assert.equal(sbDecline.nextState.conglomerate?.acquisitions.availableTargets.length, 0);
  });

  it('Q6. Acquisition refreshes and expirations continue working normally', () => {
    let state = createNewGameState('STANDARD', false, 'ACQ_Q6_REFRESH', undefined, null, 'VETERAN');
    state = { ...state, cash: 10_000_000, unlockedResearch: ['res_gen5_exascale'] };
    state = stepUntil(state, 1);

    const initialFirstId = state.conglomerate!.acquisitions.availableTargets[0].id;
    const initialRefreshStep = state.conglomerate!.acquisitions.lastRefreshStep;
    state = stepUntil(state, 28);
    assert.ok(
      state.conglomerate!.acquisitions.lastRefreshStep > initialRefreshStep,
      'Board should auto-replenish after listing expiration'
    );
    assert.ok(
      state.conglomerate!.acquisitions.availableTargets.length >= 2,
      'Expired board should automatically replenish'
    );
    assert.notEqual(
      state.conglomerate!.acquisitions.availableTargets[0].id,
      initialFirstId,
      'Replenished board should produce new targets'
    );

    const manual = refreshAcquisitionMarket(state);
    assert.equal(manual.ok, true);
    assert.ok(manual.nextState.conglomerate!.acquisitions.availableTargets.length >= 2);
  });

  it('Q7. Identical seeds and states produce identical acquisition boards', () => {
    const buildState = () => {
      let s = createNewGameState('STANDARD', false, 'ACQ_Q7_DETERMINISTIC', undefined, null, 'VETERAN');
      s = {
        ...s,
        cash: 8_000_000,
        unlockedResearch: ['res_gen5_exascale'],
        conglomerate: {
          ...s.conglomerate!,
          affinity: recordAffinitySignals(
            s.conglomerate!.affinity,
            { HARDWARE_ENG: 18, MANUFACTURING: 18 },
            3
          ),
        },
      };
      return stepUntil(s, 3);
    };

    const runA = buildState();
    const runB = buildState();

    assert.deepEqual(
      runA.conglomerate?.acquisitions.availableTargets,
      runB.conglomerate?.acquisitions.availableTargets
    );
    assert.equal(
      runA.conglomerate?.acquisitions.selectionMode,
      runB.conglomerate?.acquisitions.selectionMode
    );
  });

  // ── MANUFACTURING END-TO-END AFFINITY SANITY ────────────────────────────────

  it('Manufacturing fab batch queue & wholesale order accumulate MANUFACTURING affinity properly', () => {
    let state = createNewGameState('STANDARD', false, 'AFF_MFG_FLOW', undefined, null, 'VETERAN');
    state = {
      ...state,
      facilityId: 'fac_warehouse',
      cash: 8_000_000,
      unlockedResearch: ['res_silicon_fab', 'res_wafer_lithography'],
    };
    state = buildFabLine(state).nextState;
    state = designCustomComponentBlueprint(state, {
      name: 'Titan Miner',
      partCategory: 'compute',
      architecture: 'ASIC_BLADE',
      processNode: '5nm',
      focus: 'SHA256',
      profile: 'PERF',
    }).nextState;
    state = runPrototypeTest(state, 0, 'PASSED').nextState;
    state = queueFabProduction(state, 0, 4).nextState;
    state = stepUntil(state, state.stepCount + 12);

    const inv = state.fab?.inventory ?? [];
    if (inv.length > 0) {
      state = sellCustomAsicsWholesale(state, 0, inv[0].qty).nextState;
    }

    const mfgScore = state.conglomerate!.affinity.scores.MANUFACTURING;
    assert.ok(mfgScore > 20, `Full fab workflow should build strong MANUFACTURING affinity (${mfgScore})`);
  });
});
