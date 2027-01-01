# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## Unreleased

### Changed

- Events and Listeners: question 4 now warns that a subscriber placed in `app/Listeners` and also passed to `Event::subscribe()` runs every `handle*` method twice, and question 1 says discovery registers every public `handle*` method, not only `handle()`.

## [1.1.0] - 2026-12-21

### Added

- `npm test` now also checks that questions in each chapter are numbered 1, 2, 3... without gaps or repeats, that every question has a level tag, and that the question counts in the README (the contents table and every "N questions" total) match the chapters.
- Modern PHP, question 10 now covers PHP 8.5 (pipe operator, clone with, `array_first()`/`array_last()`, `#[\NoDiscard]`, the URI extension) and PHP 8.6 (partial function application, `clamp()`, `Time\Duration`), with the PHP versions Laravel 12 and 13 support.

### Changed

- Modern PHP, question 2 said a `readonly` property cannot have a default value. That is true only before PHP 8.6.
- Security, question 1 and Laravel Core now describe CSRF protection in Laravel 13: the `PreventRequestForgery` middleware, the `Sec-Fetch-Site` check before the token, `preventRequestForgery()` and its `originOnly` mode. They only showed `validateCsrfTokens()`, which Laravel 13 deprecates.

## [1.0.1] - 2026-12-16

### Changed

- The README and the Laravel Core chapter said the answers target "Laravel 11 and later". They now name the current releases, Laravel 12 and 13, note that Laravel 13 needs PHP 8.3+, and explain that "Laravel 11+" in an answer marks the version that introduced a feature.

## [1.0.0] - 2026-12-16

### Added

- 13 chapters with 121 questions and answers, from junior to lead level: PHP fundamentals, modern PHP (8.x), Laravel core, Eloquent, queues and jobs, caching, events and listeners, testing, security, performance, APIs, architecture and lead-level topics, and SQL/MySQL essentials.
- Answers target Laravel 11+ and PHP 8.2+, in collapsible `<details>` blocks for self-testing.
- `scripts/check.mjs` (`npm test`): validates relative links and heading anchors, `<details>` balance, and one answer per question.
- Text licensed under CC BY 4.0; code examples and scripts under MIT.
