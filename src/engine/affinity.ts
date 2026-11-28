import { RESEARCH_NODES } from '../data/catalog';
import {
  AffinityActionHistoryEntry,
  BusinessId,
  GameState,
  IndustryAffinityProfile,
} from '../types/game';
import { createSeededRng } from '../utils/rng';

export const BUSINESS_ORDER: readonly BusinessId[] = [
  'MINING',
  'MARKET_INTEL',
  'HARDWARE_ENG',
  'MANUFACTURING',
  'MINING_SERVICES',
  'UNDERGROUND',
] as const;

export const PASSIVE_CATEGORY_CAP = 24;
export const PASSIVE_HALF_SATURATION = 8;
export const MIN_MEANINGFUL_AFFINITY_SCORE = 8;
export const AFFINITY_TIE_TOLERANCE = 0.5;
const MAX_ACTION_HISTORY_ENTRIES = 64;

export interface BusinessCatalogEntry {
  id: BusinessId;
  code: string;
  name: string;
  shortName: string;
  sector: string;
  summary: string;
  keyFocus: string;
}

export const BUSINESS_CATALOG: Record<BusinessId, BusinessCatalogEntry> = {
  MINING: {
    id: 'MINING',
    code: 'B1',
    name: 'Cryptocurrency Mining',
    shortName: 'Mining',
    sector: 'Digital Hash Infrastructure',
    summary: 'Operate mining facilities, build/maintain rigs, manage power & cooling, and optimize block output.',
    keyFocus: 'Fleet scale, energy efficiency, rig engineering & profitability.',
  },
  MARKET_INTEL: {
    id: 'MARKET_INTEL',
    code: 'B2',
    name: 'Market Intelligence',
    shortName: 'Market Intel',
    sector: 'Quantitative Analytics & Data',
    summary: 'Develop forecasting models, sell market data subscriptions & prediction software, and advise internal trading.',
    keyFocus: 'Analysts, coin launches, forecasting analysis & PR/trading decisions.',
  },
  HARDWARE_ENG: {
    id: 'HARDWARE_ENG',
    code: 'B3',
    name: 'Hardware Engineering',
    shortName: 'HW Engineering',
    sector: 'Semiconductor & Systems R&D',
    summary: 'Design GPUs, ASICs, cooling and power systems, validate prototypes, and license IP externally or to Manufacturing.',
    keyFocus: 'Blueprint engineering, prototype validation, tinkering & architecture R&D.',
  },
  MANUFACTURING: {
    id: 'MANUFACTURING',
    code: 'B4',
    name: 'Manufacturing',
    shortName: 'Manufacturing',
    sector: 'Semiconductor Fabrication & Assembly',
    summary: 'Run fab lines, execute QA batches with serial genealogy, sell OEM hardware, and supply sister divisions.',
    keyFocus: 'Foundry buildouts, production batches, QA & wholesale hardware fulfillment.',
  },
  MINING_SERVICES: {
    id: 'MINING_SERVICES',
    code: 'B5',
    name: 'Mining Services',
    shortName: 'Mining Services',
    sector: 'Pools, Colocation & Compute Hosting',
    summary: 'Operate commercial mining pools, lease colocation racks, rent compute capacity, and fulfill high-uptime SLAs.',
    keyFocus: 'Commercial SLA contracts, multi-room expansion & pool/hosting infrastructure.',
  },
  UNDERGROUND: {
    id: 'UNDERGROUND',
    code: 'B6',
    name: 'Underground Operations',
    shortName: 'Underground',
    sector: 'Covert Arbitrage & Black Market',
    summary: 'Coordinate black-market procurement, shell-coin engineering, shadow hash networks, and risk shielding.',
    keyFocus: 'Covert operations, black market deals, shell launches & raids.',
  },
};

export type AffinitySignalMap = Partial<Record<BusinessId, number>>;

export interface ActionAffinityOptions {
  cooldownWindowSteps?: number;
  maxInWindow?: number;
  oneTime?: boolean;
  trivialDecay?: boolean;
}

export function createZeroBusinessRecord(initial = 0): Record<BusinessId, number> {
  return {
    MINING: initial,
    MARKET_INTEL: initial,
    HARDWARE_ENG: initial,
    MANUFACTURING: initial,
    MINING_SERVICES: initial,
    UNDERGROUND: initial,
  };
}

