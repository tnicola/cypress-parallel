# Changelog

All notable changes to `cypress-parallel` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.18.0](https://github.com/tnicola/cypress-parallel/compare/v0.17.0...v0.18.0) (2026-12-31)


### Features

* support comma-separated directories in --specsDir ([#263](https://github.com/tnicola/cypress-parallel/issues/263)) ([f851f01](https://github.com/tnicola/cypress-parallel/commit/f851f01d4121c47d659cffe193ed16c0ed753c04))


### Bug Fixes

* don't delete the user's files in --resultsDir ([#262](https://github.com/tnicola/cypress-parallel/issues/262)) ([f13ca11](https://github.com/tnicola/cypress-parallel/commit/f13ca11eed91c74fd1e7dfa7d08e5b23566393c1))


### Continuous Integration

* enforce conventional PR titles for release-please ([#260](https://github.com/tnicola/cypress-parallel/issues/260)) ([8f7f0f2](https://github.com/tnicola/cypress-parallel/commit/8f7f0f2986b2214bcb4f404ad5daa5beae7f6bf0))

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
