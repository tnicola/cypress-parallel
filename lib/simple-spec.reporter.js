'use strict';
/**
 * @module JSONStreamCustom
 */
/**
 * Module dependencies.
 */
const colors = require('@colors/colors/safe');

let settings = {};
try {
  settings = JSON.parse(process.env.CY_PARALLEL_SETTINGS || '{}');
} catch {
  settings = {};
}

const EVENT_SUITE_BEGIN = 'suite';
const EVENT_TEST_PENDING = 'pending';
const EVENT_TEST_FAIL = 'fail';
const EVENT_TEST_PASS = 'pass';

const OK_SYMBOL = process.platform === 'win32' ? '\u221A' : '✓';

const COLOR_MAP = {
  checkmark: colors.green,
  pass: colors.gray,
  pending: colors.cyan,
  fail: colors.red,
  slow: colors.red,
  medium: colors.yellow,
  fast: colors.gray
};

function color(type, str) {
  const formatter = COLOR_MAP[type];
  return formatter ? formatter(str) : str;
}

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
  this.runner = runner;
  let currentSuite = {};

  if (!runner) {
    return;
  }

  function getSuiteTitles() {
    let result = '';
    let current = currentSuite;
    while (current.parent) {
      result = `${current.title} - ${result}`;
      current = current.parent;
    }
    return result;
  }

  function getTestDescription(test) {
    return `${getSuiteTitles()}${test.title} (${self.runner.suite.file})`;
  }

  runner.on(EVENT_SUITE_BEGIN, function (suite) {
    currentSuite = suite;
  });

  runner.on(EVENT_TEST_PENDING, function (test) {
    const format = color('pending', '  - %s');
    console.log(format, getTestDescription(test));
  });

  runner.on(EVENT_TEST_FAIL, function (test) {
    const format = color('fail', '%s');
    if (settings.isVerbose) {
      console.log(format, {
        test: getTestDescription(test),
        error: test.err && (test.err.stack || test.err.message)
      });
    } else {
      console.log(format, getTestDescription(test));
      if (test.err && test.err.message) {
        console.log(color('fail', '    %s'), String(test.err.message).trim());
      }
    }
  });

  runner.on(EVENT_TEST_PASS, function (test) {
    const slow = typeof test.slow === 'function' ? test.slow() : 75;
    const speed =
      test.speed ||
      (test.duration > slow
        ? 'slow'
        : test.duration > slow / 2
          ? 'medium'
          : 'fast');
    const format =
      color('checkmark', '  ' + OK_SYMBOL) +
      color('pass', ' %s') +
      color(speed, ' (%dms)');
    console.log(format, getTestDescription(test), test.duration);
  });
}

JSONStreamCustom.description =
  'Logs test results without need for them to be reported in the correct order';
