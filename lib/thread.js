const spawn = require('cross-spawn');
const { isYarn } = require('is-npm');
const path = require('path');
const fs = require('fs');
const camelCase = require('lodash.camelcase');
const globEscape = require('glob-escape');

const { settings } = require('./settings');
const { sleep } = require('./utility');

function getPackageManager() {
  const pckManager = isYarn
    ? 'yarn'
    : process.platform === 'win32'
      ? 'npm.cmd'
      : 'npm';

  return pckManager;
}

function createReporterOptions(string) {
  const options = string.split(',');
  return options.reduce((result, current) => {
    const parts = current.split('=');
    const optionName = parts[0].trim();
    const optionValue = parts[1].trim();
    result[optionName] = optionValue;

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

  if (settings.reporterOptions) {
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
    preparedReporterConfigPath = path.join(
      process.cwd(),
      'multi-reporter-config.json'
    );
    createReporterConfigFile(preparedReporterConfigPath);
  }
  return preparedReporterConfigPath;
}

function createCommandArguments(thread) {
  const specFiles = `${thread.list.map(path => globEscape(path)).join(',')}`;
  const childOptions = [
    'run',
    `${settings.script}`,
    ...(isYarn ? [] : ['--']),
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
  await sleep((index +1) * 2000);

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

    child.on('error', (err) => {
      console.error(`Thread ${index + 1} failed to start:`, err.message);
      if (settings.shouldBail) {
        console.error(
          'BAIL set and thread failed to start, exit early with error'
        );
        process.exit(1);
      }
      reject(err);
    });

    child.on('exit', (exitCode, signal) => {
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
  ensureReporterConfigPath
};
