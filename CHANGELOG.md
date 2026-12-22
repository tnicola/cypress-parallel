# Changelog

All notable changes to `cypress-parallel` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `engines` field (`"node": "20 || >=22"`) and `files` allowlist in `lib/package.json`.
- Zero-dependency Node unit test suite (`lib/test/p0-reliability.test.js`) executed in CI.
- Dependabot configuration, `SECURITY.md`, and issue/PR templates.

### Changed
- Removed `mocha` from `lib/package.json` runtime dependencies by making `json-stream.reporter.js` and `simple-spec.reporter.js` self-contained (#225).
- Removed unused `fs-extra` runtime dependency in favor of Node's built-in `fs` module.
- Replaced the legacy Angular `pizza-demo` app with a zero-dependency Node test fixture server (#240).
- Ignored ESM-only `cross-spawn >= 8` and `is-npm >= 6` updates in Dependabot for `lib/`.

### Fixed
- Propagated non-zero worker exit codes, signal terminations (`exitCode === null`), and spawn errors so CI no longer exits `0` silently when a worker fails (#219).
- Made `cleanResultsPath()` synchronous and `json-stream.reporter.js` directory creation recursive to prevent startup and concurrent `EEXIST` race conditions.
- Patched `cross-spawn` (`^7.1.2`) and upgraded `glob` (`^15.0.9`) in `lib/` to resolve known security advisories.
- Fixed CLI examples, option types, typos, and README badges in `README.md` and `lib/README.md` (#226).

## [0.15.0] - 2025-03-04

Previous published npm release.
