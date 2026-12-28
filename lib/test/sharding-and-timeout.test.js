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
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cypress-parallel-shard-'));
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
  delete env.CY_PARALLEL_TIMEOUT_GRACE_MS;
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

describe('multi-machine sharding and per-thread timeout', { concurrency: true }, () => {
  it('parseShard validates valid ranges and rejects malformed inputs (#76)', async () => {
    const { cwd } = makeTempWorkspace();
    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
      const { parseShard } = require(${JSON.stringify(SETTINGS_PATH)});

      assert.equal(parseShard(undefined), null);
      assert.equal(parseShard(null), null);
      assert.equal(parseShard(''), null);
      assert.deepEqual(parseShard('1/3'), { index: 1, total: 3 });
      assert.deepEqual(parseShard('3/3'), { index: 3, total: 3 });
      assert.deepEqual(parseShard('1/1'), { index: 1, total: 1 });
      assert.deepEqual(parseShard(' 2/4 '), { index: 2, total: 4 });

      for (const bad of ['0/3', '4/3', '1/0', 'abc', '1/2/3', '-1/2']) {
        assert.throws(() => parseShard(bad), /Invalid --shard value/);
      }
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it('selectShardSuites produces disjoint, complete, balanced, order-invariant shards (#76)', async () => {
    const { cwd } = makeTempWorkspace();
    const weightsPath = path.join(cwd, 'weights.json');
    fs.writeFileSync(
      weightsPath,
      JSON.stringify({
        'specs/a.cy.js': { time: 9000, weight: 90 },
        'specs/b.cy.js': { time: 6000, weight: 60 },
        'specs/c.cy.js': { time: 5000, weight: 50 },
        'specs/d.cy.js': { time: 4000, weight: 40 },
        'specs/e.cy.js': { time: 2000, weight: 20 }
      })
    );

    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit', '-w', ${JSON.stringify(weightsPath)}];
      const { selectShardSuites } = require(${JSON.stringify(TEST_SUITES_PATH)});

      const specsA = ['specs/a.cy.js', 'specs/b.cy.js', 'specs/c.cy.js', 'specs/d.cy.js', 'specs/e.cy.js'];
      const specsB = ['specs/e.cy.js', 'specs/c.cy.js', 'specs/a.cy.js', 'specs/d.cy.js', 'specs/b.cy.js'];

      const s1 = selectShardSuites(specsA, { index: 1, total: 2 });
      const s2 = selectShardSuites(specsA, { index: 2, total: 2 });

      assert.deepEqual(selectShardSuites(specsB, { index: 1, total: 2 }), s1);
      assert.deepEqual(selectShardSuites(specsB, { index: 2, total: 2 }), s2);

      const combined = [...s1, ...s2].sort();
      assert.deepEqual(combined, specsA);
      assert.equal(new Set(combined).size, specsA.length);
      assert.deepEqual(s1, ['specs/a.cy.js', 'specs/d.cy.js']);
      assert.deepEqual(s2, ['specs/b.cy.js', 'specs/c.cy.js', 'specs/e.cy.js']);
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it(
    'runs disjoint spec halves for --shard 1/2 and 2/2 and exits 0 cleanly on an empty shard (#76)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const specIdx = args.indexOf('--spec');
const specList = specIdx !== -1 ? args[specIdx + 1].split(',') : [];
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
const logFile = process.env.RAN_SPECS_LOG;
if (logFile) {
  fs.appendFileSync(logFile, specList.join('\\n') + '\\n');
}
for (const s of specList) {
  const clean = s.replace(/\\\\/g, '/');
  fs.writeFileSync(
    path.join(resultsDir, clean.replace(/\\//g, '_') + '.json'),
    JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: clean })
  );
}
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'a.cy.js'), '// a\n');
      fs.writeFileSync(path.join(cwd, 'specs', 'b.cy.js'), '// b\n');

      const log1 = path.join(cwd, 'shard1.txt');
      const log2 = path.join(cwd, 'shard2.txt');
      const weightsPath = path.join(cwd, 'weights.json');

      const r1 = await runNode(
        [CLI_PATH, '-s', 'cy:ok', '-t', '1', '-d', 'specs/*.cy.js', '--shard', '1/2', '--startDelay', '0', '-w', weightsPath],
        { cwd, env: buildCleanEnv(binDir, { RAN_SPECS_LOG: log1 }) }
      );
      const r2 = await runNode(
        [CLI_PATH, '-s', 'cy:ok', '-t', '1', '-d', 'specs/*.cy.js', '--shard', '2/2', '--startDelay', '0', '-w', weightsPath],
        { cwd, env: buildCleanEnv(binDir, { RAN_SPECS_LOG: log2 }) }
      );
      const r3 = await runNode(
        [CLI_PATH, '-s', 'cy:ok', '-t', '2', '-d', 'specs/*.cy.js', '--shard', '3/3', '--startDelay', '0', '-w', weightsPath],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(r1.code, 0, r1.stderr + r1.stdout);
      assert.equal(r2.code, 0, r2.stderr + r2.stdout);
      assert.equal(r3.code, 0, r3.stderr + r3.stdout);

      const ran1 = fs.readFileSync(log1, 'utf8').trim().split('\n');
      const ran2 = fs.readFileSync(log2, 'utf8').trim().split('\n');
      assert.deepEqual([...ran1, ...ran2].sort(), ['specs/a.cy.js', 'specs/b.cy.js']);
      assert.match(r1.stdout, /Shard 1\/2: running 1 of 2 test suite\(s\)\./);
      assert.match(r2.stdout, /Shard 2\/2: running 1 of 2 test suite\(s\)\./);
      assert.match(r3.stdout, /No test suites to run for shard 3\/3\./);
    }
  );

  it('parseDurationMs parses supported units and rejects invalid values (#213)', async () => {
    const { cwd } = makeTempWorkspace();
    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
      const { parseDurationMs } = require(${JSON.stringify(SETTINGS_PATH)});

      assert.equal(parseDurationMs(undefined), 0);
      assert.equal(parseDurationMs(''), 0);
      assert.equal(parseDurationMs('0'), 0);
      assert.equal(parseDurationMs('500'), 500);
      assert.equal(parseDurationMs('500ms'), 500);
      assert.equal(parseDurationMs('30s'), 30000);
      assert.equal(parseDurationMs('1.5m'), 90000);
      assert.equal(parseDurationMs('1h'), 3600000);

      for (const bad of ['-5s', 'abc', '10d', '5 s']) {
        assert.throws(() => parseDurationMs(bad), /Invalid --timeout value/);
      }
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it(
    'terminates a hung worker with SIGTERM after --timeout and allows fast workers to succeed (#213)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const specIdx = args.indexOf('--spec');
const spec = specIdx !== -1 ? args[specIdx + 1] : '';
if (spec.includes('hung.cy.js')) {
  setTimeout(() => {}, 15000);
} else {
  const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
  fs.writeFileSync(
    path.join(resultsDir, 'specs_fast.cy.js.json'),
    JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 50, file: 'specs/fast.cy.js' })
  );
}
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'hung.cy.js'), '// hung\n');
      fs.writeFileSync(path.join(cwd, 'specs', 'fast.cy.js'), '// fast\n');

      const fastRes = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '1',
          '--spec',
          'specs/fast.cy.js',
          '--timeout',
          '30s',
          '--startDelay',
          '0',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      assert.equal(fastRes.code, 0, fastRes.stderr + fastRes.stdout);

      const start = Date.now();
      const hungRes = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:hung',
          '-t',
          '1',
          '--spec',
          'specs/hung.cy.js',
          '--timeout',
          '400ms',
          '--strictMode=false',
          '--startDelay',
          '0',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      const elapsedMs = Date.now() - start;

      assert.equal(hungRes.code, 1, hungRes.stderr + hungRes.stdout);
      assert.equal(elapsedMs < 10000, true, `Expected quick timeout exit, got ${elapsedMs}ms`);
      assert.match(hungRes.stderr, /Thread 1 timed out after 400ms \(specs: specs\/hung\.cy\.js\)\. Sending SIGTERM\.\.\./);
      assert.match(hungRes.stderr, /timeout after 400ms/);
    }
  );

  it(
    'escalates from SIGTERM to SIGKILL when a hung worker ignores SIGTERM (#213)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
process.on('SIGTERM', () => {});
setInterval(() => {}, 1000);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'stubborn.cy.js'), '// stubborn\n');

      const start = Date.now();
      const res = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:stubborn',
          '-t',
          '1',
          '--spec',
          'specs/stubborn.cy.js',
          '--timeout',
          '4s',
          '--strictMode=false',
          '--startDelay',
          '0',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        {
          cwd,
          env: buildCleanEnv(binDir, { CY_PARALLEL_TIMEOUT_GRACE_MS: '250' })
        }
      );
      const elapsedMs = Date.now() - start;

      assert.equal(res.code, 1, res.stderr + res.stdout);
      assert.equal(elapsedMs < 15000, true, `Expected fast SIGKILL escalation, got ${elapsedMs}ms`);
      assert.match(res.stderr, /Sending SIGTERM\.\.\./);
      assert.match(res.stderr, /did not exit after SIGTERM, sending SIGKILL\.\.\./);
      assert.match(res.stderr, /timeout after 4000ms/);
    }
  );
});