function sanitizeNumberRecord(
  seed?: Partial<Record<BusinessId, number>>,
  floor = false
): Record<BusinessId, number> {
  const rec = createZeroBusinessRecord(0);
  for (const id of BUSINESS_ORDER) {
    const val = seed?.[id];
    rec[id] =
      typeof val === 'number' && Number.isFinite(val) && val >= 0
        ? floor
          ? Math.floor(val)
          : val
        : 0;
  }
  return rec;
}

function sanitizeActionHistory(
  seed?: Record<string, AffinityActionHistoryEntry>
): Record<string, AffinityActionHistoryEntry> {
  if (!seed || typeof seed !== 'object') return {};
  const entries: Array<[string, AffinityActionHistoryEntry]> = [];
  for (const [key, val] of Object.entries(seed)) {
    if (!key || !val || typeof val !== 'object') continue;
    const lastStep =
      typeof val.lastStep === 'number' && Number.isFinite(val.lastStep) ? Math.max(0, Math.floor(val.lastStep)) : 0;
    const windowCount =
      typeof val.windowCount === 'number' && Number.isFinite(val.windowCount) ? Math.max(0, Math.floor(val.windowCount)) : 0;
    const totalCount =
      typeof val.totalCount === 'number' && Number.isFinite(val.totalCount) ? Math.max(0, Math.floor(val.totalCount)) : 0;
    entries.push([key, { lastStep, windowCount, totalCount }]);
  }
  if (entries.length > MAX_ACTION_HISTORY_ENTRIES) {
    entries.sort((a, b) => b[1].lastStep - a[1].lastStep);
    entries.length = MAX_ACTION_HISTORY_ENTRIES;
  }
  return Object.fromEntries(entries);
}

