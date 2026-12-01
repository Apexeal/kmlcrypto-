import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FACILITY_TIERS, RIG_PRESETS } from '../src/data/catalog';
import {
  advanceOneStep,
  applyBankruptcyRecovery,
  calculateRigBuildCost,
  computeRigTelemetry,
  createInitialComponentHealth,
  createNewGameState,
  isPlayerBankruptcySoftlocked,
  STARTER_RECOVERY_THRESHOLD_USD,
} from '../src/engine/simulation';
import { previewCustomComponentDesign } from '../src/engine/fab';
import {
  buildTerminalHelpReport,
  suggestTerminalCommands,
} from '../src/components/terminal/commandHelp';
import {
  APEXEAL_LOGO_PNG_HEX,
  getApexealLogoDataUrl,
  hexToPngBytes,
} from '../src/assets/apexealLogoHex';
import type { CoinSymbol, MiningRig, RigBuildConfig } from '../src/types/game';

function makeTestRig(
  id: string,
  name: string,
  config: Omit<RigBuildConfig, 'name' | 'targetCoin' | 'overclockPct'> & Partial<Pick<RigBuildConfig, 'name' | 'targetCoin' | 'overclockPct'>>,
  targetCoin: CoinSymbol
): MiningRig {
  const fullConfig: RigBuildConfig = {
    ...config,
    name,
    targetCoin,
    overclockPct: config.overclockPct ?? 100,
  };
  return {
    id,
    ...fullConfig,
    poolMode: 'PPS',
    payoutMode: 'AUTOSELL',
    firmwareProfile: 'BALANCED',
    pasteStepsRemaining: 24,
    soloBlocksWon: 0,
    lastStepBlockHit: false,
    illicitMod: null,
    enabled: true,
    gridX: 0,
    gridY: 0,
    temperatureC: 35,
    healthPct: 100,
    componentHealth: createInitialComponentHealth(fullConfig.gpuIds.length, 100),
    conditionTier: 'NEW',
    ageSteps: 0,
    failureCount: 0,
    purchasePriceUsd: calculateRigBuildCost(fullConfig),
    status: 'MINING',
    lastStepCoins: 0,
    lastStepUsd: 0,
    totalMinedCoins: 0,
    totalEarnedUsd: 0,
    createdStep: 0,
  };
}

function unlockAllCoins(state: ReturnType<typeof createNewGameState>): void {
  for (const coin of Object.values(state.coins)) {
    coin.unlocked = true;
  }
}

