const colors = require('@colors/colors/safe');
const spawn = require('cross-spawn');
const path = require('path');
const fs = require('fs');
const camelCase = require('lodash.camelcase');
const globEscape = require('glob-escape');

const { settings } = require('./settings');
const { sleep } = require('./utility');

const THREAD_COLORS = [
  colors.cyan,
  colors.green,
  colors.yellow,
  colors.magenta,
  colors.blue,
  colors.brightCyan
];

function formatThreadPrefix(threadNumber, totalThreads) {
  const colorFn = THREAD_COLORS[(threadNumber - 1) % THREAD_COLORS.length];
  return colorFn(`[${threadNumber}/${totalThreads}]`);
}

function pipeWithPrefix(stream, target, prefix) {
  let remainder = '';
  stream.on('data', (chunk) => {
    const text = remainder + chunk.toString();
    const lines = text.split(/\r?\n/);
    remainder = lines.pop();
    for (const line of lines) {
      target.write(`${prefix} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (remainder.length > 0) {
      target.write(`${prefix} ${remainder}\n`);
      remainder = '';
    }
  });
}

const activeChildren = new Set();

function killActiveChildren(signal = 'SIGTERM') {
  for (const child of activeChildren) {
    try {
      child.kill(signal);
    } catch {
      // Child may already have exited.
    }
  }
  activeChildren.clear();
}

function detectPackageManagerName(env = process.env) {
  const userAgent = env.npm_config_user_agent || '';
  if (userAgent.startsWith('pnpm')) return 'pnpm';
  if (userAgent.startsWith('yarn')) return 'yarn';
  if (userAgent.startsWith('bun')) return 'bun';
  return 'npm';
}

function getPackageManager(env = process.env, platform = process.platform) {
  const pm = detectPackageManagerName(env);
  if (pm === 'npm') {
    return platform === 'win32' ? 'npm.cmd' : 'npm';
  }
  return pm;
}

function createReporterOptions(string) {
  const options = string.split(',');
  return options.reduce((result, current) => {
    const trimmed = current.trim();
    if (!trimmed) {
      return result;
    }
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) {
      result[trimmed] = true;
    } else {
      const optionName = trimmed.slice(0, eqIndex).trim();
      const optionValue = trimmed.slice(eqIndex + 1).trim();
      if (optionName) {
        result[optionName] = optionValue;
      }
    }

    return result;
  }, {});
}

function createReporterConfigFile(path) {
  const reporterEnabled = ['cypress-parallel/json-stream.reporter.js'];
  let reporterName = settings.reporter;
  if (settings.reporter) {
    reporterEnabled.push(reporterName);
  } else {
    reporterEnabled.push('cypress-parallel/simple-spec.reporter.js');
  }
  const content = {
    reporterEnabled: reporterEnabled.join(', ')
  };

  if (settings.reporterOptions && reporterName) {
    const optionName = `${camelCase(reporterName)}ReporterOptions`;
    content[optionName] = createReporterOptions(settings.reporterOptions);
  }
  fs.writeFileSync(path, JSON.stringify(content, null, 2));
}

let preparedReporterConfigPath;

function ensureReporterConfigPath() {
  if (preparedReporterConfigPath) {
    return preparedReporterConfigPath;
  }
  if (settings.reporterOptionsPath) {
    preparedReporterConfigPath = settings.reporterOptionsPath;
  } else {
    fs.mkdirSync(settings.runTempDir, { recursive: true });
    preparedReporterConfigPath = path.join(
      settings.runTempDir,
      'multi-reporter-config.json'
    );
    createReporterConfigFile(preparedReporterConfigPath);
  }
  return preparedReporterConfigPath;
}

function cleanupRunArtifacts() {
  if (settings.keepResults || !settings.runTempDir) {
    return;
  }
  fs.rmSync(settings.runTempDir, { recursive: true, force: true });
}

function createCommandArguments(thread) {
  const pm = detectPackageManagerName();
  const specFiles = `${thread.list.map(path => globEscape(path)).join(',')}`;
  const childOptions = [
    'run',
    `${settings.script}`,
    ...(pm === 'npm' ? ['--'] : []),
    '--spec',
    specFiles
  ];

  const reporterConfigPath = ensureReporterConfigPath();

  childOptions.push('--reporter', settings.reporterModulePath);
  childOptions.push('--reporter-options', `configFile=${reporterConfigPath}`);
  childOptions.push(...settings.scriptArguments);

  return childOptions;
}

async function executeThread(thread, index) {
  const packageManager = getPackageManager();
  const commandArguments = createCommandArguments(thread);

  // staggered start (when executed in container with xvfb ends up having a race condition causing intermittent failures)
  const delay = index * settings.startDelay;
  if (delay > 0) {
    await sleep(delay);
  }

  const timeMap = new Map();

  const promise = new Promise((resolve, reject) => {
    const threadNumber = index + 1;
    const prefix = formatThreadPrefix(threadNumber, settings.threadCount);
    const childEnv = {
      ...process.env,
      CYPRESS_THREAD: threadNumber.toString()
    };
    if (process.stdout.isTTY && process.env.FORCE_COLOR === undefined) {
      childEnv.FORCE_COLOR = '1';
    }

    const processOptions = {
      cwd: process.cwd(),
      stdio: settings.logMode === 'inherit' ? 'inherit' : 'pipe',
      env: childEnv
    };
    const child = spawn(packageManager, commandArguments, processOptions);
    activeChildren.add(child);

    const graceMs =
      Number(process.env.CY_PARALLEL_TIMEOUT_GRACE_MS) > 0
        ? Number(process.env.CY_PARALLEL_TIMEOUT_GRACE_MS)
        : 5000;
    let timedOut = false;
    let timeoutTimer = null;
    let killGraceTimer = null;

    const clearTimers = () => {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (killGraceTimer) {
        clearTimeout(killGraceTimer);
        killGraceTimer = null;
      }
    };

    if (settings.threadTimeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        timedOut = true;
        console.error(
          `Thread ${threadNumber} timed out after ${settings.threadTimeoutMs}ms (specs: ${thread.list.join(', ')}). Sending SIGTERM...`
        );
        try {
          child.kill('SIGTERM');
        } catch {
          // Child may already have exited.
        }
        killGraceTimer = setTimeout(() => {
          console.error(
            `Thread ${threadNumber} did not exit after SIGTERM, sending SIGKILL...`
          );
          try {
            child.kill('SIGKILL');
          } catch {
            // Child may already have exited.
          }
        }, graceMs);
        killGraceTimer.unref();
      }, settings.threadTimeoutMs);
      timeoutTimer.unref();
    }

    const stdoutChunks = [];
    const stderrChunks = [];
    let flushed = false;

    const flushBufferedOutput = () => {
      if (settings.logMode !== 'buffer' || flushed) {
        return;
      }
      flushed = true;
      const stdoutText = Buffer.concat(stdoutChunks).toString();
      const stderrText = Buffer.concat(stderrChunks).toString();
      if (stdoutText.length > 0 || stderrText.length > 0) {
        const header = `\n${prefix} ── Thread ${threadNumber}/${settings.threadCount} (${thread.list.join(', ')}) ──\n`;
        process.stdout.write(header);
        if (stdoutText.length > 0) {
          process.stdout.write(stdoutText);
          if (!stdoutText.endsWith('\n')) {
            process.stdout.write('\n');
          }
        }
        if (stderrText.length > 0) {
          process.stderr.write(stderrText);
          if (!stderrText.endsWith('\n')) {
            process.stderr.write('\n');
          }
        }
      }
    };

    if (settings.logMode === 'prefix') {
      if (child.stdout) {
        pipeWithPrefix(child.stdout, process.stdout, prefix);
      }
      if (child.stderr) {
        pipeWithPrefix(child.stderr, process.stderr, prefix);
      }
    } else if (settings.logMode === 'buffer') {
      if (child.stdout) {
        child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
      }
      if (child.stderr) {
        child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
      }
    }

    child.on('error', (err) => {
      clearTimers();
      activeChildren.delete(child);
      flushBufferedOutput();
      console.error(`Thread ${threadNumber} failed to start:`, err.message);
      if (settings.shouldBail) {
        console.error(
          'BAIL set and thread failed to start, exit early with error'
        );
        killActiveChildren();
        cleanupRunArtifacts();
        process.exit(1);
      }
      reject(err);
    });

    child.on('close', (exitCode, signal) => {
      clearTimers();
      activeChildren.delete(child);
      flushBufferedOutput();
      if (settings.isVerbose) {
        console.log(
          `Thread ${index} likely finished with ${
            signal ? `signal: ${signal}` : `failure count: ${exitCode}`
          }`
        );
      }
      const failed = timedOut || exitCode !== 0;
      // should preferably exit earlier, but this is simple and better than nothing
      if (settings.shouldBail && failed) {
        console.error(
          'BAIL set and thread exited with errors, exit early with error'
        );
        killActiveChildren();
        cleanupRunArtifacts();
        process.exit(typeof exitCode === 'number' && exitCode > 0 ? exitCode : 1);
      }
      if (failed) {
        const reason = timedOut
          ? `timeout after ${settings.threadTimeoutMs}ms`
          : signal
            ? `signal ${signal}`
            : `exit code ${exitCode}`;
        console.error(`Thread ${threadNumber} failed with ${reason}`);
        return reject(new Error(`Thread ${threadNumber} failed with ${reason}`));
      }
      resolve(timeMap);
    });
  });

  return promise;
}

module.exports = {
  executeThread,
  ensureReporterConfigPath,
  cleanupRunArtifacts,
  killActiveChildren,
  detectPackageManagerName,
  getPackageManager,
  createReporterOptions,
  formatThreadPrefix
};
