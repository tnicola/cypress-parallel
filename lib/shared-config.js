const path = require('path');

function getResultsPath() {
  return (
    process.env.CY_PARALLEL_RESULTS_DIR ||
    path.join(process.cwd(), 'runner-results')
  );
}

const resultsPath = getResultsPath();

module.exports = {
  resultsPath,
  getResultsPath
};
