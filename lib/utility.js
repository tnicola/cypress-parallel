const fs = require('fs');
const path = require('path');

const { settings } = require('./settings');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const formatTime = function (timeMs) {
  const seconds = Math.ceil(timeMs / 1000);
  const sec = seconds % 60;
  const min = Math.floor(seconds / 60);
  let res = '';

  if (min) res += `${min}m `;
  res += `${sec}s`;
  return res;
};

function generateWeightsFile(specWeights, totalDuration, totalWeight) {
  let existingRaw = null;
  let existingWeights = {};
  try {
    existingRaw = fs.readFileSync(settings.weightsJSON, 'utf8');
    const parsed = JSON.parse(existingRaw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      existingWeights = parsed;
    }
  } catch {
    // Missing or unreadable weights file starts fresh.
  }

  const merged = {};
  Object.keys(existingWeights).forEach((spec) => {
    const entry = existingWeights[spec];
    if (
      entry &&
      typeof entry === 'object' &&
      typeof entry.time === 'number' &&
      Number.isFinite(entry.time) &&
      entry.time >= 0
    ) {
      merged[spec] = { time: entry.time, weight: 0 };
    }
  });

  Object.keys(specWeights).forEach((spec) => {
    const nextTime = specWeights[spec].time;
    const prev = merged[spec];
    const time =
      prev && prev.time > 0 && nextTime > 0
        ? Math.round(prev.time * 0.7 + nextTime * 0.3)
        : nextTime;
    merged[spec] = { time, weight: 0 };
  });

  const mergedKeys = Object.keys(merged).sort();
  const mergedTotalDuration = mergedKeys.reduce(
    (sum, spec) => sum + merged[spec].time,
    0
  );
  const mergedTotalWeight = mergedKeys.length * 10;

  const sorted = {};
  mergedKeys.forEach((spec) => {
    const weight =
      mergedTotalDuration > 0
        ? Math.max(
            1,
            Math.round((merged[spec].time / mergedTotalDuration) * mergedTotalWeight)
          )
        : settings.defaultWeight;
    sorted[spec] = { time: merged[spec].time, weight };
  });

  const weightsJson = JSON.stringify(sorted, null, 2) + '\n';
  if (existingRaw !== null && existingRaw === weightsJson) {
    console.log('Weights file unchanged.');
    return;
  }

  try {
    const weightsDir = path.dirname(settings.weightsJSON);
    if (weightsDir && weightsDir !== '.') {
      fs.mkdirSync(weightsDir, { recursive: true });
    }
    fs.writeFileSync(`${settings.weightsJSON}`, weightsJson, 'utf8');
    console.log('Weights file generated.');
  } catch (e) {
    console.error(e);
  }
}

// The shape written by json-stream.reporter.js.
function isResult(result) {
  return Boolean(
    result &&
    typeof result.file === 'string' &&
    typeof result.failures === 'number'
  );
}

// Returns null for anything that is not one of our result files.
function readResult(filePath) {
  try {
    const result = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return isResult(result) ? result : null;
  } catch {
    return null;
  }
}

function collectResults(resultsPath) {
  const resultFiles = fs.readdirSync(resultsPath);
  const results = new Map();
  resultFiles.forEach((fileName) => {
    if (!fileName.endsWith('.json')) {
      return;
    }
    const filePath = path.join(resultsPath, fileName);
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const result = JSON.parse(content);
      if (!result || !result.file) {
        console.error(
          `Skipping unreadable result file ${fileName}: missing file field`
        );
        return;
      }
      if (!isResult(result)) {
        console.error(`Skipping ${fileName}: not a result file`);
        return;
      }
      results.set(result.file, result);
    } catch (err) {
      console.error(
        `Skipping unreadable result file ${fileName}: ${err.message}`
      );
    }
  });

  return results;
}

// A custom --resultsDir may hold the user's own files, so only touch ours.
function removeStaleResults(resultsPath) {
  fs.mkdirSync(resultsPath, { recursive: true });
  fs.readdirSync(resultsPath).forEach((fileName) => {
    const filePath = path.join(resultsPath, fileName);
    if (/\.json\.\d+\.tmp$/.test(fileName)) {
      fs.rmSync(filePath, { force: true });
      return;
    }
    if (!fileName.endsWith('.json')) {
      return;
    }
    if (readResult(filePath)) {
      fs.rmSync(filePath, { force: true });
    }
  });
}

function removeResultsForSpecs(resultsPath, specPaths, matchFn) {
  if (!fs.existsSync(resultsPath)) {
    return;
  }
  const resultFiles = fs.readdirSync(resultsPath);
  resultFiles.forEach((fileName) => {
    if (!fileName.endsWith('.json')) {
      return;
    }
    const filePath = path.join(resultsPath, fileName);
    const result = readResult(filePath);
    if (
      result &&
      specPaths.some((specPath) => matchFn(specPath, result.file))
    ) {
      fs.rmSync(filePath, { force: true });
    }
  });
}

module.exports = {
  collectResults,
  removeResultsForSpecs,
  removeStaleResults,
  sleep,
  formatTime,
  generateWeightsFile
};
