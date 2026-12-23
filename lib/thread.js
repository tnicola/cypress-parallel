const spawn = require('cross-spawn');
const path = require('path');
const fs = require('fs');
const camelCase = require('lodash.camelcase');
const globEscape = require('glob-escape');

const { settings } = require('./settings');
const { sleep } = require('./utility');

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
    const processOptions = {
      cwd: process.cwd(),
      stdio: 'inherit',
      env: {
        ...process.env,
        CYPRESS_THREAD: (index + 1).toString()
      }
    };
    const child = spawn(packageManager, commandArguments, processOptions);
    activeChildren.add(child);

    child.on('error', (err) => {
      activeChildren.delete(child);
      console.error(`Thread ${index + 1} failed to start:`, err.message);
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

    child.on('exit', (exitCode, signal) => {
      activeChildren.delete(child);
      if (settings.isVerbose) {
        console.log(
          `Thread ${index} likely finished with ${
            signal ? `signal: ${signal}` : `failure count: ${exitCode}`
          }`
        );
      }
      const failed = exitCode !== 0;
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
        const reason = signal ? `signal ${signal}` : `exit code ${exitCode}`;
        console.error(`Thread ${index + 1} failed with ${reason}`);
        return reject(new Error(`Thread ${index + 1} failed with ${reason}`));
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
  createReporterOptions
};
