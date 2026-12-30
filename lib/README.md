<div align="center">

<h1>⚡ cypress-parallel</h1>

<p><strong>Run Cypress E2E tests in parallel on a single machine — locally or in CI, with weighted spec splitting and zero Cypress Cloud required.</strong></p>

<p>
  <a href="https://www.npmjs.com/package/cypress-parallel"><img src="https://img.shields.io/npm/v/cypress-parallel?style=flat-square&color=10b981" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/cypress-parallel"><img src="https://img.shields.io/npm/dm/cypress-parallel?style=flat-square&color=0ea5e9" alt="npm downloads"></a>
  <a href="https://github.com/tnicola/cypress-parallel/actions/workflows/ci.yml"><img src="https://github.com/tnicola/cypress-parallel/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/cypress-parallel"><img src="https://img.shields.io/node/v/cypress-parallel?style=flat-square" alt="node version"></a>
  <a href="https://github.com/tnicola/cypress-parallel/blob/master/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="License: MIT"></a>
</p>

<p>
  <a href="#quick-start">Quick Start</a> ·
  <a href="#sample-output">Sample Output</a> ·
  <a href="#cli-options">CLI Options</a> ·
  <a href="#guides-faq">Guides &amp; FAQ</a> ·
  <a href="https://github.com/tnicola/cypress-parallel/blob/master/CHANGELOG.md">Changelog</a>
</p>

</div>

