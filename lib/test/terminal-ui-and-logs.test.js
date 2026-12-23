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
const IS_WIN = process.platform === 'win32';

const tempDirs = [];

function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

function makeTempWorkspace(fakeNpmScript) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cypress-parallel-ui-'));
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

describe('PR C terminal UI, logs, and summary', { concurrency: true }, () => {
  it(
    'prefixes multi-line stdout/stderr in default prefix mode without empty trailing prefix',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
process.stdout.write('out line 1\\nout line 2\\n');
process.stderr.write('err line 1\\nerr partial');
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync(
  path.join(resultsDir, 'specs_a.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: 'specs/a.cy.js' })
);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'a.cy.js'), '// a\n');

      const result = await runNode(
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

      assert.equal(result.code, 0, result.stderr + result.stdout);
      const cleanOut = stripAnsi(result.stdout);
      const cleanErr = stripAnsi(result.stderr);
      assert.match(cleanOut, /\[1\/1\] out line 1\n/);
      assert.match(cleanOut, /\[1\/1\] out line 2\n/);
      assert.doesNotMatch(cleanOut, /\[1\/1\] \n/);
      assert.match(cleanErr, /\[1\/1\] err line 1\n/);
      assert.match(cleanErr, /\[1\/1\] err partial\n/);
    }
  );

  it(
    'groups worker output under a thread header in --logMode buffer',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
process.stdout.write('buffered stdout line\\n');
process.stderr.write('buffered stderr line\\n');
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync(
  path.join(resultsDir, 'specs_a.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: 'specs/a.cy.js' })
);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'a.cy.js'), '// a\n');

      const result = await runNode(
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
          '--logMode',
          'buffer',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      const cleanOut = stripAnsi(result.stdout);
      const cleanErr = stripAnsi(result.stderr);
      assert.match(
        cleanOut,
        /\[1\/1\] ── Thread 1\/1 \(specs\/a\.cy\.js\) ──\nbuffered stdout line\n/
      );
      assert.match(cleanErr, /buffered stderr line\n/);
      assert.doesNotMatch(cleanOut, /\[1\/1\] buffered stdout line/);
    }
  );

  it(
    'passes worker output through unprefixed in --logMode inherit',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
process.stdout.write('inherited output line\\n');
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync(
  path.join(resultsDir, 'specs_a.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: 'specs/a.cy.js' })
);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'a.cy.js'), '// a\n');

      const result = await runNode(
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
          '--logMode',
          'inherit',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      const cleanOut = stripAnsi(result.stdout);
      assert.match(cleanOut, /^inherited output line$/m);
      assert.doesNotMatch(cleanOut, /\[1\/1\]/);
    }
  );

  it(
    'prints long spec paths (75+ chars) untruncated in the summary table (#175)',
    { skip: IS_WIN },
    async () => {
      const longRelativePath =
        'specs/very-deeply-nested-feature-area/checkout-and-billing/subscription-upgrade-flow.cy.js';
      assert.equal(longRelativePath.length >= 75, true);

      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync(
  path.join(resultsDir, 'long.json'),
  JSON.stringify({ suites: 1, tests: 2, passes: 2, pending: 0, failures: 0, duration: 150, file: ${JSON.stringify(longRelativePath)} })
);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      const fullSpecPath = path.join(cwd, longRelativePath);
      fs.mkdirSync(path.dirname(fullSpecPath), { recursive: true });
      fs.writeFileSync(fullSpecPath, '// long spec\n');

      const aliasCode = `
        const assert = require('node:assert/strict');
        process.argv = [process.execPath, 'test', '-s', 'cy:unit'];
        const { getMaxPathLengthFrom, getMaxPathLenghtFrom } = require(${JSON.stringify(TEST_SUITES_PATH)});
        assert.equal(getMaxPathLengthFrom, getMaxPathLenghtFrom);
        assert.equal(getMaxPathLengthFrom([${JSON.stringify(longRelativePath)}]), ${longRelativePath.length + 3});
      `;
      const aliasRes = await runNode(['-e', aliasCode], {
        cwd,
        env: buildCleanEnv('')
      });
      assert.equal(aliasRes.code, 0, aliasRes.stderr + aliasRes.stdout);

      const result = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:ok',
          '-t',
          '1',
          '-d',
          'specs/**/*.cy.js',
          '--startDelay',
          '0',
          '-w',
          path.join(cwd, 'weights.json')
        ],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      const cleanOut = stripAnsi(result.stdout);
      assert.equal(
        cleanOut.includes(longRelativePath),
        true,
        `Expected full path in summary table:\n${cleanOut}`
      );
      assert.match(cleanOut, /Total run time: 0\.15s, executed in:/);
    }
  );

  it(
    'prints failed spec list and rerun command when tests fail',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const resultsDir = process.env.CY_PARALLEL_RESULTS_DIR || 'runner-results';
fs.writeFileSync(
  path.join(resultsDir, 'specs_a.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 2, passes: 0, pending: 0, failures: 2, duration: 200, file: 'specs/a.cy.js' })
);
fs.writeFileSync(
  path.join(resultsDir, 'specs_b.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 0, pending: 0, failures: 1, duration: 100, file: 'specs/b.cy.js' })
);
fs.writeFileSync(
  path.join(resultsDir, 'specs_c.cy.js.json'),
  JSON.stringify({ suites: 1, tests: 1, passes: 1, pending: 0, failures: 0, duration: 100, file: 'specs/c.cy.js' })
);
process.exit(3);
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.mkdirSync(path.join(cwd, 'specs'), { recursive: true });
      fs.writeFileSync(path.join(cwd, 'specs', 'a.cy.js'), '// a\n');
      fs.writeFileSync(path.join(cwd, 'specs', 'b.cy.js'), '// b\n');
      fs.writeFileSync(path.join(cwd, 'specs', 'c.cy.js'), '// c\n');

      const result = await runNode(
        [
          CLI_PATH,
          '-s',
          'cy:run',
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

      assert.equal(result.code, 1, result.stderr + result.stdout);
      const cleanErr = stripAnsi(result.stderr);
      assert.match(cleanErr, /3 test failure\(s\)/);
      assert.match(cleanErr, /Failed specs \(2\):/);
      assert.match(cleanErr, /✖ specs\/a\.cy\.js \(2 failure\(s\)\)/);
      assert.match(cleanErr, /✖ specs\/b\.cy\.js \(1 failure\(s\)\)/);
      assert.match(
        cleanErr,
        /Re-run failed specs:\n  npx cypress-parallel -s cy:run --spec specs\/a\.cy\.js specs\/b\.cy\.js/
      );
    }
  );
});
