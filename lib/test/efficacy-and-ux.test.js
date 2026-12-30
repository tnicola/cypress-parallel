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
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cypress-parallel-ux-'));
  tempDirs.push(cwd);

  const binDir = path.join(cwd, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  if (fakeNpmScript !== undefined && !IS_WIN) {
    fs.writeFileSync(path.join(binDir, 'npm'), fakeNpmScript, { mode: 0o755 });
  }

  return { cwd, binDir };
}

function buildCleanEnv(pathValue) {
  const env = { ...process.env, PATH: pathValue };
  delete env.npm_config_user_agent;
  delete env.npm_package_json;
  delete env.CY_PARALLEL_SETTINGS;
  delete env.CY_PARALLEL_RESULTS_DIR;
  return env;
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

describe('PR B efficacy and UX', { concurrency: true }, () => {
  it('schedules by actual duration with median fallback for unknown specs', async () => {
    const { cwd } = makeTempWorkspace();
    const weightsPath = path.join(cwd, 'weights.json');
    fs.writeFileSync(
      weightsPath,
      JSON.stringify({
        'specs/slow.cy.js': { time: 9000, weight: 10 },
        'specs/fast.cy.js': { time: 1000, weight: 1 }
      })
    );

    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit', '-t', '2', '-w', ${JSON.stringify(weightsPath)}];
      const { distributeTestsByWeight } = require(${JSON.stringify(TEST_SUITES_PATH)});

      const threads = distributeTestsByWeight([
        'specs/slow.cy.js',
        'specs/fast.cy.js',
        'specs/new.cy.js'
      ]);
      assert.equal(threads.length, 2);
      assert.deepEqual(threads[0].list, ['specs/slow.cy.js']);
      assert.equal(threads[0].weight, 9000);
      assert.deepEqual(threads[1].list, ['specs/new.cy.js', 'specs/fast.cy.js']);
      assert.equal(threads[1].weight, 6000);
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it(
    'updates weights file even when tests fail',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
RESULTS_DIR="\${CY_PARALLEL_RESULTS_DIR:-runner-results}"
printf '%s\n' '{"suites":1,"tests":1,"passes":0,"pending":0,"failures":1,"duration":250,"file":"specs/a.cy.js"}' > "\$RESULTS_DIR/specs_a.cy.js.json"
exit 1
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// spec\n');

      const weightsPath = path.join(cwd, 'weights.json');
      const result = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:fail',
          '-t',
          '1',
          '-d',
          'specs/*.cy.js',
          '--startDelay',
          '0',
          '-w',
          weightsPath
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 1, result.stderr + result.stdout);
      assert.equal(fs.existsSync(weightsPath), true);
      const weights = JSON.parse(fs.readFileSync(weightsPath, 'utf8'));
      assert.equal(weights['specs/a.cy.js'].time, 250);
      assert.equal(weights['specs/a.cy.js'].weight >= 1, true);
    }
  );

  it(
    'leaves cwd clean by default (#98) and supports --resultsDir (#99)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
RESULTS_DIR="\${CY_PARALLEL_RESULTS_DIR:-runner-results}"
printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":100,"file":"specs/a.cy.js"}' > "\$RESULTS_DIR/specs_a.cy.js.json"
exit 0
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// spec\n');

      const cleanRes = await runNode(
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
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      assert.equal(cleanRes.code, 0, cleanRes.stderr + cleanRes.stdout);
      assert.equal(fs.existsSync(path.join(cwd, 'runner-results')), false);
      assert.equal(
        fs.existsSync(path.join(cwd, 'multi-reporter-config.json')),
        false
      );

      const customRes = await runNode(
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
          '--resultsDir',
          'custom-results',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      assert.equal(customRes.code, 0, customRes.stderr + customRes.stdout);
      assert.equal(
        fs.existsSync(path.join(cwd, 'custom-results', 'specs_a.cy.js.json')),
        true
      );
      assert.equal(
        fs.existsSync(path.join(cwd, 'multi-reporter-config.json')),
        false
      );
    }
  );

  it(
    'supports -t auto and --startDelay 0 with immediate thread start',
    { skip: IS_WIN },
    async () => {
      const { cwd, binDir } = makeTempWorkspace(
        `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const thread = process.env.CYPRESS_THREAD;
fs.writeFileSync('start-' + thread + '.txt', String(Date.now()));
const specIdx = args.indexOf('--spec');
const spec = specIdx !== -1 ? args[specIdx + 1] : '';
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
const file = spec.includes('b.cy.js') ? 'specs/b.cy.js' : 'specs/a.cy.js';
const outName = file.replace(/\\//g, '_') + '.json';
fs.writeFileSync(
  path.join(resultsDir, outName),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 50, file })
);
`
      );
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// a\n');
      fs.writeFileSync(path.join(specsDir, 'b.cy.js'), '// b\n');

      const unitCode = `
        const assert = require('node:assert/strict');
        process.argv = [process.execPath, 'test', '-s', 'cy:unit', '-t', 'auto'];
        const { resolveThreadCount, settings } = require(${JSON.stringify(SETTINGS_PATH)});
        assert.equal(resolveThreadCount('auto') >= 1, true);
        assert.equal(resolveThreadCount('3'), 3);
        assert.equal(settings.threadCount >= 1, true);
      `;
      const unitRes = await runNode(['-e', unitCode], {
        cwd,
        env: buildCleanEnv('')
      });
      assert.equal(unitRes.code, 0, unitRes.stderr + unitRes.stdout);

      const cliRes = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '2',
          '--startDelay',
          '0',
          '-d',
          'specs/*.cy.js',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(cliRes.code, 0, cliRes.stderr + cliRes.stdout);
      const t1 = Number(fs.readFileSync(path.join(cwd, 'start-1.txt'), 'utf8'));
      const t2 = Number(fs.readFileSync(path.join(cwd, 'start-2.txt'), 'utf8'));
      assert.equal(
        Math.abs(t2 - t1) < 1000,
        true,
        `Expected threads to start together with --startDelay 0, delta was ${Math.abs(t2 - t1)}ms`
      );
    }
  );

  it(
    'preserves quoted --args and forwards -- passthrough arguments intact',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
fs.writeFileSync('npm-args.json', JSON.stringify(process.argv.slice(2)));
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync(
  path.join(resultsDir, 'specs_a.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: 'specs/a.cy.js' })
);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// a\n');

      const unitCode = `
        const assert = require('node:assert/strict');
        process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
        const { splitShellArgs } = require(${JSON.stringify(SETTINGS_PATH)});
        assert.deepEqual(
          splitShellArgs('--env grep="smoke tests" --config baseUrl=http://localhost:3000'),
          ['--env', 'grep=smoke tests', '--config', 'baseUrl=http://localhost:3000']
        );
        assert.deepEqual(
          splitShellArgs('"--browser chrome --headless"'),
          ['--browser', 'chrome', '--headless']
        );
        assert.deepEqual(
          splitShellArgs('"--env grep=\\\\"smoke tests\\\\" --headed"'),
          ['--env', 'grep=smoke tests', '--headed']
        );
      `;
      const unitRes = await runNode(['-e', unitCode], {
        cwd,
        env: buildCleanEnv('')
      });
      assert.equal(unitRes.code, 0, unitRes.stderr + unitRes.stdout);

      const cliRes = await runNode(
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
          '-a',
          '--env grep="smoke tests"',
          '-w',
          path.join(cwd, 'weights.json'),
          '--',
          '--browser',
          'firefox',
          '--tag',
          'fast suite'
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      assert.equal(cliRes.code, 0, cliRes.stderr + cliRes.stdout);
      const args = JSON.parse(
        fs.readFileSync(path.join(cwd, 'npm-args.json'), 'utf8')
      );
      assert.deepEqual(args.slice(-6), [
        '--env',
        'grep=smoke tests',
        '--browser',
        'firefox',
        '--tag',
        'fast suite'
      ]);
    }
  );

  it('discovers comma-separated directories without splitting globs (#160)', async () => {
    const { cwd } = makeTempWorkspace();
    const first = 'folder1/a.cy.js';
    const second = 'folder2/sub/b.cy.js';
    const other = 'folder2/c.cy.ts';
    const literal = 'with,comma/d.cy.jsx';
    for (const file of [first, second, other, literal]) {
      fs.mkdirSync(path.join(cwd, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(cwd, file), '');
    }

    const code = `
      const { getTestSuitePaths, normalizeSpecPath } = require(${JSON.stringify(TEST_SUITES_PATH)});
      getTestSuitePaths().then(files => console.log(JSON.stringify(files.map(normalizeSpecPath).sort())));
    `;
    for (const [dirs, expected, ...args] of [
      ['folder1', [first]],
      ['with,comma', [literal]],
      ['folder1,folder2/sub', [first, second]],
      ['folder2, ./folder2/sub', [other, second]],
      ['**/*.{js,ts}', [first, other, second]],
      ['{folder1,folder2}/**/*.cy.js', [first, second]],
      ['missing,dirs', [first], '--spec', first]
    ]) {
      const result = await runNode(
        ['-e', code, 'test', '-s', 'cy:unit', '-d', dirs, ...args],
        { cwd, env: buildCleanEnv('') }
      );
      assert.equal(result.code, 0, result.stderr + result.stdout);
      const files = JSON.parse(result.stdout.trim().split('\n').pop());
      assert.deepEqual(files, expected, dirs);
    }
  });

  it('auto-detects cypress/e2e vs legacy cypress/integration default specsDir', async () => {
    const { cwd } = makeTempWorkspace();
    const e2eDir = path.join(cwd, 'e2e-proj');
    const legacyDir = path.join(cwd, 'legacy-proj');
    const emptyDir = path.join(cwd, 'empty-proj');
    fs.mkdirSync(path.join(e2eDir, 'cypress', 'e2e'), { recursive: true });
    fs.mkdirSync(path.join(legacyDir, 'cypress', 'integration'), {
      recursive: true
    });
    fs.mkdirSync(emptyDir, { recursive: true });

    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
      const { resolveDefaultSpecsDir } = require(${JSON.stringify(SETTINGS_PATH)});
      assert.equal(
        resolveDefaultSpecsDir(${JSON.stringify(e2eDir)}),
        'cypress/e2e/**/*.cy.{js,jsx,ts,tsx}'
      );
      assert.equal(
        resolveDefaultSpecsDir(${JSON.stringify(legacyDir)}),
        'cypress/integration'
      );
      assert.equal(
        resolveDefaultSpecsDir(${JSON.stringify(emptyDir)}),
        'cypress/e2e/**/*.cy.{js,jsx,ts,tsx}'
      );
    `;
    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });
});
