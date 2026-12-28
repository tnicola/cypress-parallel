'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LIB_DIR = path.resolve(__dirname, '..');
const CLI_PATH = path.join(LIB_DIR, 'cli.js');
const SETTINGS_PATH = path.join(LIB_DIR, 'settings.js');
const TEST_SUITES_PATH = path.join(LIB_DIR, 'test-suites.js');
const IS_WIN = process.platform === 'win32';

const tempDirs = [];

function makeTempWorkspace(fakeNpmScript) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cypress-parallel-rg-'));
  tempDirs.push(cwd);

  const binDir = path.join(cwd, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  if (fakeNpmScript !== undefined && !IS_WIN) {
    fs.writeFileSync(path.join(binDir, 'npm'), fakeNpmScript, { mode: 0o755 });
  }

  return { cwd, binDir };
}

function buildCleanEnv(pathValue, extra = {}) {
  const env = { ...process.env, PATH: pathValue };
  delete env.npm_config_user_agent;
  delete env.npm_package_json;
  delete env.CY_PARALLEL_SETTINGS;
  delete env.CY_PARALLEL_RESULTS_DIR;
  return { ...env, ...extra };
}

function runNode(args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      resolve({ code, signal, stdout, stderr });
    });
  });
}

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('spec groups (--group) and automatic retries (--retries)', { concurrency: true }, () => {
  it('matchesGlobPattern handles directory prefixes, recursive globs, braces, and backslashes (#63)', async () => {
    const { cwd } = makeTempWorkspace();
    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
      const { matchesGlobPattern } = require(${JSON.stringify(TEST_SUITES_PATH)});

      assert.equal(matchesGlobPattern('specs/billing/a.cy.js', 'specs/billing'), true);
      assert.equal(matchesGlobPattern('specs/billing/sub/b.cy.js', 'specs/billing/'), true);
      assert.equal(matchesGlobPattern('specs/billing-other/a.cy.js', 'specs/billing'), false);
      assert.equal(matchesGlobPattern('specs\\\\billing\\\\a.cy.js', 'specs/billing/**/*.cy.js'), true);
      assert.equal(matchesGlobPattern('specs/billing/sub/a.cy.js', 'specs/billing/**/*.cy.js'), true);
      assert.equal(matchesGlobPattern('specs/auth/a.cy.ts', 'specs/{auth,billing}/*.cy.{js,ts}'), true);
      assert.equal(matchesGlobPattern('specs/home/a.cy.js', 'specs/{auth,billing}/*.cy.{js,ts}'), false);
      assert.equal(matchesGlobPattern('specs/a1.cy.js', 'specs/a?.cy.js'), true);
      assert.equal(matchesGlobPattern('specs/a12.cy.js', 'specs/a?.cy.js'), false);
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it('keeps --group specs on the same shard and same thread without emitting empty threads (#63)', async () => {
    const { cwd } = makeTempWorkspace();
    const weightsPath = path.join(cwd, 'weights.json');
    fs.writeFileSync(
      weightsPath,
      JSON.stringify({
        'specs/billing/a.cy.js': { time: 5000, weight: 50 },
        'specs/billing/b.cy.js': { time: 4000, weight: 40 },
        'specs/auth.cy.js': { time: 3000, weight: 30 },
        'specs/home.cy.js': { time: 2000, weight: 20 }
      })
    );

    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit', '-t', '4', '-w', ${JSON.stringify(weightsPath)}, '--group', 'specs/billing'];
      const { distributeTestsByWeight, selectShardSuites } = require(${JSON.stringify(TEST_SUITES_PATH)});

      const specs = [
        'specs/billing/b.cy.js',
        'specs/auth.cy.js',
        'specs/billing/a.cy.js',
        'specs/home.cy.js'
      ];

      const threads = distributeTestsByWeight(specs);
      assert.equal(threads.length, 3);
      assert.deepEqual(threads[0].list, ['specs/billing/a.cy.js', 'specs/billing/b.cy.js']);
      assert.equal(threads.every((t) => t.list.length > 0), true);

      const s1 = selectShardSuites(specs, { index: 1, total: 2 });
      const s2 = selectShardSuites(specs, { index: 2, total: 2 });
      assert.deepEqual(s1, ['specs/billing/a.cy.js', 'specs/billing/b.cy.js']);
      assert.deepEqual(s2.sort(), ['specs/auth.cy.js', 'specs/home.cy.js']);
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it(
    'runs --group specs sequentially on one worker while running ungrouped specs on another (#63)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const thread = process.env.CYPRESS_THREAD;
const specIdx = args.indexOf('--spec');
const specList = specIdx !== -1 ? args[specIdx + 1].split(',') : [];
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync('thread-' + thread + '.json', JSON.stringify(specList));
for (const s of specList) {
  const clean = s.replace(/\\\\/g, '/');
  fs.writeFileSync(
    path.join(resultsDir, clean.replace(/\\//g, '_') + '.json'),
    JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: clean })
  );
}
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs', 'billing'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'billing', 'a.cy.js'), '// a\n');
      fs.writeFileSync(path.join(cwd, 'specs', 'billing', 'b.cy.js'), '// b\n');
      fs.writeFileSync(path.join(cwd, 'specs', 'home.cy.js'), '// home\n');

      const res = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '2',
          '-d',
          'specs/**/*.cy.js',
          '--group',
          'specs/billing',
          '--startDelay',
          '0',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(res.code, 0, res.stderr + res.stdout);
      const t1 = JSON.parse(fs.readFileSync(path.join(cwd, 'thread-1.json'), 'utf8'));
      const t2 = JSON.parse(fs.readFileSync(path.join(cwd, 'thread-2.json'), 'utf8'));
      assert.deepEqual(t1, ['specs/billing/a.cy.js', 'specs/billing/b.cy.js']);
      assert.deepEqual(t2, ['specs/home.cy.js']);
    }
  );

  it('parseNonNegativeInt validates non-negative integers and rejects invalid inputs', async () => {
    const { cwd } = makeTempWorkspace();
    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
      const { parseNonNegativeInt } = require(${JSON.stringify(SETTINGS_PATH)});

      assert.equal(parseNonNegativeInt(undefined, 'retries', 0), 0);
      assert.equal(parseNonNegativeInt(null, 'retries', 0), 0);
      assert.equal(parseNonNegativeInt('', 'retries', 0), 0);
      assert.equal(parseNonNegativeInt('0', 'retries', 0), 0);
      assert.equal(parseNonNegativeInt('1', 'retries', 0), 1);
      assert.equal(parseNonNegativeInt('2', 'retries', 0), 2);

      for (const bad of ['-1', '1.5', 'abc', 'NaN']) {
        assert.throws(() => parseNonNegativeInt(bad, 'retries', 0), /Invalid --retries value/);
      }
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it(
    'retries only flaky failing specs with --retries 1 and exits 0 when retry passes',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const specIdx = args.indexOf('--spec');
const specList = specIdx !== -1 ? args[specIdx + 1].split(',') : [];
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
let exitCode = 0;
for (const s of specList) {
  const clean = s.replace(/\\\\/g, '/');
  const countFile = 'count-' + clean.replace(/\\//g, '_') + '.txt';
  const count = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, 'utf8')) + 1 : 1;
  fs.writeFileSync(countFile, String(count));
  const isFlakyFirstRun = clean.includes('flaky.cy.js') && count === 1;
  if (isFlakyFirstRun) exitCode = 1;
  fs.writeFileSync(
    path.join(resultsDir, clean.replace(/\\//g, '_') + '.json'),
    JSON.stringify({
      suites: 1,
      tests: 1,
      passes: isFlakyFirstRun ? 0 : 1,
      pending: 0,
      failures: isFlakyFirstRun ? 1 : 0,
      duration: 100,
      file: clean
    })
  );
}
process.exit(exitCode);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'pass.cy.js'), '// pass\n');
      fs.writeFileSync(path.join(cwd, 'specs', 'flaky.cy.js'), '// flaky\n');

      const res = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:run',
          '-t',
          '2',
          '-d',
          'specs/*.cy.js',
          '--retries',
          '1',
          '--startDelay',
          '0',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(res.code, 0, res.stderr + res.stdout);
      assert.equal(fs.readFileSync(path.join(cwd, 'count-specs_pass.cy.js.txt'), 'utf8'), '1');
      assert.equal(fs.readFileSync(path.join(cwd, 'count-specs_flaky.cy.js.txt'), 'utf8'), '2');
      assert.match(res.stdout, /Retrying 1 failed\/incomplete spec\(s\) \(attempt 1\/1\): specs\/flaky\.cy\.js/);
    }
  );

  it(
    'recovers a crashed/missing spec with --retries 1 and exits 1 when persistent failure exhausts retries',
    { skip: IS_WIN },
    async () => {
      const fakeCrashNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
const flagFile = 'crashed-once.flag';
if (!fs.existsSync(flagFile)) {
  fs.writeFileSync(flagFile, '1');
  process.exit(1);
}
fs.writeFileSync(
  path.join(resultsDir, 'specs_crash.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 80, file: 'specs/crash.cy.js' })
);
`;
      const crashWs = makeTempWorkspace(fakeCrashNpm);
      fs.mkdirSync(path.join(crashWs.cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(crashWs.cwd, 'specs', 'crash.cy.js'), '// crash\n');

      const crashRes = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:crash',
          '-t',
          '1',
          '-d',
          'specs/*.cy.js',
          '--retries',
          '1',
          '--startDelay',
          '0',
          '-w',
          path.join(crashWs.cwd, 'weights.json')
        ],
        { cwd: crashWs.cwd, env: buildCleanEnv(crashWs.binDir) }
      );
      assert.equal(crashRes.code, 0, crashRes.stderr + crashRes.stdout);
      assert.match(crashRes.stdout, /Retrying 1 failed\/incomplete spec\(s\) \(attempt 1\/1\): specs\/crash\.cy\.js/);

      const fakeFailNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
const countFile = 'fail-count.txt';
const count = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, 'utf8')) + 1 : 1;
fs.writeFileSync(countFile, String(count));
fs.writeFileSync(
  path.join(resultsDir, 'specs_bad.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 0, pending: 0, failures: 1, duration: 50, file: 'specs/bad.cy.js' })
);
process.exit(1);
`;
      const failWs = makeTempWorkspace(fakeFailNpm);
      fs.mkdirSync(path.join(failWs.cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(failWs.cwd, 'specs', 'bad.cy.js'), '// bad\n');

      const failRes = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:fail',
          '-t',
          '1',
          '-d',
          'specs/*.cy.js',
          '--retries',
          '1',
          '--startDelay',
          '0',
          '-w',
          path.join(failWs.cwd, 'weights.json')
        ],
        { cwd: failWs.cwd, env: buildCleanEnv(failWs.binDir) }
      );
      assert.equal(failRes.code, 1, failRes.stderr + failRes.stdout);
      assert.equal(fs.readFileSync(path.join(failWs.cwd, 'fail-count.txt'), 'utf8'), '2');
      assert.match(failRes.stderr, /1 test failure\(s\)/);
    }
  );
});
