[![npm version](https://img.shields.io/npm/v/cypress-parallel?style=flat-square)](https://www.npmjs.com/package/cypress-parallel) [![npm downloads](https://img.shields.io/npm/dm/cypress-parallel?style=flat-square)](https://www.npmjs.com/package/cypress-parallel) [![CI](https://github.com/tnicola/cypress-parallel/actions/workflows/ci.yml/badge.svg)](https://github.com/tnicola/cypress-parallel/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](https://github.com/tnicola/cypress-parallel/blob/master/LICENSE)

# cypress-parallel

Reduce up to 40% your Cypress suite execution time parallelizing the test run on the same machine.

|                                                          cypress                                                          |                                                      cypress-parallel                                                       |
| :-----------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------: |
| ![cy-serial-small](https://user-images.githubusercontent.com/38537547/114301114-92600a80-9ac3-11eb-9166-e95ae9cd5178.gif) | ![cy-parallel_small](https://user-images.githubusercontent.com/38537547/114301127-9db33600-9ac3-11eb-9bfc-c2096023bba7.gif) |

# Run your Cypress tests in parallel (locally)

## How it works

🔍 - Search for existing Cypress tests\
📄 - Read (if exists) a weight file\
⚖️ - Split spec files into different threads\
⚙️ - For each thread it runs the Cypress command you've passed as argument\
📈 - Wait for all threads to finish and collects the result in a single report

# How to use

## Install

```
npm i cypress-parallel -D
```

or

```
yarn add cypress-parallel -D
```

## Add a new script

In your `package.json` add a new script:

```typescript
"scripts" :{
  ...
  "cy:run": "cypress run", // It can be any cypress command with any argument
  "cy:parallel" : "cypress-parallel -s cy:run -t 2 -d '<your-cypress-specs-folder>' -a '\"<your-cypress-cmd-args>\"'"
  ...
}
```

### With Arguments

Pass extra flags to your Cypress script either with `--` passthrough (recommended — no escaping needed) or with `-a` (quoted arguments are preserved):

```bash
cypress-parallel -s cy:run -t auto -- --config baseUrl=http://localhost:3000 --env grep="smoke tests"
```

or

```bash
cypress-parallel -s cy:run -t 2 -a '--config baseUrl=http://localhost:3000'
```

## Launch the new script

```
npm run cy:parallel
```

or 

Run with npx (no package installation needed)

```
npx cypress-parallel -s cy:run -t auto -d 'cypress/e2e/**/*.cy.js'
```

## Passing Specs

```
cypress-parallel -s cy:run -t 2 --spec path/to/spec1.cy.js path/to/spec2.cy.js
```

### Scripts options

| Option                | Alias | Description                                                                         | Type            |
| --------------------- | ----- | ----------------------------------------------------------------------------------- | --------------- |
| --help                |       | Show help                                                                           |                 |
| --version             |       | Show version number                                                                 |                 |
| --script              | -s    | Your npm Cypress command                                                            | string          |
| --args                | -a    | Your npm Cypress command arguments (supports quotes; or use `-- <args>`)            | string          |
| --threads             | -t    | Number of threads, or `auto` to match available CPUs (default: `2`)                 | number / string |
| --specsDir            | -d    | Specs dir/glob (auto-detects `cypress/e2e/**/*.cy.{js,jsx,ts,tsx}` or `cypress/integration`) | string          |
| --spec                |       | Cypress spec file paths                                                             | array           |
| --startDelay          |       | Delay in ms between starting workers; thread 1 starts immediately (default: `2000`) | number          |
| --resultsDir          |       | Directory for per-spec JSON results (defaults to a cleaned temp dir)                | string          |
| --keepResults         |       | Keep generated temporary results and reporter config after run (default: `false`)   | boolean         |
| --logMode             |       | Output mode for parallel worker logs: `prefix`, `buffer`, or `inherit` (default: `prefix`) | string   |
| --weightsJson         | -w    | Parallel weights json file                                                          | string          |
| --reporter            | -r    | Reporter to pass to Cypress                                                         | string          |
| --reporterOptions     | -o    | Reporter options                                                                    | string          |
| --reporterOptionsPath | -p    | Reporter options file path                                                          | string          |
| --reporterModulePath  | -n    | Specify the reporter module path                                                    | string          |
| --bail                | -b    | Exit on first failing thread (terminates sibling workers)                           | boolean         |
| --verbose             | -v    | Execute with verbose logging                                                        | boolean         |
| --strictMode          | -m    | Add stricter checks after running the tests                                         | boolean         |

**NB**: If you use *cypress-cucumber-preprocessor*, please **disable** the *strictMode* to avoid possible errors:

```typescript
"scripts" :{
  ...
  "cy:parallel" : "cypress-parallel -s cy:run -t 4 -m false"
  ...
}
```

**NB**: If your *cypress-multi-reporters* module is not found on the same level as your Cypress suite (e.g. in a mono-repo) then you can specify the module directory for Cypress to search within.

```typescript
"scripts" :{
  ...
  "cy:parallel" : "cypress-parallel -s cy:run -t 4 -n ../../node_modules/cypress-multi-reporters"
  ...
}
```

## Guides & FAQ

### Caching `parallel-weights.json` in CI (GitHub Actions)

`cypress-parallel` balances threads using actual spec durations saved in `cypress/parallel-weights.json`. Cache this file between CI runs so new specs fall back to the median duration and slow suites stay balanced:

```yaml
- uses: actions/cache@v4
  with:
    path: cypress/parallel-weights.json
    key: cypress-parallel-weights-${{ github.ref_name }}
    restore-keys: |
      cypress-parallel-weights-

- run: npm run cy:parallel
```

### Combining JUnit or Mochawesome reports across threads

Because each worker runs Cypress separately, configure your reporter to write unique per-spec/per-thread files (for example with `[hash]` or `$CYPRESS_THREAD`), then merge them after the run:

**Mochawesome:**

```json
{
  "scripts": {
    "cy:parallel": "cypress-parallel -s cy:run -t 4 -r mochawesome -o reportDir=cypress/reports,overwrite=false,html=false,json=true",
    "report:merge": "mochawesome-merge cypress/reports/*.json > cypress/reports/merged.json && marge cypress/reports/merged.json"
  }
}
```

**JUnit:**

```json
{
  "scripts": {
    "cy:parallel": "cypress-parallel -s cy:run -t 4 -r mocha-junit-reporter -o mochaFile=cypress/results/results-[hash].xml"
  }
}
```

You can also pass a full `cypress-multi-reporters` config file via `-p path/to/config.json`.

### Choosing a log mode (`--logMode`)

- `prefix` *(default)*: Streams worker output live with color-coded `[thread/total]` prefixes on stdout and stderr.
- `buffer`: Collects each thread's output and prints it grouped under a single `── Thread X/Y (specs...) ──` header when the thread finishes (great for CI logs).
- `inherit`: Passes worker stdio straight through with no prefixes or buffering.

### Customizing or keeping intermediate results (`--resultsDir`, `--keepResults`)

By default, per-spec JSON results and the generated `multi-reporter-config.json` live in a temporary directory that is automatically deleted after the run so your workspace stays clean.

- Pass `--resultsDir path/to/dir` to write per-spec JSON files to a specific folder (files in a custom `--resultsDir` are kept).
- Pass `--keepResults` to preserve the generated temp directory and reporter config for debugging.

### `strictMode` and `cypress-cucumber-preprocessor`

When using preprocessors or plugins that emit different spec/result filenames than the discovered file paths, disable `strictMode` (`-m false`) so `cypress-parallel` does not exit with a spec-count mismatch error.

## Env variables

### CYPRESS_THREAD

You can get the current thread index by reading the `CYPRESS_THREAD` variable.

```javascript
 const threadIndex = process.env.CYPRESS_THREAD;
 // return 1, 2, 3, 4, ...
```

# Contributors

Looking for contributors.

# License

This project is licensed under the MIT license. See [LICENSE](https://github.com/tnicola/cypress-parallel/blob/master/LICENSE).
