const fs = require('fs');
const os = require('os');
const path = require('path');
const yargs = require('yargs');

function resolveThreadCount(rawThreads) {
  if (rawThreads === undefined || rawThreads === null || rawThreads === '') {
    return 2;
  }
  if (String(rawThreads).toLowerCase() === 'auto') {
    const count =
      typeof os.availableParallelism === 'function'
        ? os.availableParallelism()
        : os.cpus().length;
    return Math.max(1, count || 1);
  }
  const parsed = Number(rawThreads);
  if (Number.isFinite(parsed) && parsed >= 1) {
    return Math.floor(parsed);
  }
  return 2;
}

function splitShellArgs(input, depth = 0) {
  if (!input || typeof input !== 'string') {
    return [];
  }
  const args = [];
  let current = '';
  let quote = null;
  let escaping = false;
  let hasToken = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (escaping) {
      current += ch;
      escaping = false;
      hasToken = true;
      continue;
    }

    if (ch === '\\' && quote !== "'") {
      escaping = true;
      hasToken = true;
      continue;
    }

    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (hasToken) {
        args.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (escaping) {
    current += '\\';
  }
  if (hasToken) {
    args.push(current);
  }

  const trimmedInput = input.trim();
  if (
    depth === 0 &&
    args.length === 1 &&
    trimmedInput.length >= 2 &&
    ((trimmedInput.startsWith('"') && trimmedInput.endsWith('"')) ||
      (trimmedInput.startsWith("'") && trimmedInput.endsWith("'"))) &&
    /^-\S*\s+/.test(args[0])
  ) {
    return splitShellArgs(args[0], depth + 1);
  }

  return args;
}

function resolveDefaultSpecsDir(cwd = process.cwd()) {
  if (fs.existsSync(path.join(cwd, 'cypress', 'e2e'))) {
    return 'cypress/e2e/**/*.cy.{js,jsx,ts,tsx}';
  }
  if (fs.existsSync(path.join(cwd, 'cypress', 'integration'))) {
    return 'cypress/integration';
  }
  return 'cypress/e2e/**/*.cy.{js,jsx,ts,tsx}';
}

function parseShard(rawShard) {
  if (rawShard === undefined || rawShard === null || rawShard === '') {
    return null;
  }
  const match = String(rawShard).trim().match(/^(\d+)\/(\d+)$/);
  if (!match) {
    throw new Error(
      `Invalid --shard value "${rawShard}". Expected "<index>/<total>" with 1 <= index <= total (e.g. 1/3).`
    );
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (total < 1 || index < 1 || index > total) {
    throw new Error(
      `Invalid --shard value "${rawShard}". Expected "<index>/<total>" with 1 <= index <= total (e.g. 1/3).`
    );
  }
  return { index, total };
}

function parseDurationMs(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return 0;
  }
  const match = String(rawValue)
    .trim()
    .match(/^(\d+(?:\.\d+)?)(ms|s|m|h)?$/i);
  if (!match) {
    throw new Error(
      `Invalid --timeout value "${rawValue}". Expected a non-negative duration such as 60000, 300s, 10m, or 1h.`
    );
  }
  const amount = Number(match[1]);
  const unit = (match[2] || 'ms').toLowerCase();
  const multipliers = {
    ms: 1,
    s: 1000,
    m: 60000,
    h: 3600000
  };
  const ms = Math.round(amount * multipliers[unit]);
  if (!Number.isFinite(ms) || ms < 0) {
    throw new Error(
      `Invalid --timeout value "${rawValue}". Expected a non-negative duration such as 60000, 300s, 10m, or 1h.`
    );
  }
  return ms;
}

function parseNonNegativeInt(rawValue, flagName, defaultValue = 0) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return defaultValue;
  }
  const num = Number(rawValue);
  if (!Number.isInteger(num) || num < 0) {
    throw new Error(
      `Invalid --${flagName} value "${rawValue}". Expected a non-negative integer (e.g. 1 or 2).`
    );
  }
  return num;
}

