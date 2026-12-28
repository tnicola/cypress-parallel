const fs = require('fs');
const path = require('path');
const { glob } = require('glob');

const { settings } = require('./settings');

function normalizeSpecPath(filePath) {
  if (!filePath) return '';
  return filePath.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
}

function specPathsMatch(a, b) {
  const normA = normalizeSpecPath(a);
  const normB = normalizeSpecPath(b);
  if (!normA || !normB) return false;
  return (
    normA === normB ||
    normA.endsWith(`/${normB}`) ||
    normB.endsWith(`/${normA}`)
  );
}

const getFilePathsByPath = (dir) =>
  fs.readdirSync(dir).reduce((files, file) => {
    const name = path.join(dir, file);
    const isDirectory = fs.statSync(name).isDirectory();
    if (isDirectory) return [...files, ...getFilePathsByPath(name)];
    return [...files, name];
  }, []);

async function getTestSuitePaths() {
  const isPattern = settings.testSuitesPath.includes('*');

  let fileList;
  if (settings.testSuitesPaths) {
    fileList = settings.testSuitesPaths;
  } else if (isPattern) {
    const globPattern = settings.testSuitesPath.replace(/\\/g, '/');
    console.log(`Using pattern ${settings.testSuitesPath} to find test suites`);
    fileList = await glob(globPattern, {
      ignore: 'node_modules/**',
      nodir: true
    });
    fileList.sort();
  } else {
    console.log(
      'DEPRECATED: using path is deprecated and will be removed, switch to glob pattern'
    );
    fileList = getFilePathsByPath(settings.testSuitesPath);
  }

  console.log(`${fileList.length} test suite(s) found.`);
  if (settings.isVerbose) {
    console.log('Paths to found suites');
    console.log(JSON.stringify(fileList, null, 2));
  }

  if (settings.shard) {
    const totalFound = fileList.length;
    fileList = selectShardSuites(fileList, settings.shard);
    console.log(
      `Shard ${settings.shard.index}/${settings.shard.total}: running ${fileList.length} of ${totalFound} test suite(s).`
    );
  }

  // We can't run more threads than suites
  if (fileList.length > 0 && fileList.length < settings.threadCount) {
    console.log(
      `Thread setting is ${settings.threadCount}, but only ${fileList.length} test suite(s) were found. Adjusting configuration accordingly.`
    );
    settings.threadCount = fileList.length;
  }

  return fileList;
}

function getMaxPathLengthFrom(testSuitePaths) {
  let maxLength = 10;

  for (const suitePath of testSuitePaths) {
    maxLength = Math.max(maxLength, String(suitePath).length);
  }

  return maxLength + 3;
}

function scoreSpecs(testSuitePaths) {
  let specWeights = {};
  try {
    specWeights = JSON.parse(fs.readFileSync(settings.weightsJSON, 'utf8'));
  } catch (err) {
    console.log(`Weight file not found in path: ${settings.weightsJSON}`);
  }

  const normalizedWeights = new Map();
  Object.keys(specWeights).forEach((spec) => {
    const entry = specWeights[spec];
    const score =
      entry && typeof entry.time === 'number' && entry.time > 0
        ? entry.time
        : entry && typeof entry.weight === 'number' && entry.weight > 0
          ? entry.weight
          : 0;
    normalizedWeights.set(normalizeSpecPath(spec), score);
  });

  const knownScores = [...normalizedWeights.values()]
    .filter((v) => typeof v === 'number' && v > 0)
    .sort((a, b) => a - b);
  let unknownSpecWeight = settings.defaultWeight;
  if (knownScores.length > 0) {
    const mid = Math.floor(knownScores.length / 2);
    unknownSpecWeight =
      knownScores.length % 2 === 1
        ? knownScores[mid]
        : (knownScores[mid - 1] + knownScores[mid]) / 2;
  }

  const scored = testSuitePaths.map((file) => {
    const normF = normalizeSpecPath(file);
    let score = unknownSpecWeight;
    if (normalizedWeights.has(normF)) {
      score = normalizedWeights.get(normF) || unknownSpecWeight;
    } else {
      for (const [normSpec, weight] of normalizedWeights) {
        if (normF.endsWith(`/${normSpec}`)) {
          score = weight || unknownSpecWeight;
          break;
        }
      }
    }
    return { file, score };
  });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      normalizeSpecPath(a.file).localeCompare(normalizeSpecPath(b.file))
  );

  return scored;
}

function selectShardSuites(testSuitePaths, shard) {
  if (!shard) {
    return testSuitePaths;
  }
  const scored = scoreSpecs(testSuitePaths);
  const buckets = [];
  for (let i = 0; i < shard.total; i++) {
    buckets.push({
      index: i,
      weight: 0,
      list: []
    });
  }

  for (const { file, score } of scored) {
    buckets.sort((b1, b2) => b1.weight - b2.weight || b1.index - b2.index);
    buckets[0].list.push(file);
    buckets[0].weight += +score;
  }

  const target = buckets.find((bucket) => bucket.index === shard.index - 1);
  return target ? target.list : [];
}

function distributeTestsByWeight(testSuitePaths) {
  const scored = scoreSpecs(testSuitePaths);

  const threads = [];
  for (let i = 0; i < settings.threadCount; i++) {
    threads.push({
      index: i,
      weight: 0,
      list: []
    });
  }

  for (const { file, score } of scored) {
    threads.sort((w1, w2) => w1.weight - w2.weight || w1.index - w2.index);
    threads[0].list.push(file);
    threads[0].weight += +score;
  }

  // Run slowest group first
  threads.sort((a, b) => b.weight - a.weight || a.index - b.index);

  return threads.map(({ weight, list }) => ({ weight, list }));
}

module.exports = {
  getTestSuitePaths,
  distributeTestsByWeight,
  selectShardSuites,
  getMaxPathLengthFrom,
  getMaxPathLenghtFrom: getMaxPathLengthFrom,
  normalizeSpecPath,
  specPathsMatch
};
