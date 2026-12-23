'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LIB_DIR = path.resolve(__dirname, '..');
const CLI_PATH = path.join(LIB_DIR, 'cli.js');
const TEST_SUITES_PATH = path.join(LIB_DIR, 'test-suites.js');
const THREAD_PATH = path.join(LIB_DIR, 'thread.js');
const SIMPLE_REPORTER_PATH = path.join(LIB_DIR, 'simple-spec.reporter.js');
const IS_WIN = process.platform === 'win32';

const tempDirs = [];

function makeTempWorkspace(bins = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cypress-parallel-must-'));
  tempDirs.push(cwd);

  const binDir = path.join(cwd, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  if (!IS_WIN) {
    for (const [name, script] of Object.entries(bins)) {
      fs.writeFileSync(path.join(binDir, name), script, { mode: 0o755 });
    }
  }

  return { cwd, binDir };
}

function buildCleanEnv(pathValue, extra = {}) {
  const env = { ...process.env, PATH: pathValue };
  delete env.npm_config_user_agent;
  delete env.npm_package_json;
  delete env.CY_PARALLEL_SETTINGS;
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

describe('PR A MUST fixes', { concurrency: true }, () => {
  it(
    'excludes directories from glob patterns so nested specs run only once (#199)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
RESULTS_DIR="\${CY_PARALLEL_RESULTS_DIR:-runner-results}"
printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":100,"file":"specs/nested/sub/a.cy.js"}' > "\$RESULTS_DIR/specs_nested_sub_a.cy.js.json"
exit 0
`;
      const { cwd, binDir } = makeTempWorkspace({ npm: fakeNpm });
      const nestedDir = path.join(cwd, 'specs', 'nested', 'sub');
      fs.mkdirSync(nestedDir, { recursive: true });
      fs.writeFileSync(path.join(nestedDir, 'a.cy.js'), '// nested spec\n');

      const result = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '3',
          '-d',
          'specs/**',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      assert.match(result.stdout, /^1 test suite\(s\) found\.$/m);
    }
  );

  it(
    'normalizes ./ prefixes for strictMode comparison (#90)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
RESULTS_DIR="\${CY_PARALLEL_RESULTS_DIR:-runner-results}"
printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":100,"file":"specs/a.cy.js"}' > "\$RESULTS_DIR/specs_a.cy.js.json"
exit 0
`;
      const { cwd, binDir } = makeTempWorkspace({ npm: fakeNpm });
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// spec\n');

      const result = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '1',
          '-d',
          './specs/*.cy.js',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      assert.match(result.stdout, /1 test suite\(s\) found\./);
    }
  );

  it(
    'matches absolute and Windows-style result paths in strictMode without partial suffix collisions',
    { skip: IS_WIN },
    async () => {
      const unitCode = `
        const assert = require('node:assert/strict');
        process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
        const { specPathsMatch } = require(${JSON.stringify(TEST_SUITES_PATH)});

        assert.equal(specPathsMatch('specs/a.cy.js', '/repo/specs/a.cy.js'), true);
        assert.equal(specPathsMatch('specs/a.cy.js', 'C:\\\\repo\\\\specs\\\\a.cy.js'), true);
        assert.equal(specPathsMatch('/repo/specs/a.cy.js', './specs/a.cy.js'), true);
        assert.equal(specPathsMatch('specs/a.cy.js', 'specs/foo_a.cy.js'), false);
        assert.equal(specPathsMatch('login.cy.js', 'admin-login.cy.js'), false);
      `;
      const unitRes = await runNode(['-e', unitCode], {
        cwd: os.tmpdir(),
        env: buildCleanEnv('')
      });
      assert.equal(unitRes.code, 0, unitRes.stderr + unitRes.stdout);

      const fakeNpmAbs = `#!/bin/sh
RESULTS_DIR="\${CY_PARALLEL_RESULTS_DIR:-runner-results}"
printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":100,"file":"/repo/specs/a.cy.js"}' > "\$RESULTS_DIR/abs.json"
exit 0
`;
      const absWs = makeTempWorkspace({ npm: fakeNpmAbs });
      fs.mkdirSync(path.join(absWs.cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(absWs.cwd, 'specs', 'a.cy.js'), '// spec\n');

      const absRes = await runNode(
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
          path.join(absWs.cwd, 'weights.json')
        ],
        { cwd: absWs.cwd, env: buildCleanEnv(absWs.binDir) }
      );
      assert.equal(absRes.code, 0, absRes.stderr + absRes.stdout);

      const fakeNpmWin = `#!/bin/sh
RESULTS_DIR="\${CY_PARALLEL_RESULTS_DIR:-runner-results}"
printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":100,"file":"C:\\\\repo\\\\specs\\\\a.cy.js"}' > "\$RESULTS_DIR/win.json"
exit 0
`;
      const winWs = makeTempWorkspace({ npm: fakeNpmWin });
      fs.mkdirSync(path.join(winWs.cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(winWs.cwd, 'specs', 'a.cy.js'), '// spec\n');

      const winRes = await runNode(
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
          path.join(winWs.cwd, 'weights.json')
        ],
        { cwd: winWs.cwd, env: buildCleanEnv(winWs.binDir) }
      );
      assert.equal(winRes.code, 0, winRes.stderr + winRes.stdout);

      const fakeNpmMismatch = `#!/bin/sh
RESULTS_DIR="\${CY_PARALLEL_RESULTS_DIR:-runner-results}"
printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":100,"file":"specs/foo_a.cy.js"}' > "\$RESULTS_DIR/mismatch.json"
exit 0
`;
      const mismatchWs = makeTempWorkspace({ npm: fakeNpmMismatch });
      fs.mkdirSync(path.join(mismatchWs.cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(mismatchWs.cwd, 'specs', 'a.cy.js'), '// spec\n');

      const mismatchRes = await runNode(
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
          path.join(mismatchWs.cwd, 'weights.json')
        ],
        { cwd: mismatchWs.cwd, env: buildCleanEnv(mismatchWs.binDir) }
      );
      assert.equal(mismatchRes.code, 1, mismatchRes.stderr + mismatchRes.stdout);
      assert.match(mismatchRes.stderr, /Found test suites does not match results/);
    }
  );

  it('normalizes Windows/POSIX paths and avoids partial filename weight collisions (#90)', async () => {
    const { cwd } = makeTempWorkspace();
    const weightsPath = path.join(cwd, 'weights.json');
    fs.writeFileSync(
      weightsPath,
      JSON.stringify({
        'cypress\\e2e\\login.cy.js': { time: 9000, weight: 90 },
        'cypress/e2e/fast.cy.js': { time: 1000, weight: 10 }
      })
    );

    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit', '-t', '3', '-w', ${JSON.stringify(weightsPath)}];
      const { normalizeSpecPath, distributeTestsByWeight } = require(${JSON.stringify(TEST_SUITES_PATH)});

      assert.equal(normalizeSpecPath('.\\\\cypress\\\\e2e\\\\a.cy.js'), 'cypress/e2e/a.cy.js');
      assert.equal(normalizeSpecPath('././specs/a.cy.js'), 'specs/a.cy.js');

      const threads = distributeTestsByWeight([
        'cypress/e2e/login.cy.js',
        'cypress/e2e/fast.cy.js',
        'cypress/e2e/admin-login.cy.js'
      ]);
      const bySpec = new Map();
      for (const t of threads) {
        for (const s of t.list) bySpec.set(s, t.weight);
      }
      assert.equal(bySpec.get('cypress/e2e/login.cy.js'), 9000);
      assert.equal(bySpec.get('cypress/e2e/fast.cy.js'), 1000);
      assert.equal(bySpec.get('cypress/e2e/admin-login.cy.js'), 5000);
    `;

    const result = await runNode(['-e', code], { cwd, env: buildCleanEnv('') });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it(
    'kills active sibling workers when --bail triggers',
    { skip: IS_WIN },
    async () => {
      const sentinelFile = 'thread1-survived.flag';
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const thread = process.env.CYPRESS_THREAD;
if (thread === '1') {
  setTimeout(() => {
    fs.writeFileSync(${JSON.stringify(sentinelFile)}, 'should-not-exist');
  }, 15000);
} else {
  process.exit(1);
}
`;
      const { cwd, binDir } = makeTempWorkspace({ npm: fakeNpm });
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// a\n');
      fs.writeFileSync(path.join(specsDir, 'b.cy.js'), '// b\n');

      const start = Date.now();
      const result = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:bail',
          '-t',
          '2',
          '--bail',
          '-d',
          'specs/*.cy.js'
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      const elapsedMs = Date.now() - start;

      assert.equal(result.code, 1, result.stderr + result.stdout);
      assert.match(result.stderr, /BAIL set/);
      assert.equal(elapsedMs < 12000, true, `Expected quick bail exit, got ${elapsedMs}ms`);
      assert.equal(fs.existsSync(path.join(cwd, sentinelFile)), false);
    }
  );

  it('detects npm, yarn, pnpm, and bun (and npm.cmd on win32)', async () => {
    const { cwd } = makeTempWorkspace();
    const code = `
      const assert = require('node:assert/strict');
      process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
      const { detectPackageManagerName, getPackageManager } = require(${JSON.stringify(THREAD_PATH)});

      assert.equal(detectPackageManagerName({}), 'npm');
      assert.equal(detectPackageManagerName({ npm_config_user_agent: 'npm/11.2.0 node/v22.14.0' }), 'npm');
      assert.equal(detectPackageManagerName({ npm_config_user_agent: 'yarn/4.5.0 npm/? node/v22.14.0' }), 'yarn');
      assert.equal(detectPackageManagerName({ npm_config_user_agent: 'pnpm/9.12.0 npm/? node/v22.14.0' }), 'pnpm');
      assert.equal(detectPackageManagerName({ npm_config_user_agent: 'bun/1.1.30 npm/? node/v22.14.0' }), 'bun');

      assert.equal(getPackageManager({}, 'linux'), 'npm');
      assert.equal(getPackageManager({}, 'win32'), 'npm.cmd');
      assert.equal(getPackageManager({ npm_config_user_agent: 'pnpm/9.0.0' }, 'win32'), 'pnpm');
      assert.equal(getPackageManager({ npm_config_user_agent: 'bun/1.1.0' }, 'linux'), 'bun');
      assert.equal(getPackageManager({ npm_config_user_agent: 'yarn/1.22.0' }, 'linux'), 'yarn');
    `;

    const result = await runNode(['-e', code], {
      cwd,
      env: buildCleanEnv('')
    });
    assert.equal(result.code, 0, result.stderr + result.stdout);
  });

  it(
    'invokes pnpm without inserting -- argument when npm_config_user_agent indicates pnpm',
    { skip: IS_WIN },
    async () => {
      const fakePnpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync('pnpm-args.json', JSON.stringify(args));
fs.writeFileSync(
  path.join(resultsDir, 'specs_a.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: 'specs/a.cy.js' })
);
`;
      const { cwd, binDir } = makeTempWorkspace({ pnpm: fakePnpm });
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// spec\n');

      const result = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '1',
          '-d',
          'specs/*.cy.js',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        {
          cwd,
          env: buildCleanEnv(binDir, {
            npm_config_user_agent: 'pnpm/9.0.0 npm/? node/v22.14.0'
          })
        }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      const args = JSON.parse(
        fs.readFileSync(path.join(cwd, 'pnpm-args.json'), 'utf8')
      );
      assert.equal(args[0], 'run');
      assert.equal(args[1], 'cy:ok');
      assert.equal(args.includes('--'), false, `Unexpected -- in ${JSON.stringify(args)}`);
      assert.equal(args.includes('--spec'), true);
    }
  );

  it(
    'parses reporter options with = and flags safely, ignores -o without -r, and loads simple-spec reporter without env',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const repOptIdx = args.indexOf('--reporter-options');
const configFile = repOptIdx !== -1 ? args[repOptIdx + 1].replace(/^configFile=/, '') : '';
fs.writeFileSync('captured-config.json', fs.readFileSync(configFile, 'utf8'));
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync(
  path.join(resultsDir, 'specs_a.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: 'specs/a.cy.js' })
);
`;
      const { cwd, binDir } = makeTempWorkspace({ npm: fakeNpm });
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// spec\n');

      const unitCode = `
        const assert = require('node:assert/strict');
        process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
        const { createReporterOptions } = require(${JSON.stringify(THREAD_PATH)});
        assert.deepEqual(
          createReporterOptions('url=https://a.test?x=1,overwrite,'),
          { url: 'https://a.test?x=1', overwrite: true }
        );
        const SimpleSpec = require(${JSON.stringify(SIMPLE_REPORTER_PATH)});
        assert.equal(typeof SimpleSpec, 'function');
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
          '-o',
          'foo=bar',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );
      assert.equal(cliRes.code, 0, cliRes.stderr + cliRes.stdout);
      const config = JSON.parse(
        fs.readFileSync(path.join(cwd, 'captured-config.json'), 'utf8')
      );
      assert.equal('ReporterOptions' in config, false);
      assert.equal(Object.keys(config).some((k) => k.endsWith('ReporterOptions')), false);
    }
  );

  it(
    'creates nested weights directory and avoids NaN on 0ms total duration (#60)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
RESULTS_DIR="\${CY_PARALLEL_RESULTS_DIR:-runner-results}"
printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":0,"file":"specs/a.cy.js"}' > "\$RESULTS_DIR/specs_a.cy.js.json"
exit 0
`;
      const { cwd, binDir } = makeTempWorkspace({ npm: fakeNpm });
      const specsDir = path.join(cwd, 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// spec\n');

      const weightsRel = 'nested/dir/weights.json';
      const result = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '1',
          '-d',
          'specs/*.cy.js',
          '-w',
          weightsRel
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      const weightsPath = path.join(cwd, weightsRel);
      assert.equal(fs.existsSync(weightsPath), true);
      const weights = JSON.parse(fs.readFileSync(weightsPath, 'utf8'));
      assert.equal(weights['specs/a.cy.js'].weight, 1);
      assert.match(result.stdout, /executed in: [\d.]+s, saved -?[\d.]+s \(~0%\)/);
      assert.equal(result.stdout.includes('NaN'), false, result.stdout);
    }
  );
});