const argv = yargs
  .parserConfiguration({
    'duplicate-arguments-array': false,
    'populate--': true
  })
  .option('script', {
    alias: 's',
    type: 'string',
    description: 'Your npm Cypress command'
  })
  .option('threads', {
    alias: 't',
    description: 'Number of threads (or "auto" to match available CPUs)'
  })
  .option('verbose', {
    alias: 'v',
    type: 'boolean',
    description: 'Execute with verbose logging'
  })
  .option('bail', {
    alias: 'b',
    type: 'boolean',
    description: 'Exit on first suite finishing with errors'
  })
  .option('specsDir', {
    alias: 'd',
    type: 'string',
    description: 'Comma-separated Cypress spec directories or a glob pattern'
  })
  .option('spec', {
    type: 'array',
    description: 'List of Cypress spec paths'
  })
  .option('args', {
    alias: 'a',
    type: 'string',
    description: 'Your npm Cypress command arguments'
  })
  .option('startDelay', {
    type: 'number',
    default: 2000,
    description:
      'Delay in ms between starting worker threads (thread 1 starts immediately)'
  })
  .option('resultsDir', {
    type: 'string',
    description:
      'Directory to store per-spec JSON results (defaults to a cleaned temp dir)'
  })
  .option('keepResults', {
    type: 'boolean',
    default: false,
    description:
      'Keep generated temporary results and reporter config after run'
  })
  .option('logMode', {
    type: 'string',
    choices: ['prefix', 'buffer', 'inherit'],
    default: 'prefix',
    description:
      'Output mode for parallel worker logs: prefix, buffer, or inherit'
  })
  .option('reporter', {
    alias: 'r',
    type: 'string',
    description: 'Reporter to pass to Cypress'
  })
  .option('reporterModulePath', {
    alias: 'n',
    type: 'string',
    description: 'Reporter module path'
  })
  .option('reporterOptions', {
    alias: 'o',
    type: 'string',
    description: 'Reporter options'
  })
  .option('reporterOptionsPath', {
    alias: 'p',
    type: 'string',
    description: 'Reporter options path'
  })
  .option('strictMode', {
    alias: 'm',
    type: 'boolean',
    default: true,
    description: 'Strict mode checks'
  })
  .option('weightsJson', {
    alias: 'w',
    type: 'string',
    description: 'Parallel weights json file'
  })
  .option('updateWeights', {
    type: 'boolean',
    default: true,
    description:
      'Update the parallel weights json file after the run (use --no-updateWeights to disable)'
  })
  .option('shard', {
    type: 'string',
    description:
      'Run a deterministic weighted subset of specs for multi-machine CI (e.g. 1/3)'
  })
  .option('timeout', {
    type: 'string',
    description:
      'Per-thread timeout (e.g. 10m, 300s, 60000ms; 0 disables)'
  })
  .option('group', {
    type: 'array',
    description:
      'Directory or glob pattern(s) of specs that must run sequentially on the same thread'
  })
  .option('retries', {
    type: 'string',
    description:
      'Number of times to automatically re-run failed or crashed specs (default: 0)'
  }).argv;

if (!argv.script) {
  throw new Error('Expected command, e.g.: cypress-parallel -s <cypress-script>');
}

const COLORS = [
  '\x1b[32m',
  '\x1b[36m',
  '\x1b[29m',
  '\x1b[33m',
  '\x1b[37m',
  '\x1b[38m',
  '\x1b[39m',
  '\x1b[40m'
];

const runTempDir = path.join(
  os.tmpdir(),
  `cypress-parallel-${process.pid}-${Date.now()}`
);

const resultsDir = argv.resultsDir
  ? path.resolve(argv.resultsDir)
  : path.join(runTempDir, 'runner-results');

function extractRawArgsOption(rawArgv) {
  for (let i = 0; i < rawArgv.length; i++) {
    const token = rawArgv[i];
    if (token === '--') break;
    if ((token === '-a' || token === '--args') && i + 1 < rawArgv.length) {
      return rawArgv[i + 1];
    }
    if (token.startsWith('--args=')) {
      return token.slice('--args='.length);
    }
    if (token.startsWith('-a=')) {
      return token.slice('-a='.length);
    }
  }
  return undefined;
}

const rawArgsValue =
  argv.args || extractRawArgsOption(process.argv.slice(2));

const settings = {
  threadCount: resolveThreadCount(argv.threads),
  testSuitesPath: argv.specsDir ? argv.specsDir : resolveDefaultSpecsDir(),
  testSuitesPaths: argv.spec ? argv.spec : undefined,
  shouldBail: argv.bail ? argv.bail : false,
  isVerbose: argv.verbose ? argv.verbose : false,
  weightsJSON: argv.weightsJson
    ? argv.weightsJson
    : 'cypress/parallel-weights.json',
  updateWeights: argv.updateWeights !== false,
  shard: parseShard(argv.shard),
  threadTimeoutMs: parseDurationMs(argv.timeout),
  specGroups: Array.isArray(argv.group)
    ? argv.group.map(String).filter(Boolean)
    : [],
  retries: parseNonNegativeInt(argv.retries, 'retries', 0),
  defaultWeight: 1,
  startDelay:
    typeof argv.startDelay === 'number' && argv.startDelay >= 0
      ? argv.startDelay
      : 2000,
  resultsDir,
  isCustomResultsDir: Boolean(argv.resultsDir),
  runTempDir,
  keepResults: Boolean(argv.keepResults),
  logMode: argv.logMode || 'prefix',
  reporter: argv.reporter,
  reporterModulePath: argv.reporterModulePath
    ? argv.reporterModulePath
    : 'cypress-multi-reporters',
  reporterOptions: argv.reporterOptions,
  reporterOptionsPath: argv.reporterOptionsPath,
  script: argv.script,
  strictMode: argv.strictMode,
  scriptArguments: [
    ...splitShellArgs(rawArgsValue),
    ...(argv['--'] || []).map(String)
  ]
};

process.env.CY_PARALLEL_SETTINGS = JSON.stringify(settings);
process.env.CY_PARALLEL_RESULTS_DIR = settings.resultsDir;

module.exports = {
  settings,
  COLORS,
  resolveThreadCount,
  splitShellArgs,
  resolveDefaultSpecsDir,
  parseShard,
  parseDurationMs,
  parseNonNegativeInt
};
