#!/usr/bin/env node

const Table = require('cli-table3');
const colors = require('@colors/colors/safe');
const path = require('path');
const fs = require('fs');
const { settings } = require('./settings');

const {
  getTestSuitePaths,
  distributeTestsByWeight,
  getMaxPathLengthFrom,
  specPathsMatch
} = require('./test-suites');
const {
  formatTime,
  generateWeightsFile,
  collectResults,
  removeResultsForSpecs
} = require('./utility');
const {
  executeThread,
  ensureReporterConfigPath,
  cleanupRunArtifacts,
  killActiveChildren
} = require('./thread');
const { resultsPath } = require('./shared-config');

function cleanResultsPath() {
  fs.rmSync(resultsPath, { recursive: true, force: true });
  fs.mkdirSync(resultsPath, { recursive: true });
}

async function start() {
  cleanResultsPath();
  const testSuitePaths = await getTestSuitePaths();
  if (testSuitePaths.length === 0) {
    console.log(
      `No test suites to run${
        settings.shard
          ? ` for shard ${settings.shard.index}/${settings.shard.total}`
          : ''
      }.`
    );
    cleanupRunArtifacts();
    process.exit(0);
  }
  const initialThreadCount = settings.threadCount;
  const threads = distributeTestsByWeight(testSuitePaths);
  if (threads.length > 0 && threads.length < settings.threadCount) {
    settings.threadCount = threads.length;
  }
  const start = new Date();
  ensureReporterConfigPath();
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      killActiveChildren(signal);
      cleanupRunArtifacts();
      process.exit(signal === 'SIGINT' ? 130 : 143);
    });
  }
  const threadResults = await Promise.allSettled(threads.map(executeThread));
  let failedThreads = threadResults.filter(
    (result) => result.status === 'rejected'
  );
  let timeMap = collectResults(resultsPath);

  for (let attempt = 1; attempt <= settings.retries; attempt++) {
    const failedFromResults = [];
    for (const [name, suite] of timeMap) {
      if (suite.failures > 0) {
        const matched = testSuitePaths.find((specPath) =>
          specPathsMatch(specPath, name)
        );
        failedFromResults.push(matched || name);
      }
    }

    const resultKeys = [...timeMap.keys()];
    const missingFromResults =
      settings.strictMode || failedThreads.length > 0
        ? testSuitePaths.filter(
            (specPath) =>
              !resultKeys.some((resPath) => specPathsMatch(specPath, resPath))
          )
        : [];

    const specsToRetry = [
      ...new Set([...failedFromResults, ...missingFromResults])
    ];
    if (specsToRetry.length === 0) {
      break;
    }

    console.log(
      `\nRetrying ${specsToRetry.length} failed/incomplete spec(s) (attempt ${attempt}/${settings.retries}): ${specsToRetry.join(', ')}`
    );
    removeResultsForSpecs(resultsPath, specsToRetry, specPathsMatch);

    const retryThreads = distributeTestsByWeight(
      specsToRetry,
      Math.min(initialThreadCount, specsToRetry.length)
    );
    settings.threadCount = retryThreads.length;
    const retryResults = await Promise.allSettled(
      retryThreads.map(executeThread)
    );
    failedThreads = retryResults.filter(
      (result) => result.status === 'rejected'
    );
    timeMap = collectResults(resultsPath);
  }

  const end = new Date();
  const timeTaken = end.getTime() - start.getTime();

  const specColWidth = getMaxPathLengthFrom([
    ...testSuitePaths,
    ...timeMap.keys(),
    'Results'
  ]);
  let table = new Table({
    head: ['Spec', 'Time', 'Tests', 'Passing', 'Failing', 'Pending'],
    style: { head: ['blue'] },
    colWidths: [specColWidth, 10, 10, 10, 10, 10],
    wordWrap: true
  });

  let totalTests = 0;
  let totalPasses = 0;
  let totalFailures = 0;
  let totalDuration = 0;
  let totalPending = 0;
  const failedSpecs = [];

  let totalWeight = timeMap.size * 10;
  let specWeights = {};
  for (let [name, suite] of timeMap) {
    //The value of suite.tests is not what we expect.
    const nbTests = suite.passes + suite.pending + suite.failures;
    totalDuration += suite.duration;
    totalTests += nbTests;
    totalPasses += suite.passes;
    totalPending += suite.pending;
    totalFailures += suite.failures;
    if (suite.failures > 0) {
      failedSpecs.push({ name, failures: suite.failures });
    }
    specWeights[name] = { time: suite.duration, weight: 0 };
    table.push([
      name,
      `${formatTime(suite.duration)}`,
      nbTests,
      suite.passes,
      suite.failures > 0 ? colors.red(suite.failures) : suite.failures,
      suite.pending
    ]);
  }
  table.push([
    'Results',
    `${formatTime(totalDuration)}`,
    totalTests,
    totalFailures === 0 && totalPasses > 0
      ? colors.green(totalPasses)
      : totalPasses,
    totalFailures > 0 ? colors.red(totalFailures) : totalFailures,
    totalPending
  ]);

  console.log(table.toString());

  // fail on missing results (had some issues with missing test results, prevent that from slipping past again)
  const resultPaths = [...timeMap.keys()];
  const missingTestResults = testSuitePaths.filter(
    (specPath) =>
      !resultPaths.some((resPath) => specPathsMatch(specPath, resPath))
  );
  if (
    settings.strictMode &&
    (missingTestResults.length > 0 || timeMap.size !== testSuitePaths.length)
  ) {
    console.error(`Found test suites does not match results.`);
    console.error(`Test suites found: ${testSuitePaths.length}`);
    console.error(`Test suite results: ${timeMap.size}`);
    console.error(
      'Some test suites likely terminated without passing on results, exit with error'
    );
    console.log(
      `The following test suites are missing results: ${missingTestResults}`
    );
    cleanupRunArtifacts();
    process.exit(1);
  }

  if (settings.updateWeights && timeMap.size > 0) {
    generateWeightsFile(specWeights, totalDuration, totalWeight);
  }

  if (totalFailures > 0) {
    process.stderr.write(`\x1b[31m${totalFailures} test failure(s)\x1b[0m\n`);
    if (failedSpecs.length > 0) {
      process.stderr.write(`\nFailed specs (${failedSpecs.length}):\n`);
      for (const spec of failedSpecs) {
        process.stderr.write(
          `  ${colors.red('✖')} ${spec.name} (${spec.failures} failure(s))\n`
        );
      }
      process.stderr.write(`\nRe-run failed specs:\n`);
      const specList = failedSpecs.map((spec) => spec.name).join(' ');
      process.stderr.write(
        `  npx cypress-parallel -s ${settings.script} --spec ${specList}\n`
      );
    }
    cleanupRunArtifacts();
    process.exit(1);
  }

  if (failedThreads.length > 0) {
    process.stderr.write(
      `\x1b[31m${failedThreads.length} thread(s) exited with errors\x1b[0m\n`
    );
    cleanupRunArtifacts();
    process.exit(1);
  }

  const timeSaved = totalDuration - timeTaken;
  const percentSaved =
    totalDuration > 0 ? Math.round((timeSaved / totalDuration) * 100) : 0;
  console.log(
    `Total run time: ${totalDuration / 1000}s, executed in: ${
      timeTaken / 1000
    }s, saved ${timeSaved / 1000}s (~${percentSaved}%)`
  );

  cleanupRunArtifacts();
  process.exit(totalFailures);
}

start();