|                                                          cypress                                                          |                                                      cypress-parallel                                                       |
| :-----------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------: |
| ![cy-serial-small](https://user-images.githubusercontent.com/38537547/114301114-92600a80-9ac3-11eb-9166-e95ae9cd5178.gif) | ![cy-parallel_small](https://user-images.githubusercontent.com/38537547/114301127-9db33600-9ac3-11eb-9bfc-c2096023bba7.gif) |

<a id="why-cypress-parallel"></a>

## ✨ Why cypress-parallel?

| | Feature | Benefit |
| :---: | :--- | :--- |
| ⚡ | **Free single-machine parallelism** | Cut suite times by **up to 40%+** across CPU cores with no Cypress Cloud subscription or extra CI runners. |
| ⚖️ | **Duration-weighted scheduling** | Balances workers using actual timings from `parallel-weights.json` (median fallback for new specs), even after partial failures. |
| 🎨 | **Readable parallel logs** | Live color-coded `[thread/total]` prefixes (`prefix`), grouped CI-friendly output (`buffer`), or raw passthrough (`inherit`) via `--logMode`. |
| 🔁 | **Actionable summary & reruns** | Untruncated spec paths, colorized pass/fail totals, and a copy-pasteable command to re-run only failed specs. |
| 🧹 | **Clean workspace & modern defaults** | Auto-detects `cypress/e2e/**/*.cy.{js,jsx,ts,tsx}` (with legacy `cypress/integration` fallback), supports `npm`, `yarn`, `pnpm`, and `bun`, and auto-cleans temp files. |

<a id="requirements"></a>

## 📦 Requirements

- **Node.js** `20` or `>= 22`
- **Cypress** (modern `cypress/e2e` or legacy `cypress/integration`)
- **`cypress-multi-reporters`** (peer dependency, `^2.0.5`)

<a id="quick-start"></a>

## 🚀 Quick Start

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

### Running multiple directories

```bash
cypress-parallel -s cy:run -d "cypress/e2e/auth,cypress/e2e/shop/checkout"
```

`-d` searches each directory recursively and runs overlapping specs only once. Commas in glob patterns such as `'cypress/e2e/{auth,shop}/**/*.cy.{js,ts}'` stay part of the pattern. Explicit `--spec` paths take precedence over `-d`.

### Running specific specs

```bash
cypress-parallel -s cy:run -t 2 --spec cypress/e2e/auth.cy.js cypress/e2e/checkout.cy.js
```

<a id="sample-output"></a>

## 🖥️ Sample Output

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

<a id="how-it-works"></a>

## ⚙️ How It Works

1. **🔍 Discover specs** using `--spec`, `--specsDir`, or auto-detected `cypress/e2e/**/*.cy.{js,jsx,ts,tsx}`.
2. **📄 Load weights** from `cypress/parallel-weights.json` (or `--weightsJson`) if present.
3. **⚖️ Balance threads** greedily by spec duration, falling back to the median duration for new specs.
4. **🚀 Spawn workers** running your package manager script with staggered starts (`--startDelay`) and a `CYPRESS_THREAD` index.
5. **📊 Aggregate results** into a single summary table, update `parallel-weights.json`, clean up temp files, and exit non-zero on any failure.

<a id="cli-options"></a>

## 🛠️ CLI Options

| Option                  | Alias | Description                                                                                    | Type            |
| ----------------------- | ----- | ---------------------------------------------------------------------------------------------- | --------------- |
| `--help`                |       | Show help                                                                                      |                 |
| `--version`             |       | Show version number                                                                            |                 |
| `--script`              | `-s`  | Your npm/yarn/pnpm/bun Cypress script                                                          | string          |
| `--args`                | `-a`  | Extra arguments for your Cypress script (supports quotes; or use `-- <args>`)                  | string          |
| `--threads`             | `-t`  | Number of threads, or `auto` to match available CPUs (default: `2`)                            | number / string |
| `--specsDir`            | `-d`  | Comma-separated directories or a glob (auto-detects `cypress/e2e/**/*.cy.{js,jsx,ts,tsx}` or `cypress/integration`) | string          |
| `--spec`                |       | List of explicit Cypress spec file paths                                                       | array           |
| `--startDelay`          |       | Delay in ms between starting workers; thread 1 starts immediately (default: `2000`)            | number          |
| `--resultsDir`          |       | Directory for per-spec JSON results (defaults to a cleaned temp dir)                           | string          |
| `--keepResults`         |       | Keep generated temporary results and reporter config after run (default: `false`)              | boolean         |
| `--logMode`             |       | Output mode for parallel worker logs: `prefix`, `buffer`, or `inherit` (default: `prefix`)     | string          |
| `--weightsJson`         | `-w`  | Path to the parallel weights JSON file (default: `cypress/parallel-weights.json`; partial runs merge & smooth timings) | string |
| `--updateWeights`       |       | Update the parallel weights JSON file after the run (use `--no-updateWeights` to disable; default: `true`)     | boolean         |
| `--shard`               |       | Run a deterministic weighted subset of specs for multi-machine CI (e.g. `1/3`)                                  | string          |
| `--timeout`             |       | Per-thread timeout watchdog (e.g. `10m`, `300s`, `60000ms`; `0` disables)                                        | string          |
| `--group`               |       | Directory or glob pattern(s) of specs that must run sequentially on the same thread (and shard)                  | array           |
| `--retries`             |       | Number of times to automatically re-run failed or crashed specs (default: `0`)                                   | number          |
| `--reporter`            | `-r`  | Reporter to pass to Cypress                                                                    | string          |
| `--reporterOptions`     | `-o`  | Reporter options (comma-separated `key=value` pairs or flags)                                  | string          |
| `--reporterOptionsPath` | `-p`  | Path to a `cypress-multi-reporters` config file                                                | string          |
| `--reporterModulePath`  | `-n`  | Path to the `cypress-multi-reporters` module (default: `cypress-multi-reporters`)              | string          |
| `--bail`                | `-b`  | Exit on first failing thread and terminate sibling workers                                     | boolean         |
| `--verbose`             | `-v`  | Execute with verbose logging                                                                   | boolean         |
| `--strictMode`          | `-m`  | Fail if discovered spec count does not match collected results (default: `true`)               | boolean         |

> **Monorepo note:** If `cypress-multi-reporters` is hoisted outside your Cypress package directory, pass its path with `-n`:
>
> ```json
> "cy:parallel": "cypress-parallel -s cy:run -t 4 -n ../../node_modules/cypress-multi-reporters"
> ```

<a id="comparison"></a>

## 🆚 Local Parallelism vs. Multi-Machine CI / Cypress Cloud

| Capability            | `cypress-parallel`                        | Multi-machine CI / Cypress Cloud                 |
| --------------------- | ----------------------------------------- | ------------------------------------------------ |
| Cost & setup          | Free, zero extra infrastructure           | Paid plans or custom CI matrix orchestration     |
| Local development     | Runs directly on your laptop              | CI-focused                                       |
| Single-machine CI     | Maximizes CPU cores on one runner         | One spec process per runner by default           |
| Weighted balancing    | Automatic via `parallel-weights.json`     | Cloud-managed load balancing                     |
| Multi-machine scaling | Built-in weighted `--shard <index>/<total>` for free CI matrices | Scales across many machines |

Tip: use `cypress-parallel` standalone on local machines and single CI runners, or combine it inside each shard of a multi-machine CI matrix to squeeze full performance out of multi-core runners.

<a id="guides-faq"></a>

## 📚 Guides & FAQ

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

### Multi-machine CI sharding (`--shard`)

Combine weighted multi-machine sharding (`--shard <index>/<total>`) with local multi-core parallelism (`-t auto`) to scale across both CI runners and CPU cores with no Cypress Cloud subscription:

```yaml
strategy:
  fail-fast: false
  matrix:
    shard: [1, 2, 3]

steps:
  - uses: actions/checkout@v7
  - run: npm ci
  - run: npx cypress-parallel -s cy:run -t auto --shard ${{ matrix.shard }}/3 --timeout 10m
```

Pair this with a cached `cypress/parallel-weights.json` so shards stay balanced by actual spec duration.

### Sequential spec groups (`--group`) & flaky spec retries (`--retries`)

Keep specs that share mutable backend state or fixtures running sequentially on the same worker (and same CI shard) with `--group`, and automatically re-run only failed or crashed specs with `--retries`:

```bash
cypress-parallel -s cy:run -t auto --group cypress/e2e/billing cypress/e2e/admin --retries 1
```

Each `--group` pattern accepts a directory path or glob (for example `cypress/e2e/billing/**/*.cy.js`). Only specs that failed or terminated without writing results are retried.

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

<a id="environment-variables"></a>

## 🔧 Environment Variables

### `CYPRESS_THREAD`

Read `process.env.CYPRESS_THREAD` inside your Cypress config or tests to get the active worker index (`1`, `2`, `3`, ...):

```javascript
const threadIndex = process.env.CYPRESS_THREAD;
// "1", "2", "3", ...
```

<a id="changelog-security-contributing"></a>

## 📄 Changelog, Security & Contributing

- Release history: [CHANGELOG.md](https://github.com/tnicola/cypress-parallel/blob/master/CHANGELOG.md)
- Reporting vulnerabilities: [SECURITY.md](https://github.com/tnicola/cypress-parallel/blob/master/SECURITY.md)
- Bugs, feature requests, and PRs are welcome on [GitHub Issues](https://github.com/tnicola/cypress-parallel/issues).

<a id="license"></a>

## 📜 License

This project is licensed under the MIT license. See [LICENSE](https://github.com/tnicola/cypress-parallel/blob/master/LICENSE).
