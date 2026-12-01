import { getEffectiveOnboardingMode, getUnlockedSystems, GuidedSystemId } from '../../data/onboarding';
import { MANUAL_STEP_CAPACITY, MANUAL_STEP_REFILL_SECONDS } from '../../engine/manualSteps';
import { GameState } from '../../types/game';

export const TERMINAL_COMMANDS = [
  'help',
  'rescue',
  'codex',
  'wiki',
  'objectives',
  'goals',
  'guide',
  'tutorial',
  'mode',
  'status',
  'look',
  'step',
  'pause',
  'resume',
  'auto',
  'speed',
  'leaderboard',
  'season',
  'event',
  'decide',
  'build',
  'presets',
  'usedmarket',
  'used',
  'overclock',
  'oc',
  'tinker',
  'benchmark',
  'commission',
  'rigs',
  'ls',
  'inspect',
  'rig',
  'repair',
  'repaste',
  'retire',
  'backup',
  'salvage',
  'sell',
  'rename',
  'cool',
  'power',
  'facilities',
  'facility',
  'rooms',
  'room',
  'floorplan',
  'move',
  'market',
  'forecast',
  'coins',
  'coin',
  'wallet',
  'exchange',
  'trade',
  'unlock',
  'chart',
  'fab',
  'foundry',
  'world',
  'blockchain',
  'contracts',
  'contract',
  'rivals',
  'ops',
  'blackmarket',
  'bm',
  'staff',
  'hire',
  'train',
  'fire',
  'shift',
  'priority',
  'research',
  'stats',
  'valuation',
  'history',
  'tx',
  'ledger',
  'milestones',
  'achievements',
  'challenges',
  'save',
  'pr',
  'log',
  'news',
  'corp',
  'hq',
  'acquire',
  'intel',
  'eng',
  'mfg',
  'services',
  'ug',
  'dev',
  'about',
  'credits',
  'clear',
] as const;

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

export function suggestTerminalCommands(rawInput: string, maxResults = 3): string[] {
  const clean = rawInput.trim().toLowerCase();
  if (!clean) return [];

  const maxDist = clean.length <= 3 ? 1 : clean.length <= 6 ? 2 : 3;
  const scored: Array<{ cmd: string; score: number }> = [];

  for (const candidate of TERMINAL_COMMANDS) {
    if (candidate === clean) continue;
    const dist = editDistance(clean, candidate);
    const isPrefix = candidate.startsWith(clean) || (clean.length >= 3 && clean.startsWith(candidate));
    if (dist <= maxDist || isPrefix) {
      const score = dist - (isPrefix ? 0.6 : 0);
      scored.push({ cmd: candidate, score });
    }
  }

  return scored
    .sort(
      (a, b) =>
        a.score - b.score ||
        Math.abs(a.cmd.length - clean.length) - Math.abs(b.cmd.length - clean.length) ||
        a.cmd.length - b.cmd.length
    )
    .slice(0, maxResults)
    .map((item) => item.cmd);
}

export type HelpSectionKey = 'ALL' | 'ESSENTIAL' | 'HARDWARE' | 'FACILITY' | 'MARKET' | 'CORP' | 'OPS';