export function computeDominantAffinity(scores: Record<BusinessId, number>): BusinessId {
  let bestId: BusinessId = 'MINING';
  let bestScore = -Infinity;
  for (const id of BUSINESS_ORDER) {
    const score = scores[id] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}

export function buildDefaultAffinityProfile(
  seed?: Partial<IndustryAffinityProfile>
): IndustryAffinityProfile {
  const scores = sanitizeNumberRecord(seed?.scores, false);
  const signalCounts = sanitizeNumberRecord(seed?.signalCounts, true);

  // Preserve pre-update saves transparently: if actionScores isn't present yet,
  // carry legacy scores into actionScores so existing specialization isn't zeroed or lost.
  const actionScores = seed?.actionScores
    ? sanitizeNumberRecord(seed.actionScores, false)
    : { ...scores };
  const passiveScores = seed?.passiveScores
    ? sanitizeNumberRecord(seed.passiveScores, false)
    : createZeroBusinessRecord(0);
  const passiveSignalCounts = seed?.passiveSignalCounts
    ? sanitizeNumberRecord(seed.passiveSignalCounts, true)
    : createZeroBusinessRecord(0);
  const actionHistory = sanitizeActionHistory(seed?.actionHistory);

  return {
    scores,
    signalCounts,
    lastUpdatedStep:
      typeof seed?.lastUpdatedStep === 'number' && Number.isFinite(seed.lastUpdatedStep)
        ? seed.lastUpdatedStep
        : 0,
    dominantBusinessId: computeDominantAffinity(scores),
    actionScores,
    passiveScores,
    passiveSignalCounts,
    actionHistory,
  };
}

/**
 * Computes smooth diminishing returns for ongoing passive signals, enforced against a hard per-category cap.
 */
export function attenuatePassiveDelta(currentPassiveScore: number, rawDelta: number): number {
  if (!Number.isFinite(rawDelta) || rawDelta <= 0) return 0;
  const cur = Math.max(0, currentPassiveScore);
  if (cur >= PASSIVE_CATEGORY_CAP) return 0;
  const diminishingMult = 1 / (1 + Math.pow(cur / PASSIVE_HALF_SATURATION, 1.4));
  const scaled = rawDelta * diminishingMult;
  const clamped = Math.min(PASSIVE_CATEGORY_CAP - cur, scaled);
  const rounded = Number(clamped.toFixed(3));
  return rounded >= 0.001 ? rounded : 0;
}

/**
 * Applies step-level passive participation signals with diminishing returns and hard ceiling.
 * Leaves action scores untouched and never consumes simulation RNG.
 */
export function recordStepPassiveAffinity(
  profile: IndustryAffinityProfile,
  deltas: AffinitySignalMap,
  stepCount: number
): IndustryAffinityProfile {
  const normalized = buildDefaultAffinityProfile(profile);
  const nextScores = { ...normalized.scores };
  const nextCounts = { ...normalized.signalCounts };
  const nextPassive = { ...(normalized.passiveScores ?? createZeroBusinessRecord(0)) };
  const nextPassiveCounts = { ...(normalized.passiveSignalCounts ?? createZeroBusinessRecord(0)) };
  let changed = false;

  for (const id of BUSINESS_ORDER) {
    const rawDelta = deltas[id];
    if (typeof rawDelta === 'number' && Number.isFinite(rawDelta) && rawDelta > 0) {
      const attenuated = attenuatePassiveDelta(nextPassive[id] ?? 0, rawDelta);
      if (attenuated > 0) {
        nextPassive[id] = Number(((nextPassive[id] ?? 0) + attenuated).toFixed(3));
        nextScores[id] = Number(((nextScores[id] ?? 0) + attenuated).toFixed(3));
        nextPassiveCounts[id] = (nextPassiveCounts[id] ?? 0) + 1;
        nextCounts[id] = (nextCounts[id] ?? 0) + 1;
        changed = true;
      }
    }
  }

  if (!changed) {
    return normalized === profile ? profile : normalized;
  }

  return {
    ...normalized,
    scores: nextScores,
    signalCounts: nextCounts,
    passiveScores: nextPassive,
    passiveSignalCounts: nextPassiveCounts,
    lastUpdatedStep: stepCount,
    dominantBusinessId: computeDominantAffinity(nextScores),
  };
}

/**
 * Direct behavioral delta helper (treated as action-grade affinity).
 * Preserved for deterministic test/scenario seeding and explicit adjustments.
 */
export function recordAffinitySignals(
  profile: IndustryAffinityProfile,
  deltas: AffinitySignalMap,
  stepCount: number
): IndustryAffinityProfile {
  const normalized = buildDefaultAffinityProfile(profile);
  const nextScores = { ...normalized.scores };
  const nextActionScores = { ...(normalized.actionScores ?? normalized.scores) };
  const nextCounts = { ...normalized.signalCounts };
  let changed = false;

  for (const id of BUSINESS_ORDER) {
    const delta = deltas[id];
    if (typeof delta === 'number' && Number.isFinite(delta) && delta > 0) {
      nextActionScores[id] = Number(((nextActionScores[id] ?? 0) + delta).toFixed(3));
      nextScores[id] = Number(((nextScores[id] ?? 0) + delta).toFixed(3));
      nextCounts[id] = (nextCounts[id] ?? 0) + 1;
      changed = true;
    }
  }

  if (!changed) {
    return profile;
  }

  return {
    ...normalized,
    scores: nextScores,
    actionScores: nextActionScores,
    signalCounts: nextCounts,
    lastUpdatedStep: stepCount,
    dominantBusinessId: computeDominantAffinity(nextScores),
  };
}

/**
 * Records affinity from meaningful player actions with cooldown-window gating and
 * diminishing returns on repeated trivial actions so exploits cannot farm dominance.
 */
export function recordMeaningfulActionAffinity(
  profile: IndustryAffinityProfile,
  actionKey: string,
  deltas: AffinitySignalMap,
  stepCount: number,
  options?: ActionAffinityOptions
): IndustryAffinityProfile {
  const normalized = buildDefaultAffinityProfile(profile);
  const cooldownWindow = Math.max(1, options?.cooldownWindowSteps ?? 4);
  const maxInWindow = Math.max(1, options?.maxInWindow ?? 2);
  const oneTime = Boolean(options?.oneTime);
  const trivialDecay = Boolean(options?.trivialDecay);

  const history = { ...(normalized.actionHistory ?? {}) };
  const prevEntry = history[actionKey];
  const prevTotal = prevEntry?.totalCount ?? 0;

  if (oneTime && prevTotal >= 1) {
    return profile;
  }
  if (trivialDecay && prevTotal >= 10) {
    return profile;
  }

  const inSameWindow = prevEntry !== undefined && stepCount - prevEntry.lastStep < cooldownWindow;
  const windowCount = inSameWindow ? prevEntry.windowCount + 1 : 0;

  if (windowCount >= maxInWindow) {
    return profile;
  }

  const windowMult = windowCount === 0 ? 1 : 0.35;
  const lifetimeMult = trivialDecay
    ? 1 / (1 + Math.max(0, prevTotal - 1) * 0.55)
    : 1 / (1 + Math.max(0, prevTotal - 2) * 0.14);
  const effectiveMult = windowMult * lifetimeMult;

  const nextScores = { ...normalized.scores };
  const nextActionScores = { ...(normalized.actionScores ?? normalized.scores) };
  const nextCounts = { ...normalized.signalCounts };
  let appliedAny = false;

  for (const id of BUSINESS_ORDER) {
    const rawDelta = deltas[id];
    if (typeof rawDelta === 'number' && Number.isFinite(rawDelta) && rawDelta > 0) {
      const scaled = Number((rawDelta * effectiveMult).toFixed(3));
      if (scaled >= 0.05) {
        nextActionScores[id] = Number(((nextActionScores[id] ?? 0) + scaled).toFixed(3));
        nextScores[id] = Number(((nextScores[id] ?? 0) + scaled).toFixed(3));
        nextCounts[id] = (nextCounts[id] ?? 0) + 1;
        appliedAny = true;
      }
    }
  }

  if (!appliedAny) {
    return profile;
  }

  history[actionKey] = {
    lastStep: stepCount,
    windowCount,
    totalCount: prevTotal + 1,
  };

  // Bound history size cleanly to preserve compact save payloads.
  const keys = Object.keys(history);
  if (keys.length > MAX_ACTION_HISTORY_ENTRIES) {
    const trimmed = Object.entries(history)
      .sort((a, b) => b[1].lastStep - a[1].lastStep)
      .slice(0, MAX_ACTION_HISTORY_ENTRIES);
    for (const k of keys) {
      delete history[k];
    }
    for (const [k, v] of trimmed) {
      history[k] = v;
    }
  }

  return {
    ...normalized,
    scores: nextScores,
    actionScores: nextActionScores,
    signalCounts: nextCounts,
    actionHistory: history,
    lastUpdatedStep: stepCount,
    dominantBusinessId: computeDominantAffinity(nextScores),
  };
}

/**
 * Pure GameState helper for recording meaningful action affinity without touching stepRng
 * or throwing on legacy saves lacking conglomerate initialization.
 */
export function applyActionAffinity(
  state: GameState,
  actionKey: string,
  deltas: AffinitySignalMap,
  options?: ActionAffinityOptions
): GameState {
  if (!state.conglomerate) {
    // Lazily initialize only if already initialized elsewhere? Wait: keep conglomerate intact if missing?
    // Safe fallback: if conglomerate is missing, build minimal default affinity profile without changing divisions.
    const baseProfile = backfillAffinityFromState(state);
    const nextAffinity = recordMeaningfulActionAffinity(
      baseProfile,
      actionKey,
      deltas,
      state.stepCount,
      options
    );
    return {
      ...state,
      conglomerate: {
        businesses: {
          MINING: {
            id: 'MINING',
            name: BUSINESS_CATALOG.MINING.name,
            status: 'ACTIVE',
            acquiredStep: 0,
            level: 1,
            reputation: 40,
            efficiencyMult: 1,
            recoveryStepsRemaining: 0,
            staffAssigned: 0,
            ledger: {
              totalRevenueUsd: 0,
              totalExpenseUsd: 0,
              totalInternalCreditsUsd: 0,
              lastStepRevenueUsd: 0,
              lastStepExpenseUsd: 0,
              lastStepNetUsd: 0,
              cycleRevenueUsd: 0,
              cycleExpenseUsd: 0,
              cycleInternalCreditsUsd: 0,
            },
          },
          MARKET_INTEL: makeStubDivision('MARKET_INTEL'),
          HARDWARE_ENG: makeStubDivision('HARDWARE_ENG'),
          MANUFACTURING: makeStubDivision('MANUFACTURING'),
          MINING_SERVICES: makeStubDivision('MINING_SERVICES'),
          UNDERGROUND: makeStubDivision('UNDERGROUND'),
        },
        affinity: nextAffinity,
        acquisitions: {
          expansionOpportunityUnlocked: false,
          expansionOfferStep: null,
          availableTargets: [],
          completedCount: 0,
          lastRefreshStep: 0,
          declinedUntilStep: null,
        },
        hq: {
          established: false,
          hqLevel: 0,
          companyName: 'Hashrate Holdings',
          activeSynergies: [],
          totalSynergyValueUsd: 0,
          lastConsolidatedStep: 0,
        },
        generation: {
          currentGeneration: 1,
          highestGenerationReached: 1,
          gen5ExpansionTriggered: false,
          gen5ExpansionStep: null,
          gen6Unlocked: false,
          gen7ConglomerateUnlocked: false,
          gen7UnlockedStep: null,
        },
        businessTutorialsSeen: [],
        marketIntel: {
          modelTier: 1,
          predictionAccuracyPct: 54,
          activeSubscriptions: 0,
          softwareLicensesSold: 0,
          advisoryActive: false,
          lastForecastScore: 0,
        },
        hardwareEng: {
          labTier: 1,
          licensedDesignsCount: 0,
          royaltyIncomeTotalUsd: 0,
          externalDesignContractsCompleted: 0,
        },
        manufacturing: {
          contractSlots: 1,
          oemContractsCompleted: 0,
          internalSupplyOrdersFilled: 0,
          defectRateMult: 1,
        },
        miningServices: {
          poolOperatorActive: false,
          poolFeePct: 1.5,
          hostedClientsCount: 0,
          rentedCapacityKw: 0,
          slaCompliancePct: 100,
          totalPoolFeeUsd: 0,
          totalHostingUsd: 0,
        },
        undergroundDiv: {
          subsidiaryStructured: false,
          shellSubsidiaryShieldPct: 0,
          parentRiskSpilloverCount: 0,
          launderCapacityBonusPct: 0,
        },
      },
    };
  }

  const nextAffinity = recordMeaningfulActionAffinity(
    state.conglomerate.affinity,
    actionKey,
    deltas,
    state.stepCount,
    options
  );
  if (nextAffinity === state.conglomerate.affinity) {
    return state;
  }
  return {
    ...state,
    conglomerate: {
      ...state.conglomerate,
      affinity: nextAffinity,
    },
  };
}

function makeStubDivision(id: BusinessId) {
  return {
    id,
    name: BUSINESS_CATALOG[id].name,
    status: 'UNOWNED' as const,
    acquiredStep: null,
    level: 1,
    reputation: 25,
    efficiencyMult: 1,
    recoveryStepsRemaining: 0,
    staffAssigned: 0,
    ledger: {
      totalRevenueUsd: 0,
      totalExpenseUsd: 0,
      totalInternalCreditsUsd: 0,
      lastStepRevenueUsd: 0,
      lastStepExpenseUsd: 0,
      lastStepNetUsd: 0,
      cycleRevenueUsd: 0,
      cycleExpenseUsd: 0,
      cycleInternalCreditsUsd: 0,
    },
  };
}

/**
 * Derives modest passive participation signals from a single simulation step without consuming RNG.
 * Deliberately excludes core starter-to-Gen5 mining mechanics (standard rig health, cooling/ASIC R&D,
 * or baseline PR credibility) so an unspecialized miner will not drift into false business affinities.
 */
export function computeStepBehavioralSignals(
  _prev: GameState,
  next: GameState
): AffinitySignalMap {
  const deltas: AffinitySignalMap = {};

  // B1: Mining ongoing operation (modest ongoing upkeep signal)
  const activeRigs = next.rigs.filter((r) => r.enabled && r.status !== 'FAILED');
  if (activeRigs.length > 0) {
    deltas.MINING = Number((0.15 + Math.min(0.45, activeRigs.length * 0.05)).toFixed(3));
  }

  // B2: Market Intelligence ongoing participation (analysts, active campaigns, open derivatives, launched coins)
  const analysts = next.employees.filter((e) => e.role === 'ANALYST').length;
  const prActive = next.activeCampaigns.length;
  const openOrders = (next.limitOrders?.length ?? 0) + (next.shortPositions?.length ?? 0);
  const playerCoinCount = Object.values(next.coins ?? {}).filter((c) => c.isPlayerCreated).length;
  const marketScore =
    Math.min(0.6, analysts * 0.25) +
    Math.min(0.45, prActive * 0.22) +
    Math.min(0.3, openOrders * 0.12) +
    Math.min(0.25, playerCoinCount * 0.12);
  if (marketScore > 0) {
    deltas.MARKET_INTEL = Number(marketScore.toFixed(3));
  }

  // B3: Hardware Engineering ongoing participation (specialized research staff, custom blueprints/prototypes, tuned rigs)
  // Core mining hardware/cooling R&D nodes intentionally do NOT grant passive HW_ENG drift.
  const researchers = next.employees.filter((e) => e.role === 'RESEARCHER').length;
  const sysEng = next.employees.filter((e) => e.role === 'SYS_ENGINEER').length;
  const blueprintsCount = (next.fab?.blueprints.length ?? 0) + (next.fab?.draftBlueprints?.length ?? 0);
  const prototypesTested = (next.fab?.blueprints ?? []).filter((b) => Boolean(b.prototypeReport)).length;
  const tunedRigs = next.rigs.filter((r) => r.overclockPct !== 100 || Boolean(r.customParts)).length;
  const engScore =
    Math.min(0.45, researchers * 0.18 + sysEng * 0.18) +
    Math.min(0.45, blueprintsCount * 0.12 + prototypesTested * 0.15) +
    Math.min(0.25, tunedRigs * 0.08);
  if (engScore > 0) {
    deltas.HARDWARE_ENG = Number(engScore.toFixed(3));
  }

  // B4: Manufacturing ongoing participation (running fab lines & active production batches)
  const fabLines = next.fab?.linesCount ?? 0;
  const prodOrders = next.fab?.productionQueue.length ?? 0;
  const batchRecords = next.fab?.batchRecords?.length ?? 0;
  const mfgScore =
    Math.min(0.5, fabLines * 0.22) +
    Math.min(0.4, prodOrders * 0.25) +
    Math.min(0.2, batchRecords * 0.05);
  if (mfgScore > 0) {
    deltas.MANUFACTURING = Number(mfgScore.toFixed(3));
  }

  // B5: Mining Services ongoing participation (active SLA contract, facility wing expansions, multi-pool routing)
  const slaContractActive =
    next.activeContract &&
    ['POOL_HASH', 'UPTIME_STREAK', 'MAINTENANCE_SLA', 'LOW_NOISE_RUN', 'FACILITY_EXPANSION'].includes(
      next.activeContract.type
    )
      ? 0.35
      : 0;
  const poolDiversity = new Set(activeRigs.map((r) => r.poolMode)).size;
  const servicesScore =
    slaContractActive +
    Math.min(0.3, (next.facilityExtraRooms ?? 0) * 0.14) +
    (poolDiversity > 1 ? 0.12 : 0);
  if (servicesScore > 0) {
    deltas.MINING_SERVICES = Number(servicesScore.toFixed(3));
  }

  // B6: Underground ongoing participation (active siphon, botnet, vault raid, shell coins, illicit mods)
  const ug = next.underground;
  const illicitRigs = next.rigs.filter((r) => Boolean(r.illicitMod)).length;
  const activeShells = (ug?.shellCoins ?? []).filter(
    (c) => c.stage !== 'COLLAPSED' && c.stage !== 'RUGGED'
  ).length;
  const ugScore =
    (ug?.powerSiphonActive ? 0.35 : 0) +
    ((ug?.botnetStepsRemaining ?? 0) > 0 ? 0.4 : 0) +
    ((ug?.raidStepsRemaining ?? 0) > 0 ? 0.35 : 0) +
    Math.min(0.4, activeShells * 0.2) +
    Math.min(0.3, illicitRigs * 0.15) +
    (next.regulatoryScrutiny >= 30 ? 0.1 : 0);
  if (ugScore > 0) {
    deltas.UNDERGROUND = Number(ugScore.toFixed(3));
  }

  return deltas;
}

/**
 * Deterministic legacy backfill for pre-Phase-2 saves or mid-game scenarios.
 * Computes historical affinity strictly from persisted achievements/assets without consuming RNG.
 */
export function backfillAffinityFromState(state: GameState): IndustryAffinityProfile {
  const scores = createZeroBusinessRecord(0);
  const signalCounts = createZeroBusinessRecord(0);

  const stepWeight = Math.max(1, state.stepCount);
  scores.MINING = Number(
    (
      Math.min(20, stepWeight * 0.18) +
      state.rigs.length * 4.5 +
      (state.ownedFacilityIds?.length ?? 1) * 3.0
    ).toFixed(2)
  );
  signalCounts.MINING = Math.max(1, state.rigs.length);

  const analysts = state.employees.filter((e) => e.role === 'ANALYST').length;
  const customCoins = Object.values(state.coins ?? {}).filter((c) => c.isPlayerCreated).length;
  scores.MARKET_INTEL = Number(
    (
      analysts * 7 +
      (state.activeCampaigns?.length ?? 0) * 5 +
      ((state.limitOrders?.length ?? 0) + (state.shortPositions?.length ?? 0)) * 4 +
      customCoins * 9 +
      (state.unlockedResearch.includes('res_quant_forecasting') ? 6 : 0)
    ).toFixed(2)
  );
  signalCounts.MARKET_INTEL = analysts + customCoins;

  const blueprints = state.fab?.blueprints.length ?? 0;
  const protos = (state.fab?.blueprints ?? []).filter((b) => Boolean(b.prototypeReport)).length;
  const specializedHwResearch =
    (state.unlockedResearch.includes('res_wafer_lithography') ? 4 : 0) +
    (state.unlockedResearch.includes('res_silicon_fab') ? 4 : 0);
  scores.HARDWARE_ENG = Number(
    (blueprints * 8 + protos * 8 + specializedHwResearch).toFixed(2)
  );
  signalCounts.HARDWARE_ENG = blueprints + protos;

  const fabLines = state.fab?.linesCount ?? 0;
  const unitsBuilt = state.fab?.totalUnitsManufactured ?? 0;
  scores.MANUFACTURING = Number(
    (
      fabLines * 10 +
      unitsBuilt * 1.5 +
      (state.fab?.batchRecords?.length ?? 0) * 4
    ).toFixed(2)
  );
  signalCounts.MANUFACTURING = fabLines + (state.fab?.batchRecords?.length ?? 0);

  scores.MINING_SERVICES = Number(
    (
      (state.stats?.contractsCompleted ?? 0) * 7 +
      (state.facilityExtraRooms ?? 0) * 5 +
      (state.unlockedResearch.includes('res_enterprise_sla') ? 6 : 0)
    ).toFixed(2)
  );
  signalCounts.MINING_SERVICES = state.stats?.contractsCompleted ?? 0;

  const ugCount =
    (state.stats?.covertOpsCount ?? 0) + (state.underground?.operationRecords?.length ?? 0);
  scores.UNDERGROUND = Number(
    (
      ugCount * 6.5 +
      (state.underground?.shellCoins?.length ?? 0) * 6 +
      (state.underground?.scandalMarks ?? 0) * 4
    ).toFixed(2)
  );
  signalCounts.UNDERGROUND = ugCount;

  const actionScores = { ...scores };
  const passiveScores = createZeroBusinessRecord(0);
  const passiveSignalCounts = createZeroBusinessRecord(0);

  return {
    scores,
    signalCounts,
    lastUpdatedStep: state.stepCount,
    dominantBusinessId: computeDominantAffinity(scores),
    actionScores,
    passiveScores,
    passiveSignalCounts,
    actionHistory: {},
  };
}

export interface RankedAffinityEntry {
  businessId: BusinessId;
  score: number;
  sharePct: number;
}

export function getRankedAffinityBusinesses(
  profile: IndustryAffinityProfile,
  options?: { excludeIds?: BusinessId[] }
): RankedAffinityEntry[] {
  const excluded = new Set(options?.excludeIds ?? []);
  const candidates = BUSINESS_ORDER.filter((id) => !excluded.has(id));
  const total = candidates.reduce((sum, id) => sum + Math.max(0, profile.scores[id] ?? 0), 0);

  return candidates
    .map((businessId) => {
      const score = Math.max(0, profile.scores[businessId] ?? 0);
      const sharePct = total > 0 ? Number(((score / total) * 100).toFixed(1)) : 0;
      return { businessId, score, sharePct };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return BUSINESS_ORDER.indexOf(a.businessId) - BUSINESS_ORDER.indexOf(b.businessId);
    });
}

export interface AcquisitionPreferenceEvaluation {
  mode: 'AFFINITY' | 'TIE_ROTATION' | 'NEUTRAL';
  orderedCandidates: RankedAffinityEntry[];
  topScore: number;
  tiedLeaderIds: BusinessId[];
}

/**
 * Evaluates whether the player has demonstrated a meaningful industry preference
 * among remaining unowned expansion industries, handling ties fairly and detecting
 * neutral (unspecialized) profiles. Deterministic for identical profile + seed + step.
 */
export function evaluateAcquisitionPreference(
  profile: IndustryAffinityProfile,
  options: {
    excludeIds?: BusinessId[];
    runSeed: string;
    step: number;
  }
): AcquisitionPreferenceEvaluation {
  const ranked = getRankedAffinityBusinesses(profile, { excludeIds: options.excludeIds });
  if (ranked.length === 0) {
    return {
      mode: 'NEUTRAL',
      orderedCandidates: [],
      topScore: 0,
      tiedLeaderIds: [],
    };
  }

  const topScore = ranked[0].score;
  if (topScore < MIN_MEANINGFUL_AFFINITY_SCORE) {
    // Player has not demonstrated a meaningful preference in any unowned industry.
    const rng = createSeededRng(`${options.runSeed}|acq_neutral_pref|${options.step}`);
    const shuffled = [...ranked];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return {
      mode: 'NEUTRAL',
      orderedCandidates: shuffled.map((e) => ({ ...e, sharePct: 0 })),
      topScore,
      tiedLeaderIds: [],
    };
  }

  const tiedLeaders = ranked.filter((e) => topScore - e.score <= AFFINITY_TIE_TOLERANCE);
  if (tiedLeaders.length === 1) {
    return {
      mode: 'AFFINITY',
      orderedCandidates: ranked,
      topScore,
      tiedLeaderIds: [tiedLeaders[0].businessId],
    };
  }

  // Tie detected! First check if meaningful action scores break the tie cleanly (>= 2.0 lead).
  const actionScores = profile.actionScores ?? profile.scores;
  const maxActionOnTied = Math.max(
    ...tiedLeaders.map((e) => Math.max(0, actionScores[e.businessId] ?? 0))
  );
  const actionWinners = tiedLeaders.filter(
    (e) => maxActionOnTied - Math.max(0, actionScores[e.businessId] ?? 0) <= AFFINITY_TIE_TOLERANCE
  );

  let orderedTied: RankedAffinityEntry[];
  if (actionWinners.length === 1 && maxActionOnTied >= 2) {
    const winner = actionWinners[0];
    orderedTied = [winner, ...tiedLeaders.filter((e) => e.businessId !== winner.businessId)];
  } else {
    // Fair deterministic rotation among tied leaders so fixed BUSINESS_ORDER never dominates ties.
    const rng = createSeededRng(`${options.runSeed}|acq_tie_pref|${options.step}`);
    orderedTied = [...tiedLeaders];
    for (let i = orderedTied.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [orderedTied[i], orderedTied[j]] = [orderedTied[j], orderedTied[i]];
    }
  }

  const tiedIds = new Set(orderedTied.map((e) => e.businessId));
  const rest = ranked.filter((e) => !tiedIds.has(e.businessId));

  return {
    mode: 'TIE_ROTATION',
    orderedCandidates: [...orderedTied, ...rest],
    topScore,
    tiedLeaderIds: orderedTied.map((e) => e.businessId),
  };
}
