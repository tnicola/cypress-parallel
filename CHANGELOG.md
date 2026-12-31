# Changelog

All notable changes to `cypress-parallel` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.18.0](https://github.com/tnicola/cypress-parallel/compare/v0.17.0...v0.18.0) (2026-12-31)

### Features

* deterministic weighted multi-machine CI sharding (`--shard <index>/<total>`) ([#258](https://github.com/tnicola/cypress-parallel/pull/258), closes [#76](https://github.com/tnicola/cypress-parallel/issues/76))
* per-thread watchdog timeout (`--timeout <duration>`) with `SIGTERM` → `SIGKILL` escalation ([#258](https://github.com/tnicola/cypress-parallel/pull/258), closes [#213](https://github.com/tnicola/cypress-parallel/issues/213))
* sequential spec groups (`--group <pattern>`) across threads and shards ([#259](https://github.com/tnicola/cypress-parallel/pull/259), closes [#63](https://github.com/tnicola/cypress-parallel/issues/63))
* automatic failed/crashed spec retries (`--retries <n>`) ([#259](https://github.com/tnicola/cypress-parallel/pull/259))
* preserve & EMA-smooth `parallel-weights.json` on partial runs, deterministic sorted output, and `--no-updateWeights` ([#255](https://github.com/tnicola/cypress-parallel/pull/255), closes [#180](https://github.com/tnicola/cypress-parallel/issues/180))
* support comma-separated directories in `--specsDir` / `-d` ([#263](https://github.com/tnicola/cypress-parallel/pull/263), closes [#160](https://github.com/tnicola/cypress-parallel/issues/160))

### Bug Fixes

* don't delete the user's files in custom `--resultsDir` ([#262](https://github.com/tnicola/cypress-parallel/pull/262))
* print `test.err.message` by default in `simple-spec.reporter.js`, write `json-stream.reporter.js` atomically on `end`, and skip corrupt/non-JSON files in `collectResults()` ([#255](https://github.com/tnicola/cypress-parallel/pull/255))

### CI & Dependencies

* enforce Conventional Commit PR titles for `release-please` ([#260](https://github.com/tnicola/cypress-parallel/pull/260))
* bump `glob` to `15.0.12` in `/lib` ([#256](https://github.com/tnicola/cypress-parallel/pull/256)), `cypress` to `16.7.0` ([#257](https://github.com/tnicola/cypress-parallel/pull/257)), and `minimatch` to `11.0.31` ([#264](https://github.com/tnicola/cypress-parallel/pull/264))

## [0.17.0](https://github.com/tnicola/cypress-parallel/compare/v0.16.1...v0.17.0) (2026-12-24)


### Miscellaneous Chores

* **deps:** ignore ESM-only yargs &gt;= 18 in dependabot ([#251](https://github.com/tnicola/cypress-parallel/issues/251)) ([ca2f6be](https://github.com/tnicola/cypress-parallel/commit/ca2f6befb4643a183063f7fb9aa931b50c31baf8))

## [Unreleased]

## [0.16.1] - 2026-12-23

### Changed
- Added GitHub Actions Staged Trusted Publishing workflow (`publish.yml`) targeting the `AutoPublish` environment (#243).

### Fixed
- Write `multi-reporter-config.json` once before spawning worker threads instead of concurrently per thread.
- Stop passing an empty-string argument (`''`) when invoking `yarn`.
- Fix missing `-s` flag in the CLI usage error message (`cypress-parallel -s <cypress-script>`).

## [0.16.0] - 2026-12-22

### Added
- `engines` field (`"node": "20 || >=22"`) and `files` allowlist in `lib/package.json` (#241).
- Zero-dependency Node unit test suite (`lib/test/p0-reliability.test.js`) executed in CI (#241).
- Dependabot configuration, `SECURITY.md`, and issue/PR templates (#230).

### Changed
- Removed `mocha` from `lib/package.json` runtime dependencies by making `json-stream.reporter.js` and `simple-spec.reporter.js` self-contained (#225, #228).
- Removed unused `fs-extra` runtime dependency in favor of Node's built-in `fs` module (#241).
- Replaced the legacy Angular `pizza-demo` app with a zero-dependency Node test fixture server (#240).
- Ignored ESM-only `cross-spawn >= 8` and `is-npm >= 6` updates in Dependabot for `lib/` (#241).

### Fixed
- Propagated non-zero worker exit codes, signal terminations (`exitCode === null`), and spawn errors so CI no longer exits `0` silently when a worker fails (#219, #241).
- Made `cleanResultsPath()` synchronous and `json-stream.reporter.js` directory creation recursive to prevent startup and concurrent `EEXIST` race conditions (#241).
- Patched `cross-spawn` (`^7.1.2`) and upgraded `glob` (`^15.0.9`) in `lib/` to resolve known security advisories (#228).
- Fixed CLI examples, option types, typos, and README badges in `README.md` and `lib/README.md` (#226).

## [0.15.0] - 2025-03-17

Previous published npm release.

[Unreleased]: https://github.com/tnicola/cypress-parallel/compare/v0.16.1...HEAD
[0.16.1]: https://github.com/tnicola/cypress-parallel/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/tnicola/cypress-parallel/compare/0.15.0...v0.16.0
