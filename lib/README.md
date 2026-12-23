# cypress-parallel

Run Cypress E2E tests in parallel on a single machine — locally or in CI, with weighted spec splitting and zero Cypress Cloud required.

[![npm version](https://img.shields.io/npm/v/cypress-parallel?style=flat-square)](https://www.npmjs.com/package/cypress-parallel) [![npm downloads](https://img.shields.io/npm/dm/cypress-parallel?style=flat-square)](https://www.npmjs.com/package/cypress-parallel) [![CI](https://github.com/tnicola/cypress-parallel/actions/workflows/ci.yml/badge.svg)](https://github.com/tnicola/cypress-parallel/actions/workflows/ci.yml) [![node](https://img.shields.io/node/v/cypress-parallel?style=flat-square)](https://www.npmjs.com/package/cypress-parallel) [![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](https://github.com/tnicola/cypress-parallel/blob/master/LICENSE)

|                                                          cypress                                                          |                                                      cypress-parallel                                                       |
| :-----------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------: |
| ![cy-serial-small](https://user-images.githubusercontent.com/38537547/114301114-92600a80-9ac3-11eb-9166-e95ae9cd5178.gif) | ![cy-parallel_small](https://user-images.githubusercontent.com/38537547/114301127-9db33600-9ac3-11eb-9bfc-c2096023bba7.gif) |

## Why cypress-parallel?

- **Cut suite times by up to 40%+ for free** — parallelize specs across CPU cores on a single machine with no Cypress Cloud subscription or extra CI runners required.
- **Duration-weighted spec splitting** — balances worker threads using actual timings from `parallel-weights.json` (with median fallback for newly added specs), even after partial failures.
- **Readable parallel logs** — choose live color-coded `[thread/total]` prefixes (`prefix`), grouped CI-friendly output (`buffer`), or raw passthrough (`inherit`) with `--logMode`.
- **Actionable summary & fast reruns** — untruncated spec paths, colorized pass/fail totals, and a copy-pasteable `npx cypress-parallel -s <script> --spec ...` command to re-run only failed specs.
- **Clean workspace & modern defaults** — auto-detects `cypress/e2e/**/*.cy.{js,jsx,ts,tsx}` (with legacy `cypress/integration` fallback), supports `npm`, `yarn`, `pnpm`, and `bun`, and cleans up temporary runner artifacts automatically.

## Requirements

- **Node.js** `20` or `>= 22`
- **Cypress** (any modern version using `cypress/e2e` or legacy `cypress/integration`)
- **`cypress-multi-reporters`** (peer dependency, `^2.0.5`)

## Quick Start

### 1. Install

```bash
npm i -D cypress-parallel
```

Or with another package manager:

```bash
yarn add -D cypress-parallel
pnpm add -D cypress-parallel
bun add -d cypress-parallel
```

### 2. Add scripts to `package.json`

```json
{
  "scripts": {
    "cy:run": "cypress run",
    "cy:parallel": "cypress-parallel -s cy:run -t auto"
  }
}
```

### 3. Run

```bash
npm run cy:parallel
```

Or run directly with `npx`:

```bash
npx cypress-parallel -s cy:run -t auto -d 'cypress/e2e/**/*.cy.js'
```

### Passing extra Cypress arguments

Use `--` passthrough (recommended — no shell escaping needed):

```bash
cypress-parallel -s cy:run -t auto -- --config baseUrl=http://localhost:3000 --env grep="smoke tests"
```

Or pass quoted arguments via `-a`:

```bash
cypress-parallel -s cy:run -t 2 -a '--config baseUrl=http://localhost:3000'
```

### Running specific specs

```bash
cypress-parallel -s cy:run -t 2 --spec cypress/e2e/auth.cy.js cypress/e2e/checkout.cy.js
```

## Sample Output

```text
[1/2] Running: cypress/e2e/checkout.cy.js
[2/2] Running: cypress/e2e/auth.cy.js
[2/2]   ✓ logs in with valid credentials (1.2s)
[1/2]   ✓ completes checkout flow (2.4s)
┌──────────────────────────────┬──────────┬──────────┬──────────┬──────────┬──────────┐
│ Spec                         │ Time     │ Tests    │ Passing  │ Failing  │ Pending  │
├──────────────────────────────┼──────────┼──────────┼──────────┼──────────┼──────────┤
│ cypress/e2e/auth.cy.js       │ 12s      │ 6        │ 6        │ 0        │ 0        │
├──────────────────────────────┼──────────┼──────────┼──────────┼──────────┼──────────┤
│ cypress/e2e/checkout.cy.js   │ 18s      │ 8        │ 8        │ 0        │ 0        │
├──────────────────────────────┼──────────┼──────────┼──────────┼──────────┼──────────┤
│ Results                      │ 30s      │ 14       │ 14       │ 0        │ 0        │
└──────────────────────────────┴──────────┴──────────┴──────────┴──────────┴──────────┘
Total run time: 30s, executed in: 19.2s, saved 10.8s (~36%)
```

When a spec fails, `cypress-parallel` lists every failing spec and prints a ready-to-run command to re-execute only those specs:

```text
Failed specs (1):
  ✖ cypress/e2e/checkout.cy.js (1 failure(s))

Re-run failed specs:
  npx cypress-parallel -s cy:run --spec cypress/e2e/checkout.cy.js
```

## How It Works

1. **Discover specs** using `--spec`, `--specsDir`, or auto-detected `cypress/e2e/**/*.cy.{js,jsx,ts,tsx}`.
2. **Load weights** from `cypress/parallel-weights.json` (or `--weightsJson`) if present.
3. **Balance threads** greedily by spec duration, falling back to the median duration for new specs.
4. **Spawn workers** running your package manager script with staggered starts (`--startDelay`) and a `CYPRESS_THREAD` index.
5. **Aggregate results** into a single summary table, update `parallel-weights.json`, clean up temp files, and exit non-zero on any failure.

## CLI Options

| Option                | Alias | Description                                                                                      | Type            |
| --------------------- | ----- | ------------------------------------------------------------------------------------------------ | --------------- |
| `--help`              |       | Show help                                                                                        |                 |
| `--version`           |       | Show version number                                                                              |                 |
| `--script`            | `-s`  | Your npm/yarn/pnpm/bun Cypress script                                                            | string          |
| `--args`              | `-a`  | Extra arguments for your Cypress script (supports quotes; or use `-- <args>`)                    | string          |
| `--threads`           | `-t`  | Number of threads, or `auto` to match available CPUs (default: `2`)                              | number / string |
| `--specsDir`          | `-d`  | Specs dir/glob (auto-detects `cypress/e2e/**/*.cy.{js,jsx,ts,tsx}` or `cypress/integration`)   | string          |
| `--spec`              |       | List of explicit Cypress spec file paths                                                         | array           |
| `--startDelay`        |       | Delay in ms between starting workers; thread 1 starts immediately (default: `2000`)              | number          |
| `--resultsDir`        |       | Directory for per-spec JSON results (defaults to a cleaned temp dir)                             | string          |
| `--keepResults`       |       | Keep generated temporary results and reporter config after run (default: `false`)                | boolean         |
| `--logMode`           |       | Output mode for parallel worker logs: `prefix`, `buffer`, or `inherit` (default: `prefix`)       | string          |
| `--weightsJson`       | `-w`  | Path to the parallel weights JSON file (default: `cypress/parallel-weights.json`)                | string          |
| `--reporter`          | `-r`  | Reporter to pass to Cypress                                                                      | string          |
| `--reporterOptions`   | `-o`  | Reporter options (comma-separated `key=value` pairs or flags)                                    | string          |
| `--reporterOptionsPath` | `-p` | Path to a `cypress-multi-reporters` config file                                                 | string          |
| `--reporterModulePath` | `-n` | Path to the `cypress-multi-reporters` module (default: `cypress-multi-reporters`)                | string          |
| `--bail`              | `-b`  | Exit on first failing thread and terminate sibling workers                                       | boolean         |
| `--verbose`           | `-v`  | Execute with verbose logging                                                                     | boolean         |
| `--strictMode`        | `-m`  | Fail if discovered spec count does not match collected results (default: `true`)                 | boolean         |

> **Monorepo note:** If `cypress-multi-reporters` is hoisted outside your Cypress package directory, pass its path with `-n`:
>
> ```json
> "cy:parallel": "cypress-parallel -s cy:run -t 4 -n ../../node_modules/cypress-multi-reporters"
> ```

## Local Parallelism vs. Multi-Machine CI / Cypress Cloud

| Capability | `cypress-parallel` | Multi-machine CI / Cypress Cloud |
| --- | --- | --- |
| Cost & setup | Free, zero extra infrastructure | Paid plans or custom CI matrix orchestration |
| Local development | Runs directly on your laptop | CI-focused |
| Single-machine CI | Maximizes CPU cores on one runner | One spec process per runner by default |
| Weighted balancing | Automatic via `parallel-weights.json` | Cloud-managed load balancing |
| Multi-machine scaling | Single machine per invocation | Scales across many machines |

Tip: you can use `cypress-parallel` standalone on local machines and single CI runners, or combine it inside each shard of a multi-machine CI matrix to squeeze full performance out of multi-core runners.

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

## Environment Variables

### `CYPRESS_THREAD`

Read `process.env.CYPRESS_THREAD` inside your Cypress config or tests to get the active worker index (`1`, `2`, `3`, ...):

```javascript
const threadIndex = process.env.CYPRESS_THREAD;
// "1", "2", "3", ...
```

## Changelog, Security & Contributing

- Release history: [CHANGELOG.md](https://github.com/tnicola/cypress-parallel/blob/master/CHANGELOG.md)
- Reporting vulnerabilities: [SECURITY.md](https://github.com/tnicola/cypress-parallel/blob/master/SECURITY.md)
- Bugs, feature requests, and PRs are welcome on [GitHub Issues](https://github.com/tnicola/cypress-parallel/issues).

## License

This project is licensed under the MIT license. See [LICENSE](https://github.com/tnicola/cypress-parallel/blob/master/LICENSE).