export function buildTerminalHelpReport(
  state: GameState,
  rawTopic?: string
): { heading: string; body: string } {
  const topic = (rawTopic ?? '').trim().toLowerCase();
  const onboardingMode = getEffectiveOnboardingMode(state);
  const unlockedSys = getUnlockedSystems(state);
  const gatedCommands: Array<[GuidedSystemId, string]> = [
    ['contracts', 'contracts'],
    ['staff', 'staff/hire'],
    ['rivals', 'rivals'],
    ['pr', 'pr'],
    ['coinUnlocks', 'unlock'],
    ['exchange', 'exchange (new positions)'],
    ['ops', 'ops/blackmarket'],
    ['coins', 'coin create'],
    ['fab', 'fab'],
    ['gen7', 'Gen-7 design'],
  ];
  const lockedUpcoming = gatedCommands.filter(([system]) => !unlockedSys[system]);

  const showFullManual =
    topic === 'all' || topic === 'full' || (onboardingMode === 'VETERAN' && !topic);

  if (showFullManual) {
    return {
      heading: `COMMAND REFERENCE MANUAL (${onboardingMode} MODE)`,
      body: [
        `  STEPS, ONBOARDING & PROGRESSION`,
        `    status | look                     Facility grid, power contract & fleet`,
        `    guide [complete|pause|pace|revisit] Guided checklist gating & stage progression`,
        `    objectives | goals                Early-game guided goals & bonus Cash/RP rewards`,
        `    codex [cat|topic] | wiki [topic]  Permanent in-terminal mechanics encyclopedia`,
        `    tutorial [list|<topic>|restart]   Interactive & replayable topic tutorials`,
        `    mode <guided|veteran>             Switch between gradual unlocks or full access`,
        `    step [n] | pause | resume | auto  Advance steps or toggle auto-stepping`,
        `    Career manual steps: up to ${MANUAL_STEP_CAPACITY} available, with 1 restored every ${MANUAL_STEP_REFILL_SECONDS}s.`,
        `    speed [<5..300>|2x|clock <1..24>]   Real seconds per step & in-game hours per step`,
        `    event | decide <1|2|3>            View active event or lock in choice`,
        `    stats | valuation | history | milestones | achievements | challenges | save`,
        `    leaderboard | season | rescue | about   Standings, bailout & studio credits`,
        `  HARDWARE, USED MARKET & FOUNDRY`,
        `    build rig | presets | build preset <#>    Assemble custom rig (unlocked parts + Fab stock)`,
        `    usedmarket | used [buy <#>|refresh]       Browse/buy factory, refurb, used & damaged rigs`,
        `    tinker [<#>] [<slot> <part#>]             Swap rig parts (60% trade-in credit)`,
        `    overclock [<#|all>] <80..150>             Adjust clock multiplier (power/heat trade-off)`,
        `    rigs | inspect <#>                        Fleet roster, component health & serial genealogy`,
        `    benchmark <rig#> [stock] | commission <rig#> <efficiency|output|quiet> [stock]`,
        `    rig <#|all> <on|off|oc N|coin X|pool|profile|payout <hold|sell>> | rig <#> clone [qty]`,
        `    repair [<#>|all] [<part> [slot#]] | repaste [<#>|all]`,
        `    retire <#> | backup [deploy <#>] [sell <#>] | rename <#> <name> | sell <#>`,
        `    fab [line build|design|drafts|proto <#>|revise <#>|compare <a> <b>|produce <#> <qty>|batch|serial|history|deploy|strip|sell]`,
        `  POWER, COOLING, ROOMS, FACILITIES & STAFF`,
        `    power [contract <1..4> | upgrade <1..6>]  Manage power contracts & electrical grid`,
        `    cool [compare | add <type> [room <#>] | room <#> <room#> | toggle <#> | sell <#>]`,
        `    rooms | room [<#> | expand] | floorplan   ASCII room blueprint & wing expansion`,
        `    rig <#> room <#> | move <#> <room#>       Move rig into a cooler or baffled room`,
        `    facilities | facility <rent|buy|preview> <1..6> | facility <upgrade|expand>`,
        `    staff | hire <tech|elec|mgr|eng|res|pr|analyst> | train <#> | fire <#> | shift | priority`,
        `    research [done | start <#>] | world | blockchain | ledger`,
        `  MARKET, COINS, EXCHANGE, CONTRACTS, RIVALS & OPS`,
        `    coins | coin <list|create|info <SYM>|unlock <SYM>>   Coins & legitimate custom coin launcher`,
        `    market | forecast [COIN] | unlock <COIN> | chart <COIN|portfolio|cash|profit|hashrate|power>`,
        `    wallet | exchange [buy|sell|limit|cancel|short|close]   Treasury wallet & spot/margin desk`,
        `    contracts | contract <accept <1..4>|abandon>   Reputation-gated enterprise contracts`,
        `    rivals [markets [COIN] | compare | log <#> | investigate <#> | intel <#>]`,
        `    pr | pr launch <1..5> <COIN>              Legal PR campaigns`,
        `    corp [ledger|upgrade|synergies] | hq [establish|upgrade|synergy] | acquire [inspect|buy|refresh] | intel | eng | mfg | services | ug`,
        `    ops [siphon|botnet|wash|pump|coin dev/seed/launch|shill|rug|raid prep/exec|audit|comply|settle|launder|bribe]`,
        `    blackmarket                               Smuggled rigs & illicit BIOS/ROM mods`,
        ...(lockedUpcoming.length > 0
          ? [
              '',
              `  LOCKED IN GUIDED MODE: ${lockedUpcoming.map(([, command]) => command).join(', ')}`,
              `  ${unlockedSys.unlockNotes[lockedUpcoming[0][0]]}. See "guide" for later milestones.`,
            ]
          : []),
      ].join('\n'),
    };
  }

  if (topic === 'hardware' || topic === 'hw' || topic === 'rigs') {
    return {
      heading: 'HELP · HARDWARE, TUNING & FOUNDRY',
      body: [
        `  rigs | inspect <#>                  List your rigs or open component-by-component sheet`,
        `  build rig | presets | build preset <#> Build custom miner or quick-deploy preset`,
        `  usedmarket | used buy <#>           Buy discounted used, refurb, or damaged rigs`,
        `  tinker [<#>] [<slot> <part#>]       Swap chassis/CPU/GPU/PSU/cooling (60% trade-in)`,
        `  overclock [<#|all>] <80..150>       Scale clocks (more hash vs steeper heat/watts)`,
        `  rig <#|all> profile <eco|balanced|turbo>  Tune power, thermal, and wear profile`,
        `  rig <#|all> pool <pps|pplns|solo>   Switch payout mode (steady vs variance vs lottery)`,
        `  repair [<#>|all] | repaste [<#|all>] Restore failing parts or refresh thermal paste`,
        `  retire <#> | backup | salvage <#>   Store spare rigs in vault or liquidate for cash`,
        ...(unlockedSys.fab
          ? [`  fab [line build|design|produce]    Custom chip/part foundry & wafer batches`]
          : []),
      ].join('\n'),
    };
  }

  if (topic === 'facility' || topic === 'power' || topic === 'cool' || topic === 'staff') {
    return {
      heading: 'HELP · FACILITIES, POWER, COOLING & STAFF',
      body: [
        `  status | ledger                     Check site load, noise, cash & 30-step bill cycle`,
        `  facilities | facility <rent|buy> <#> Upgrade from Bedroom to Garage, Warehouse & beyond`,
        `  power [contract <#> | upgrade <#>]  Switch utility rates or upgrade circuit capacity`,
        `  cool [compare | add <type> | sell]  Install fans, AC, liquid loops or chillers`,
        `  rooms | room <#> | move <#> <rm#>   Place hot rigs into cooler/quiet facility zones`,
        `  research [done | start <#>]         Unlock GPUs, ASICs, undervolting, immersion & more`,
        ...(unlockedSys.staff
          ? [`  staff | hire <role> | train <#>    Recruit Technicians, Electricians, Managers, Engineers`]
          : []),
      ].join('\n'),
    };
  }

  if (topic === 'market' || topic === 'coins' || topic === 'exchange' || topic === 'corp') {
    return {
      heading: 'HELP · MARKET, COINS, CONTRACTS & CONGLOMERATE',
      body: [
        `  market | forecast [COIN] | chart    Inspect spot prices, halvings & regime cycles`,
        `  coins | unlock <COIN>               Compare mining yields & unlock higher-tier networks`,
        `  wallet                              View held coins & cost basis`,
        ...(unlockedSys.exchange
          ? [`  exchange [buy|sell|limit|short]    Spot trading, limit orders & margin shorts`]
          : []),
        ...(unlockedSys.contracts
          ? [`  contracts | contract accept <#>    Take enterprise SLA & hash delivery contracts`]
          : []),
        `  corp | hq | acquire                 Corporate acquisitions & subsidiary synergies (Gen 5+)`,
      ].join('\n'),
    };
  }

  // Clean, newcomer-focused overview for Guided mode (with pointer to "help all")
  const unlockSummary =
    lockedUpcoming.length > 0
      ? [
          '',
          `  UPCOMING GUIDED UNLOCKS (${lockedUpcoming.length} staged):`,
          `    ${unlockedSys.unlockNotes[lockedUpcoming[0][0]]}.`,
          `    Run "guide" for the checklist, or "mode veteran" to unlock everything early.`,
        ]
      : [];

  return {
    heading: `QUICK COMMAND GUIDE (${onboardingMode} MODE)`,
    body: [
      `  CORE LOOP`,
      `    status                        Check cash, rigs, power load & billing countdown`,
      `    step [1..5] | pause | resume  Advance simulation steps (Career manual burst max: ${MANUAL_STEP_CAPACITY})`,
      `    objectives | guide            View current milestone goals & cash/RP rewards`,
      `    event | decide <1|2|3>        Respond to active facility or market events`,
      '',
      `  HARDWARE, COOLING & UPGRADES`,
      `    rigs | inspect <#>            Check rig health, temp & part diagnostics`,
      `    build rig | presets           Assemble custom hardware or quick-build presets`,
      `    usedmarket                    Browse discounted used & refurbished rigs`,
      `    repair all | repaste all      Fix worn parts or lower rig temperatures`,
      `    research | research start <#> Unlock GPUs, ASICs, cooling & efficiency upgrades`,
      `    facilities | power | cool     Expand your site, grid limit & room airflow`,
      `    rescue                        Emergency recovery grant if broke with no working rigs`,
      '',
      `  MARKETS & LEARNING`,
      `    market | coins | wallet       Track crypto prices, algorithms & coin balances`,
      `    tutorial | codex [topic]      Interactive lessons & mechanics encyclopedia`,
      '',
      `  MORE REFERENCE SECTIONS`,
      `    help hardware | help facility | help market | help all (full manual)`,
      ...unlockSummary,
    ].join('\n'),
  };
}
