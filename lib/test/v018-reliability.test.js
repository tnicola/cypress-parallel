'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LIB_DIR = path.resolve(__dirname, '..');
const CLI_PATH = path.join(LIB_DIR, 'cli.js');
const UTILITY_PATH = path.join(LIB_DIR, 'utility.js');
const SIMPLE_REPORTER_PATH = path.join(LIB_DIR, 'simple-spec.reporter.js');
const JSON_REPORTER_PATH = path.join(LIB_DIR, 'json-stream.reporter.js');
const IS_WIN = process.platform === 'win32';

const tempDirs = [];

function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

function makeTempWorkspace(fakeNpmScript) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cypress-parallel-v018-'));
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

describe('v0.18 weights and reporter reliability', { concurrency: true }, () => {
  it('merges partial weights with EMA smoothing, sorts keys, and skips rewriting when unchanged (#180)', async () => {
    const { cwd } = makeTempWorkspace();
    const weightsPath = path.join(cwd, 'weights.json');
    fs.writeFileSync(
      weightsPath,
      JSON.stringify(
        {
          'specs/z.cy.js': { time: 1000, weight: 10 },
          'specs/a.cy.js': { time: 2000, weight: 20 }
        },
        null,
        2
      ) + '\n'
    );

    const code = `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit', '-w', ${JSON.stringify(weightsPath)}];
      const { generateWeightsFile } = require(${JSON.stringify(UTILITY_PATH)});

      generateWeightsFile({ 'specs/a.cy.js': { time: 3000, weight: 0 } }, 3000, 10);
      const merged = JSON.parse(fs.readFileSync(${JSON.stringify(weightsPath)}, 'utf8'));
      assert.deepEqual(Object.keys(merged), ['specs/a.cy.js', 'specs/z.cy.js']);
      assert.equal(merged['specs/a.cy.js'].time, Math.round(2000 * 0.7 + 3000 * 0.3));
      assert.equal(merged['specs/z.cy.js'].time, 1000);

      const mtimeBefore = fs.statSync(${JSON.stringify(weightsPath)}).mtimeMs;
      generateWeightsFile({ 'specs/a.cy.js': { time: merged['specs/a.cy.js'].time, weight: 0 } }, 2300, 10);
      const mtimeAfter = fs.statSync(${JSON.stringify(weightsPath)}).mtimeMs;
      assert.equal(mtimeAfter, mtimeBefore);
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /Weights file generated\./);
    assert.match(result.stdout, /Weights file unchanged\./);
  });

  it(
    'leaves existing weights untouched and skips creating one with --no-updateWeights (#180)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync(
  path.join(resultsDir, 'specs_a.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 500, file: 'specs/a.cy.js' })
);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'a.cy.js'), '// a\n');

      const existingPath = path.join(cwd, 'existing-weights.json');
      const originalContent = '{\n  "specs/a.cy.js": {\n    "time": 123,\n    "weight": 10\n  }\n}\n';
      fs.writeFileSync(existingPath, originalContent);

      const existingRes = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '1',
          '-d',
          'specs/*.cy.js',
          '--startDelay',
          '0',
          '-w',
          existingPath,
          '--no-updateWeights'
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      assert.equal(existingRes.code, 0, existingRes.stderr + existingRes.stdout);
      assert.equal(fs.readFileSync(existingPath, 'utf8'), originalContent);

      const absentPath = path.join(cwd, 'absent-weights.json');
      const absentRes = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '1',
          '-d',
          'specs/*.cy.js',
          '--startDelay',
          '0',
          '-w',
          absentPath,
          '--no-updateWeights'
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      assert.equal(absentRes.code, 0, absentRes.stderr + absentRes.stdout);
      assert.equal(fs.existsSync(absentPath), false);
    }
  );

  it('prints test.err.message by default in simple-spec reporter and stack when verbose', async () => {
    const { cwd } = makeTempWorkspace();
    const script = `
      const EventEmitter = require('node:events');
      const SimpleSpec = require(${JSON.stringify(SIMPLE_REPORTER_PATH)});
      const runner = new EventEmitter();
      runner.suite = { file: 'specs/a.cy.js' };
      new SimpleSpec(runner);
      runner.emit('suite', { title: 'Login', parent: { title: '' } });
      runner.emit('fail', {
        title: 'rejects wrong password',
        err: { message: 'Expected 401 to equal 200', stack: 'AssertionError: Expected 401 to equal 200\\n    at specs/a.cy.js:10:5' }
      });
    `;

    const normalRes = await runNode(['-e', script], {
      cwd,
      env: buildCleanEnv('', { CY_PARALLEL_SETTINGS: JSON.stringify({ isVerbose: false }) })
    });
    assert.equal(normalRes.code, 0, normalRes.stderr + normalRes.stdout);
    const cleanNormal = stripAnsi(normalRes.stdout);
    assert.match(cleanNormal, /Login - rejects wrong password \(specs\/a\.cy\.js\)/);
    assert.match(cleanNormal, /Expected 401 to equal 200/);
    assert.doesNotMatch(cleanNormal, /at specs\/a\.cy\.js:10:5/);

    const verboseRes = await runNode(['-e', script], {
      cwd,
      env: buildCleanEnv('', { CY_PARALLEL_SETTINGS: JSON.stringify({ isVerbose: true }) })
    });
    assert.equal(verboseRes.code, 0, verboseRes.stderr + verboseRes.stdout);
    const cleanVerbose = stripAnsi(verboseRes.stdout);
    assert.match(cleanVerbose, /at specs\/a\.cy\.js:10:5/);
  });

  it('writes json-stream results atomically on end and skips .tmp or corrupt .json files in collectResults (#173)', async () => {
    const { cwd } = makeTempWorkspace();
    const resultsDir = path.join(cwd, 'runner-results');
    const code = `
      const assert = require('node:assert/strict');
      const EventEmitter = require('node:events');
      const fs = require('node:fs');
      const path = require('node:path');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
      const JSONStreamCustom = require(${JSON.stringify(JSON_REPORTER_PATH)});
      const { collectResults } = require(${JSON.stringify(UTILITY_PATH)});

      const runner = new EventEmitter();
      runner.suite = { file: 'specs/a.cy.js' };
      new JSONStreamCustom(runner);
      runner.emit('start');
      runner.emit('suite', { root: false });
      runner.emit('pass');
      runner.emit('test end');
      runner.emit('suite end');
      assert.equal(fs.existsSync(${JSON.stringify(resultsDir)}), false);

      runner.emit('end');
      const filesAfterEnd = fs.readdirSync(${JSON.stringify(resultsDir)});
      assert.deepEqual(filesAfterEnd, ['specs_a.cy.js.json']);

      fs.writeFileSync(path.join(${JSON.stringify(resultsDir)}, 'partial.json.123.tmp'), '{"broken":');
      fs.writeFileSync(path.join(${JSON.stringify(resultsDir)}, 'corrupt.json'), '{"suites":1');
      fs.writeFileSync(path.join(${JSON.stringify(resultsDir)}, 'missing-file.json'), '{"suites":1}');

      const results = collectResults(${JSON.stringify(resultsDir)});
      assert.equal(results.size, 1);
      assert.equal(results.get('specs/a.cy.js').passes, 1);
    `;

    const result = await runNode(['-e', code], {
      cwd,
      env: buildCleanEnv('', { CY_PARALLEL_RESULTS_DIR: resultsDir })
    });
    assert.equal(result.code, 0, result.stderr + result.stdout);
    assert.match(result.stderr, /Skipping unreadable result file corrupt\.json/);
    assert.match(result.stderr, /Skipping unreadable result file missing-file\.json: missing file field/);
  });
});
