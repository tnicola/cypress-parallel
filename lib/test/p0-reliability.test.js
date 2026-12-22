'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CLI_PATH = path.resolve(__dirname, '..', 'cli.js');
const REPORTER_PATH = path.resolve(__dirname, '..', 'json-stream.reporter.js');
const IS_WIN = process.platform === 'win32';

const tempDirs = [];

function makeTempWorkspace(fakeNpmScript) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cypress-parallel-p0-'));
  tempDirs.push(cwd);

  const specsDir = path.join(cwd, 'specs');
  fs.mkdirSync(specsDir, { recursive: true });
  fs.writeFileSync(path.join(specsDir, 'a.cy.js'), '// dummy spec\n');

  let binDir = '';
  if (fakeNpmScript !== undefined && !IS_WIN) {
    binDir = path.join(cwd, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const npmBin = path.join(binDir, 'npm');
    fs.writeFileSync(npmBin, fakeNpmScript, { mode: 0o755 });
  }

  return { cwd, binDir };
}

function buildCleanEnv(pathValue) {
  const env = { ...process.env, PATH: pathValue };
  // Prevent is-npm from detecting yarn/npm from the outer `npm test` runner.
  delete env.npm_config_user_agent;
  delete env.npm_package_json;
  return env;
}

function runNodeScript(scriptPath, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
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

describe('P0 reliability fixes', { concurrency: true }, () => {
  it(
    'cleans stale runner-results synchronously before spawning workers',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
if [ -e "runner-results/stale.json" ]; then
  exit 99
fi
printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":100,"file":"specs/a.cy.js"}' > runner-results/specs_a.cy.js.json
exit 0
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      const staleDir = path.join(cwd, 'runner-results');
      fs.mkdirSync(staleDir, { recursive: true });
      fs.writeFileSync(path.join(staleDir, 'stale.json'), '{}');

      const weightsPath = path.join(cwd, 'parallel-weights.json');
      const result = await runNodeScript(
        CLI_PATH,
        ['-s', 'cy:ok', '-t', '1', '-d', 'specs/*.cy.js', '-w', weightsPath],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      assert.equal(fs.existsSync(path.join(staleDir, 'stale.json')), false);
      assert.equal(fs.existsSync(weightsPath), true);
      const weights = JSON.parse(fs.readFileSync(weightsPath, 'utf8'));
      assert.equal(weights['specs/a.cy.js'].time, 100);
    }
  );

  it(
    'exits non-zero when a worker fails under --strictMode=false (#219)',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
exit 2
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);

      const result = await runNodeScript(
        CLI_PATH,
        ['-s', 'cy:crash', '-t', '1', '-d', 'specs/*.cy.js', '--strictMode=false'],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 1, result.stderr + result.stdout);
      assert.match(result.stderr, /1 thread\(s\) exited with errors/);
    }
  );

  it(
    'exits non-zero when a worker is killed by a signal under --strictMode=false',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
kill -9 $$
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);

      const result = await runNodeScript(
        CLI_PATH,
        ['-s', 'cy:sigkill', '-t', '1', '-d', 'specs/*.cy.js', '--strictMode=false'],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 1, result.stderr + result.stdout);
      assert.match(result.stderr, /signal SIGKILL/);
      assert.match(result.stderr, /1 thread\(s\) exited with errors/);
    }
  );

  it(
    'exits non-zero when a worker is killed by a signal under --bail',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
kill -9 $$
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);

      const result = await runNodeScript(
        CLI_PATH,
        ['-s', 'cy:sigkill', '-t', '1', '-d', 'specs/*.cy.js', '--bail'],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 1, result.stderr + result.stdout);
      assert.match(result.stderr, /BAIL set/);
    }
  );

  it(
    'exits non-zero without hanging when spawning the package manager fails (ENOENT)',
    { skip: IS_WIN },
    async () => {
      const { cwd } = makeTempWorkspace();

      const result = await runNodeScript(
        CLI_PATH,
        ['-s', 'cy:ok', '-t', '1', '-d', 'specs/*.cy.js', '--strictMode=false'],
        { cwd, env: buildCleanEnv('') }
      );

      assert.equal(result.code, 1, result.stderr + result.stdout);
      assert.match(result.stderr, /failed to start/);
    }
  );

  it('json-stream reporter creates runner-results recursively and writes stats', async () => {
    const { cwd } = makeTempWorkspace();
    const inlineScript = `
      const EventEmitter = require('node:events');
      const JSONStreamCustom = require(${JSON.stringify(REPORTER_PATH)});
      const runner = new EventEmitter();
      runner.suite = { file: 'specs/a.cy.js' };
      new JSONStreamCustom(runner);
      runner.emit('start');
      runner.emit('suite', { root: false });
      runner.emit('pass');
      runner.emit('test end');
      runner.emit('end');
      runner.emit('suite end');
      runner.emit('suite end');
    `;

    const child = spawn(process.execPath, ['-e', inlineScript], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    const code = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });

    assert.equal(code, 0, stderr);
    const outFile = path.join(cwd, 'runner-results', 'specs_a.cy.js.json');
    assert.equal(fs.existsSync(outFile), true);
    const stats = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.equal(stats.file, 'specs/a.cy.js');
    assert.equal(stats.suites, 1);
    assert.equal(stats.tests, 1);
    assert.equal(stats.passes, 1);
    assert.equal(stats.failures, 0);
    assert.equal(stats.pending, 0);
  });

  it('reports the required -s flag when script argument is missing', async () => {
    const { cwd } = makeTempWorkspace();

    const result = await runNodeScript(CLI_PATH, [], {
      cwd,
      env: buildCleanEnv('')
    });

    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /cypress-parallel -s <cypress-script>/);
  });

  it(
    'writes multi-reporter-config.json once before spawning multiple workers',
    { skip: IS_WIN },
    async () => {
      const fakeNpm = `#!/bin/sh
if [ ! -f "multi-reporter-config.json" ]; then
  exit 98
fi
PREV=""
for arg in "$@"; do
  if [ "$PREV" = "--spec" ]; then
    case "$arg" in
      *a.cy.js*)
        printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":100,"file":"specs/a.cy.js"}' > runner-results/specs_a.cy.js.json
        ;;
      *b.cy.js*)
        printf '%s\n' '{"suites":1,"tests":1,"passes":1,"pending":0,"failures":0,"duration":150,"file":"specs/b.cy.js"}' > runner-results/specs_b.cy.js.json
        ;;
    esac
    exit 0
  fi
  PREV="$arg"
done
exit 97
`;
      const { cwd, binDir } = makeTempWorkspace(fakeNpm);
      fs.writeFileSync(path.join(cwd, 'specs', 'b.cy.js'), '// second spec\n');

      const result = await runNodeScript(
        CLI_PATH,
        ['-s', 'cy:ok', '-t', '2', '-d', 'specs/*.cy.js', '-w', path.join(cwd, 'weights.json')],
        { cwd, env: buildCleanEnv(binDir) }
      );

      assert.equal(result.code, 0, result.stderr + result.stdout);
      const configPath = path.join(cwd, 'multi-reporter-config.json');
      assert.equal(fs.existsSync(configPath), true);
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      assert.match(config.reporterEnabled, /cypress-parallel\/json-stream\.reporter\.js/);
    }
  );
});
