'use strict';
/**
 * @module JSONStreamCustom
 */
/**
 * Module dependencies.
 */
var path = require('path');
var fs = require('fs');

const { resultsPath } = require('./shared-config');

const EVENT_RUN_BEGIN = 'start';
const EVENT_RUN_END = 'end';
const EVENT_SUITE_BEGIN = 'suite';
const EVENT_SUITE_END = 'suite end';
const EVENT_TEST_END = 'test end';
const EVENT_TEST_PASS = 'pass';
const EVENT_TEST_FAIL = 'fail';
const EVENT_TEST_PENDING = 'pending';

/**
 * Expose `JSONStream`.
 */
exports = module.exports = JSONStreamCustom;

/**
 * Constructs a new `JSONStreamCustom` reporter instance.
 *
 * @public
 * @class
 * @param {Runner} runner - Instance triggers reporter actions.
 */
function JSONStreamCustom(runner) {
  var self = this;
  var stats = (this.stats = {
    suites: 0,
    tests: 0,
    passes: 0,
    pending: 0,
    failures: 0
  });
  this.runner = runner;

  if (!runner) {
    return;
  }

  runner.stats = stats;

  runner.on(EVENT_RUN_BEGIN, function () {
    stats.start = new Date();
  });

  runner.on(EVENT_SUITE_BEGIN, function (suite) {
    if (!suite.root) {
      stats.suites++;
    }
  });

  runner.on(EVENT_TEST_END, function () {
    stats.tests++;
  });

  runner.on(EVENT_TEST_PASS, function () {
    stats.passes++;
  });

  runner.on(EVENT_TEST_FAIL, function () {
    stats.failures++;
  });

  runner.on(EVENT_TEST_PENDING, function () {
    stats.pending++;
  });

  runner.on(EVENT_RUN_END, function () {
    stats.end = new Date();
    stats.duration = stats.end - stats.start;
    writeFile(cleanStatistics());
  });

  function cleanStatistics() {
    return {
      ...self.stats,
      duration: calculateDuration(self.stats.start, self.stats.end),
      file: self.runner.suite.file
    };
  }
}

function calculateDuration(start, end) {
  end = end || new Date();
  const duration = new Date(end).getTime() - new Date(start).getTime();
  return duration;
}

function writeFile(statistics) {
  if (!statistics || !statistics.file) {
    return;
  }
  // replace forward and backward slash with _ to generate filename
  const fileName = statistics.file.replace(/\\|\//g, '_');
  fs.mkdirSync(resultsPath, { recursive: true });
  const specResultPath = path.join(resultsPath, `${fileName}.json`);
  const tmpPath = `${specResultPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(statistics, null, 2));
  fs.renameSync(tmpPath, specResultPath);
}

JSONStreamCustom.description =
  'Writes statistics per spec file to result files';
