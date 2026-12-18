# Laravel Interview Guide: 121 Laravel and PHP interview questions with answers

Laravel Interview Guide is a free, open-source set of 121 Laravel and PHP interview questions for developers preparing for interviews and for the people running them, with clear, concise answers and small code examples from junior to senior and lead level. It is written by [Muhammad Asim Saleem](https://www.asimsaleem.dev).

**Start reading: [PHP Fundamentals](questions/01-php-fundamentals.md)** · Get a local copy: `git clone https://github.com/asimcreative/laravel-interview-guide.git`

[![CI](https://github.com/asimcreative/laravel-interview-guide/actions/workflows/ci.yml/badge.svg)](https://github.com/asimcreative/laravel-interview-guide/actions/workflows/ci.yml)

Answers target the current releases, **Laravel 12 and 13**, with **PHP 8.2+** (Laravel 13 needs PHP 8.3+) and MySQL 8 for the database chapter. They use the slim application skeleton that arrived in Laravel 11 (middleware, exceptions and routing configured in `bootstrap/app.php`, no Kernel files by default), so where an answer says "Laravel 11+", that is the version that introduced the feature.

## Features

- **121 questions in 13 chapters:** PHP fundamentals, modern PHP 8.x, Laravel core, Eloquent, queues, caching, events, testing, security, performance, APIs, architecture and SQL/MySQL.
- **Tagged by level:** every question is marked `Junior`, `Mid`, `Senior` or `Lead`.
- **Self-test format:** every answer is hidden in a collapsible block, so you can answer first and check after.
- **Short code examples** in PHP, Laravel and SQL where they make the answer clearer.
- **Checked in CI:** `npm test` verifies every link, anchor and answer block.

## Contents

| # | Chapter | Questions | Covers |
| --- | --- | --- | --- |
| 1 | [PHP Fundamentals](questions/01-php-fundamentals.md) | 12 | Comparison and types, strict types, interfaces vs abstract classes, traits, late static binding, magic methods, generators, closures, exceptions, autoloading, PSRs |
| 2 | [Modern PHP (8.x)](questions/02-modern-php.md) | 10 | Enums, readonly, `match`, named arguments, constructor promotion, first-class callables, the type system, nullsafe, attributes, PHP 8.3 and 8.4 |
| 3 | [Laravel Core](questions/03-laravel-core.md) | 12 | Request lifecycle, service container, providers, facades, middleware, the Laravel 11 skeleton, route model binding, form requests, config, exceptions, scheduler, lazy collections |
| 4 | [Eloquent ORM](questions/04-eloquent.md) | 13 | Relationships, N+1 and eager loading, scopes, accessors and casts, events and observers, chunking and lazy loading, upserts, soft deletes, pivots, pagination |
| 5 | [Queues and Jobs](questions/05-queues-jobs.md) | 8 | Dispatching, retries and backoff, idempotency and unique jobs, `afterCommit`, chains and batches, model serialization, workers in production, rate limiting |
| 6 | [Caching](questions/06-caching.md) | 6 | `remember`, invalidation, tags, stampedes and locks, framework caches, HTTP caching, common mistakes |
| 7 | [Events and Listeners](questions/07-events-listeners.md) | 5 | Event discovery, queued listeners, observers vs domain events, subscribers, when events hurt |
| 8 | [Testing](questions/08-testing.md) | 8 | Feature vs unit, database traits, factories, fakes, authorization tests, mocks and spies, time travel, JSON APIs |
| 9 | [Security](questions/09-security.md) | 10 | CSRF, XSS and Blade escaping, SQL injection and bindings, mass assignment, gates and policies, rate limiting, hashing vs encryption, uploads, production config, IDOR and signed URLs |
| 10 | [Performance](questions/10-performance.md) | 7 | Finding bottlenecks, production optimization, efficient Eloquent, Octane, large exports, deep pagination, OPcache and JIT |
| 11 | [Building APIs](questions/11-apis.md) | 8 | API resources, Sanctum, Sanctum vs Passport, versioning, status codes and errors, pagination, idempotency keys, calling external APIs |
| 12 | [Architecture and Lead-Level](questions/12-architecture-lead.md) | 12 | Service and action classes, repository pattern trade-offs, DDD-lite, SOLID, code review, scaling, zero-downtime deploys, large-table migrations, multi-tenancy, observability, upgrades, incidents |
| 13 | [SQL and MySQL Essentials](questions/13-sql-mysql.md) | 10 | Indexes and the leftmost prefix, `EXPLAIN`, joins, `WHERE` vs `HAVING`, ACID and transactions, isolation levels, locking and overselling, data types, sargability, normalization |

Each question is tagged with a level: `Junior`, `Mid`, `Senior` or `Lead`.

## How to use this guide

- **Preparing for an interview:** read the question, answer out loud or on paper, then open the answer. Mark the ones you missed and come back to them.
- **Interviewing candidates:** pick a few questions per level and use the answers as a reference. The best follow-up is usually "why?" or "what would go wrong if...?"
- **Leveling up:** the senior and lead questions (queues, caching, architecture, SQL) reflect problems that come up in real production apps. Try the code examples in a fresh Laravel project.

The answers are deliberately concise. Each chapter is a starting point; the [official Laravel documentation](https://laravel.com/docs) and the [PHP manual](https://www.php.net/manual/en/) are the source of truth.

## FAQ

### Is the Laravel Interview Guide free?

Yes. The text is licensed under CC BY 4.0 and the code examples under MIT, so you can read, share and adapt it, including commercially, with credit.

### Which Laravel and PHP versions do the answers cover?

Laravel 12 and 13 with PHP 8.2 or newer (Laravel 13 needs PHP 8.3+), and MySQL 8 for the SQL chapter. Features introduced earlier are marked with the version that added them, such as "Laravel 11+".

### Is it for junior or senior developers?

Both. Each question is tagged `Junior`, `Mid`, `Senior` or `Lead`, and the later chapters on queues, caching, architecture and SQL focus on senior and lead-level problems from production apps.

### Can I use these questions to interview candidates?

Yes. Pick a few questions per level and use the answers as a reference; the best follow-up is usually "why?" or "what would go wrong if...?".

### How do I report a wrong or outdated answer?

Open an issue or a pull request with a link to the relevant Laravel or PHP documentation. The [Contributing](#contributing) section shows the question format.

## Checks

```bash
npm test
```

`scripts/check.mjs` (Node 18+, no dependencies) verifies that every relative Markdown link resolves (including `#anchors` to headings), that every `<details>` has a matching `</details>` and a `<summary>`, that every numbered question has exactly one answer block, a level tag and the next number in sequence, and that the question counts in this README match the chapters. It also prints the number of questions per chapter.

## Contributing

Corrections and new questions are welcome.

- **Found a mistake or an outdated answer?** Open an issue or a pull request with a link to the relevant documentation.
- **Adding a question:** add it to the right chapter, continue the numbering, tag the level, and follow the existing format:

  ````markdown
  ### 14. Your question here? `Mid`

  <details>
  <summary>Show answer</summary>

  A concise answer, then a short example if it helps.

  ```php
  // code
  ```

  </details>
  ````

- Keep answers accurate for the currently supported Laravel versions, and mention the version when a feature is new.
- Update the question count in the table above and run `npm test` before opening a pull request.

## License

The guide's text is licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](LICENSE): you may share and adapt it, including commercially, as long as you give appropriate credit. The code examples and the scripts in this repository are licensed under the [MIT License](LICENSE-CODE), so you can use the snippets freely in your own projects.

Copyright © 2026 Muhammad Asim Saleem. Built by [Muhammad Asim Saleem](https://www.asimsaleem.dev).