describe('Playtest Priority Fixes: Bankruptcy Recovery, Multi-GPU Thermals, Foundry Validation & UX', () => {
  it('1. Auto-recovers when bankrupt with zero rigs via advanceOneStep', () => {
    const state = createNewGameState('STANDARD', false);
    state.rigs = [];
    state.backupRigs = [];
    state.cash = -250;

    assert.equal(isPlayerBankruptcySoftlocked(state), true);

    const { nextState, alertHit } = advanceOneStep(state);
    assert.equal(alertHit, true);
    assert.equal(nextState.rigs.length, 1);
    assert.equal(nextState.rigs[0].status, 'MINING');
    assert.ok(nextState.cash >= 120, `Expected cash >= 120 after rescue, got ${nextState.cash}`);
    assert.equal(isPlayerBankruptcySoftlocked(nextState), false);
  });

  it('2. Patches Rig #1 with matching GPU slots when facility is full of FAILED unrepairable rigs', () => {
    const state = createNewGameState('STANDARD', false);
    const failedConfig: Omit<RigBuildConfig, 'name' | 'targetCoin' | 'overclockPct'> = {
      chassisId: 'chassis_bedroom_tower',
      computeId: 'cpu_core2_duo',
      gpuIds: ['gpu_hd5870'],
      storageId: 'stor_ddr3_4gb',
      psuId: 'psu_450w',
      coolingId: 'cool_stock_air',
      osId: 'os_windows7',
    };
    const r1 = makeTestRig('rig_1', 'Broken Bedroom GPU Rig', failedConfig, 'BTC');
    r1.status = 'FAILED';
    r1.healthPct = 10;
    r1.componentHealth = createInitialComponentHealth(1, 10);

    const fac = FACILITY_TIERS.find((f) => f.id === state.facilityId)!;
    state.rigs = Array.from({ length: fac.maxRigs }, (_, idx) => ({
      ...structuredClone(r1),
      id: `rig_${idx + 1}`,
      name: `Broken Rig #${idx + 1}`,
    }));
    state.cash = 5;

    assert.equal(isPlayerBankruptcySoftlocked(state), true);
    const { nextState, recovered } = applyBankruptcyRecovery(state, false);
    assert.equal(recovered, true);
    assert.equal(nextState.rigs[0].status, 'MINING');
    assert.equal(nextState.rigs[0].healthPct, 75);
    assert.equal(nextState.rigs[0].componentHealth?.gpus.length, 1);
    assert.ok(nextState.cash >= 120);
  });

  it('3. Does not trigger spurious rescue when player has operable rigs or sufficient liquidity', () => {
    const workingState = createNewGameState('STANDARD', false);
    workingState.cash = 50; // Below threshold, but starter rig works
    assert.equal(isPlayerBankruptcySoftlocked(workingState), false);
    assert.equal(applyBankruptcyRecovery(workingState, true).recovered, false);

    const liquidState = createNewGameState('STANDARD', false);
    liquidState.rigs = [];
    liquidState.cash = STARTER_RECOVERY_THRESHOLD_USD + 50;
    assert.equal(isPlayerBankruptcySoftlocked(liquidState), false);
    assert.equal(applyBankruptcyRecovery(liquidState, false).recovered, false);
  });

  it('4. All catalog presets deploy cleanly below thermal brick and generate revenue (including Gen-4 Hybrid ETH)', () => {
    const hyperscale = FACILITY_TIERS[FACILITY_TIERS.length - 1];
    const base = createNewGameState('SANDBOX', true);
    base.facilityId = hyperscale.id;
    base.cash = 50_000_000;
    unlockAllCoins(base);

    for (const preset of RIG_PRESETS) {
      const s = structuredClone(base);
      const rig = makeTestRig(preset.id, preset.label, preset.config, preset.config.targetCoin);
      s.rigs = [rig];
      const tel = computeRigTelemetry(rig, hyperscale, s.unlockedResearch, 0);
      assert.ok(
        tel.equilibriumTempC < 85,
        `Preset ${preset.id} equilibrium temp ${tel.equilibriumTempC}C too hot`
      );
      const { nextState } = advanceOneStep(s);
      assert.notEqual(nextState.rigs[0].status, 'FAILED', `${preset.id} should not fail`);
      assert.ok(
        nextState.rigs[0].lastStepUsd > 0,
        `Preset ${preset.id} (${preset.config.targetCoin}) must produce positive revenue, got ${nextState.rigs[0].lastStepUsd}`
      );
    }

    const gen4Hybrid = RIG_PRESETS.find((p) => p.id === 'preset_gen4_hybrid')!;
    assert.equal(gen4Hybrid.config.targetCoin, 'ETH');
  });

  it('5. Multi-GPU thermal stacking stays viable across 4/6/8/10-GPU rigs and immersion scales cooler', () => {
    const hyperscale = FACILITY_TIERS[FACILITY_TIERS.length - 1];
    const base = createNewGameState('SANDBOX', true);
    base.facilityId = hyperscale.id;
    base.cash = 50_000_000;
    unlockAllCoins(base);

    const multiGpuBuilds: Array<{
      name: string;
      coin: CoinSymbol;
      config: Omit<RigBuildConfig, 'name' | 'targetCoin' | 'overclockPct'>;
    }> = [
      {
        name: '4xGTX1080Ti',
        coin: 'ETH',
        config: {
          chassisId: 'chassis_open_frame',
          computeId: 'cpu_core2_duo',
          gpuIds: Array(4).fill('gpu_gtx1080ti') as string[],
          storageId: 'stor_ddr4_16gb',
          psuId: 'psu_2400w_rack',
          coolingId: 'cool_noctua_array',
          osId: 'os_ubuntu_lts',
        },
      },
      {
        name: '6xRTX3090',
        coin: 'ETH',
        config: {
          chassisId: 'chassis_4u_server',
          computeId: 'cpu_xeon_dual',
          gpuIds: Array(6).fill('gpu_rtx3090') as string[],
          storageId: 'stor_ddr4_32gb_nvme',
          psuId: 'psu_9000w_hvdc',
          coolingId: 'cool_immersion',
          osId: 'os_mineros',
        },
      },
      {
        name: '8xRTX5090',
        coin: 'RVN',
        config: {
          chassisId: 'chassis_gen5_gpu_frame',
          computeId: 'cpu_epyc_turin192',
          gpuIds: Array(8).fill('gpu_rtx5090') as string[],
          storageId: 'stor_ddr4_32gb_nvme',
          psuId: 'psu_9000w_hvdc',
          coolingId: 'cool_immersion',
          osId: 'os_mineros',
        },
      },
      {
        name: '10xPhotonic',
        coin: 'RVN',
        config: {
          chassisId: 'chassis_photonic_gpu_matrix',
          computeId: 'cpu_photonic_host_qpu',
          gpuIds: Array(10).fill('gpu_photonic_qgpu') as string[],
          storageId: 'stor_photonic_holo_2560tb',
          psuId: 'psu_24000w_supercond',
          coolingId: 'cool_ai_thermal_fabric',
          osId: 'os_quantum_qec_kernel',
        },
      },
    ];

    for (const build of multiGpuBuilds) {
      const rig = makeTestRig(build.name, build.name, build.config, build.coin);
      const tel = computeRigTelemetry(rig, hyperscale, [], 0);
      assert.ok(
        tel.equilibriumTempC < 85,
        `${build.name} overheated at ${tel.equilibriumTempC.toFixed(1)}C`
      );
      assert.ok(tel.effectiveHashrate > 0, `${build.name} must have positive hashrate`);
    }

    // Check cool_immersion vs standard cooling thermal delta on a warm multi-GPU rig
    const airRig = makeTestRig('air_test', 'Air', multiGpuBuilds[0].config, 'ETH');
    const immRig = makeTestRig(
      'imm_test',
      'Immersion',
      { ...multiGpuBuilds[0].config, coolingId: 'cool_immersion' },
      'ETH'
    );
    const airTel = computeRigTelemetry(airRig, hyperscale, [], 0);
    const immTel = computeRigTelemetry(immRig, hyperscale, [], 0);
    assert.ok(immTel.equilibriumTempC <= airTel.equilibriumTempC);
  });

  it('6. Gen-7 Quantum vs Gen-7 Photonic presets remain within balanced ROI bounds', () => {
    const hyperscale = FACILITY_TIERS[FACILITY_TIERS.length - 1];
    const base = createNewGameState('SANDBOX', true);
    base.facilityId = hyperscale.id;
    base.cash = 100_000_000;
    unlockAllCoins(base);

    const qPreset = RIG_PRESETS.find((p) => p.id === 'preset_gen7_quantum')!;
    const pPreset = RIG_PRESETS.find((p) => p.id === 'preset_gen7_photonic')!;

    const sQ = structuredClone(base);
    const rigQ = makeTestRig('q', 'Q', qPreset.config, qPreset.config.targetCoin);
    sQ.rigs = [rigQ];
    const revQ = advanceOneStep(sQ).nextState.rigs[0].lastStepUsd;
    const roiQ = (rigQ.purchasePriceUsd ?? 1) / revQ;

    const sP = structuredClone(base);
    const rigP = makeTestRig('p', 'P', pPreset.config, pPreset.config.targetCoin);
    sP.rigs = [rigP];
    const revP = advanceOneStep(sP).nextState.rigs[0].lastStepUsd;
    const roiP = (rigP.purchasePriceUsd ?? 1) / revP;

    const ratio = Math.max(roiQ, roiP) / Math.min(roiQ, roiP);
    assert.ok(ratio <= 2.2, `Gen-7 ROI disparity too large: Q=${roiQ.toFixed(1)}, P=${roiP.toFixed(1)}`);
  });

  it('7. Foundry preview validates processNode and design profile without NaN or throwing', () => {
    const state = createNewGameState('SANDBOX', true);

    const badNode = previewCustomComponentDesign(state, {
      partCategory: 'compute',
      name: 'Invalid Node',
      architecture: 'ASIC_BLADE',
      focus: 'SHA256',
      processNode: 'quantum' as unknown as '7nm',
      profile: 'BALANCED',
    });
    assert.equal(badNode.ok, false);
    assert.ok((badNode.reason ?? '').toLowerCase().includes('unknown process node'));
    assert.equal(Number.isNaN(badNode.primaryHashRate), false);
    assert.equal(Number.isNaN(badNode.nreCostUsd), false);

    const badProfile = previewCustomComponentDesign(state, {
      partCategory: 'compute',
      name: 'Invalid Profile',
      architecture: 'ASIC_BLADE',
      focus: 'SHA256',
      processNode: '7nm',
      profile: 'TURBO' as unknown as 'BALANCED',
    });
    assert.equal(badProfile.ok, false);
    assert.ok((badProfile.reason ?? '').toLowerCase().includes('invalid design profile'));
    assert.equal(Number.isNaN(badProfile.primaryHashRate), false);
  });

  it('8. Command help topics and typo fuzzy suggestions behave accurately', () => {
    assert.equal(suggestTerminalCommands('stauts')[0], 'status');
    assert.equal(suggestTerminalCommands('repari')[0], 'repair');
    assert.equal(suggestTerminalCommands('overclok')[0], 'overclock');

    const guidedState = createNewGameState('STANDARD', false);
    const quickHelp = buildTerminalHelpReport(guidedState);
    assert.ok(quickHelp.heading.includes('QUICK COMMAND GUIDE'));
    assert.ok(quickHelp.body.includes('rescue'));

    const allHelp = buildTerminalHelpReport(guidedState, 'all');
    assert.ok(allHelp.body.includes('HARDWARE'));
    assert.ok(allHelp.body.includes('MARKET'));

    const marketHelp = buildTerminalHelpReport(guidedState, 'market');
    assert.ok(marketHelp.heading.includes('MARKET'));
    assert.ok(marketHelp.body.includes('market | forecast [COIN] | chart'));
  });

  it('9. Hex-encoded green Apexeal logo decodes to a valid RGBA PNG data URL', () => {
    assert.ok(APEXEAL_LOGO_PNG_HEX.startsWith('89504e470d0a1a0a'));
    const bytes = hexToPngBytes(APEXEAL_LOGO_PNG_HEX);
    assert.equal(bytes[0], 0x89);
    assert.equal(bytes[1], 0x50);
    assert.equal(bytes[2], 0x4e);
    assert.equal(bytes[3], 0x47);
    const dataUrl = getApexealLogoDataUrl();
    assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  });
});
