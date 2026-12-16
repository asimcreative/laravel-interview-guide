# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [1.0.1] - 2026-12-16

### Changed

- The README and the Laravel Core chapter said the answers target "Laravel 11 and later". They now name the current releases, Laravel 12 and 13, note that Laravel 13 needs PHP 8.3+, and explain that "Laravel 11+" in an answer marks the version that introduced a feature.

## [1.0.0] - 2026-12-16

### Added

- 13 chapters with 121 questions and answers, from junior to lead level: PHP fundamentals, modern PHP (8.x), Laravel core, Eloquent, queues and jobs, caching, events and listeners, testing, security, performance, APIs, architecture and lead-level topics, and SQL/MySQL essentials.
- Answers target Laravel 11+ and PHP 8.2+, in collapsible `<details>` blocks for self-testing.
- `scripts/check.mjs` (`npm test`): validates relative links and heading anchors, `<details>` balance, and one answer per question.
- Text licensed under CC BY 4.0; code examples and scripts under MIT.
