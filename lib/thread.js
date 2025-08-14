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

function createCommandArguments(thread) {
  const specFiles = `${thread.list.map((path) => globEscape(path)).join(',')}`;
  const childOptions = [
    'run',
    `${settings.script}`,
    isYarn ? '' : '--',
    '--spec',
    specFiles
  ];

  let reporterConfigPath;
  if (settings.reporterOptionsPath) {
    reporterConfigPath = settings.reporterOptionsPath;
  } else {
    reporterConfigPath = path.join(process.cwd(), 'multi-reporter-config.json');
    createReporterConfigFile(reporterConfigPath);
  }

  childOptions.push('--reporter', settings.reporterModulePath);
  childOptions.push('--reporter-options', `configFile=${reporterConfigPath}`);
  childOptions.push(...settings.scriptArguments);

  return childOptions;
}

async function executeThread(thread, index) {
  const packageManager = getPackageManager();
  const commandArguments = createCommandArguments(thread);
  const threadNumber = index + 1;
  const logPrefix = `[${threadNumber}/${settings.threadCount}]`;

  // staggered start (when executed in container with xvfb ends up having a race condition causing intermittent failures)
  await sleep(threadNumber * 2000);

  const timeMap = new Map();

  const promise = new Promise((resolve, reject) => {
    const processOptions = {
      cwd: process.cwd(),
      stdio: 'pipe',
      env: {
        ...process.env,
        CYPRESS_THREAD: threadNumber.toString()
      }
    };
    const child = spawn(packageManager, commandArguments, processOptions);

    let childStdout = '';
    let childStderr = '';

    child.stdout.on('data', (chunk) => {
      childStdout += chunk;
      const lines = childStdout.split('\n');
      while (lines.length > 1) {
        console.log(logPrefix, lines.shift());
      }
      childStdout = lines.shift();
    });

    child.stdout.on('end', () => {
      console.log(logPrefix, childStdout);
    });

    child.stderr.on('data', (chunk) => {
      childStderr += chunk;
      const lines = childStderr.split('\n');
      while (lines.length > 1) {
        console.error(logPrefix, lines.shift());
      }
      childStderr = lines.shift();
    });

    child.stderr.on('end', () => {
      console.error(logPrefix, childStderr);
    });

    child.on('exit', (exitCode) => {
      if (settings.isVerbose) {
        console.log(
          logPrefix,
          `Thread likely finished with failure count: ${exitCode}`
        );
      }
      // should preferably exit earlier, but this is simple and better than nothing
      if (settings.shouldBail) {
        if (exitCode > 0) {
          console.error(
            logPrefix,
            'BAIL set and thread exited with errors, exit early with error'
          );
          process.exit(exitCode);
        }
      }

      if (exitCode !== 0) {
        console.error(logPrefix, `Thread failed with exit code: ${exitCode}`);

        reject(exitCode);
      }

      resolve(timeMap);
    });
  });

  return promise;
}

module.exports = {
  executeThread
};
