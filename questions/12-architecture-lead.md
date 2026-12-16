# 12. Architecture and Lead-Level

Structuring larger codebases, design trade-offs, code review, scaling, deployments and running a team's production systems.

[Back to contents](../README.md#contents)

---

### 1. Where should business logic live in a Laravel app? `Mid`

<details>
<summary>Show answer</summary>

Not in controllers, and not scattered across models and listeners. A common, pragmatic structure:

- **Controllers** handle HTTP only: authorize, validate (via form requests), call one use case, return a response.
- **Action or service classes** hold use cases (`PlaceOrder`, `CancelOrder`, `BookCourier`). They can be called from controllers, jobs, Artisan commands and tests alike.
- **Models** hold persistence concerns plus small domain rules about themselves (`$order->isCancellable()`), relationships, scopes and casts.

```php
final class PlaceOrder
{
    public function __construct(
        private readonly StockService $stock,
        private readonly CodRiskChecker $risk,
    ) {}

    public function handle(Customer $customer, Cart $cart, string $paymentMethod): Order
    {
        return DB::transaction(function () use ($customer, $cart, $paymentMethod) {
            $this->stock->reserve($cart);

            $order = $customer->orders()->create([
                'payment_method' => $paymentMethod,
                'total' => $cart->total(),
                'requires_call' => $this->risk->isHighRisk($customer, $cart),
            ]);

            $order->items()->createMany($cart->toOrderItems());

            OrderPlaced::dispatch($order);

            return $order;
        });
    }
}
```

The controller shrinks to a few lines, the use case is reusable, and it can be tested without HTTP.

</details>

### 2. Should you use the repository pattern with Eloquent? `Senior`

<details>
<summary>Show answer</summary>

It depends on what problem you are solving.

**Arguments for:**

- It hides complex or reused queries behind intention-revealing methods (`OrderRepository::pendingCodOlderThan()`).
- It lets you swap the data source, for example when part of the data comes from an external API.
- It makes it possible to fake persistence in unit tests.

**Arguments against (in typical Laravel apps):**

- Eloquent already is an abstraction (an Active Record with a query builder). A one-to-one wrapper (`find`, `all`, `create`, `update`) adds files without adding value.
- Repositories often leak Eloquent anyway (returning models, builders or collections), so the "swappable" benefit is mostly theoretical.
- Laravel's testing tools (`RefreshDatabase`, factories) make testing against a real database easy.

A balanced approach: use **query scopes** and **dedicated query classes** for complex reads, **action classes** for writes, and introduce a repository interface only at real boundaries (multiple data sources, external systems, or a domain you deliberately isolate from the framework). Be ready to explain the trade-off rather than claiming one answer is always right.

</details>

### 3. What does "DDD-lite" look like in a Laravel codebase? `Senior`

<details>
<summary>Show answer</summary>

Taking the useful parts of Domain-Driven Design without the full ceremony:

- **Group code by business domain** instead of only by technical type, once the app is big enough: `app/Domain/Orders/{Actions,Models,Events,Enums}`, `app/Domain/Billing/...`. The HTTP layer stays in `app/Http`.
- **Ubiquitous language:** class and method names match what the business says (`Order::confirmByCall()`, `Shipment::markReturnedToOrigin()`), not just `update()`.
- **Value objects** for concepts with rules: `Money`, `PhoneNumber`, `Address`. They are immutable, validate themselves and are compared by value.
- **DTOs** to pass structured data between layers instead of loose arrays.
- **Domain events** for meaningful business facts.
- **Clear boundaries:** a domain talks to another through its actions or events, not by reaching into its tables.

```php
final readonly class PhoneNumber
{
    public function __construct(public string $e164)
    {
        if (! preg_match('/^\+92\d{10}$/', $e164)) {
            throw new InvalidArgumentException("Invalid Pakistani mobile number: {$e164}");
        }
    }

    public static function fromLocal(string $input): self
    {
        $digits = preg_replace('/\D/', '', $input);

        return new self('+92' . substr($digits, -10));
    }
}
```

Avoid copying full DDD (aggregates, repositories everywhere, separate persistence models) into a CRUD app. Apply it where the domain is genuinely complex.

</details>

### 4. How do the SOLID principles apply in Laravel? `Mid`

<details>
<summary>Show answer</summary>

- **S**ingle responsibility: a form request validates, a resource formats, an action performs one use case. A 2,000-line `OrderController` violates it.
- **O**pen/closed: add behaviour by adding classes, not by editing a growing `switch`. For example, each courier implements a `Courier` interface, and a new courier is a new class.
- **L**iskov substitution: every `Courier` implementation must honour the contract (same return types, no surprise exceptions), so callers do not need `instanceof` checks.
- **I**nterface segregation: small interfaces (`CanTrackShipments`, `CanCancelShipments`) instead of one huge interface that some couriers cannot fully implement.
- **D**ependency inversion: depend on interfaces and inject them. Laravel's container binds the implementation:

```php
$this->app->bind(Courier::class, fn () => match (config('services.courier.default')) {
    'leopards' => app(LeopardsCourier::class),
    'tcs' => app(TcsCourier::class),
});
```

Use SOLID as guidance for change-heavy code, not as a reason to wrap every class in an interface.

</details>

### 5. What do you look for in a code review, and how do you set team standards? `Lead`

<details>
<summary>Show answer</summary>

**Automate the trivial parts** so humans review what matters:

- **Laravel Pint** for formatting (no style debates in reviews).
- **Larastan** (PHPStan for Laravel) at an agreed level, raised over time.
- **Tests** in CI on every pull request, against the production database engine.
- Optionally **Rector** for automated refactors and upgrades, and `composer audit` for vulnerable dependencies.

**What reviewers focus on:**

1. **Correctness:** does it do what the ticket says, including edge cases (empty states, concurrency, time zones, money rounding)?
2. **Security:** authorization on every endpoint, validated input only, no raw SQL with user input, no secrets in code.
3. **Data and performance:** N+1 queries, missing indexes, unbounded queries, and migrations that are reversible and safe for large tables and zero-downtime deploys.
4. **Tests:** meaningful coverage of the behaviour and the failure paths.
5. **Design and readability:** names, size, consistency with existing patterns, no premature abstraction.

**How:** keep pull requests small, review within a day, comment on the code (not the person), separate "must fix" from "suggestion/nit", and explain why. Write the conventions down (a short CONTRIBUTING guide and a PR template) so standards don't live only in the lead's head.

</details>

### 6. How do you scale a Laravel application? `Lead`

<details>
<summary>Show answer</summary>

Scale step by step, measuring each time:

1. **Optimize first:** fix N+1 queries, add indexes, cache expensive reads, move slow work to queues. This alone often goes a long way.
2. **Make the app servers stateless** so you can run several behind a load balancer:
   - sessions in Redis or the database (not files);
   - cache and locks in Redis;
   - uploads on S3-compatible storage (not the local disk);
   - scheduled tasks with `onOneServer()`.
3. **Scale workers separately** from web servers, with dedicated queues for heavy or slow jobs (Horizon helps here).
4. **Scale the database:** a bigger instance, then **read replicas** using Laravel's `read`/`write` connection config with `sticky => true` (so a user reads their own writes), connection pooling, and archiving old data.
5. **Cache at the edge:** a CDN for assets and public pages, HTTP caching headers.
6. **Consider Octane** to raise per-server throughput once the basics are done.
7. Only then consider splitting out services, for the parts with clearly different scaling or ownership needs.

</details>

### 7. How do you deploy a Laravel app with zero downtime? `Lead`

<details>
<summary>Show answer</summary>

Use **atomic releases**: build each release in its own directory and switch a symlink when it is ready (as Envoyer, Deployer and Forge's zero-downtime deployments do).

1. Clone or upload the code to `releases/2026-12-16-1030/`.
2. `composer install --no-dev --optimize-autoloader` and build assets (`npm ci && npm run build`), or ship prebuilt artifacts from CI.
3. Symlink shared items into the release: `.env` and `storage/`.
4. Run `php artisan migrate --force`. Migrations must be **backward compatible**, because the old code keeps serving traffic until the switch.
5. Run `php artisan optimize`.
6. **Atomically switch** `current` to the new release (create a temporary symlink, then `mv -Tf current_tmp current`, which is a single atomic rename; `ln -sfn` briefly removes the link), then reload PHP-FPM gracefully (to refresh OPcache) and run `php artisan queue:restart`.
7. Keep the last few releases for instant **rollback** (point the symlink back).

Expand and contract changes over two deployments: first add new columns or tables (old code ignores them), deploy code that uses them, and remove old columns in a later release. Avoid `php artisan down` for routine deploys; use it only for changes that truly need downtime.

</details>

### 8. How do you change the schema of a very large table safely? `Lead`

<details>
<summary>Show answer</summary>

A naive `ALTER TABLE` on a table with tens of millions of rows can lock it or saturate I/O and take the site down. Approach:

- **Know your database's online DDL support.** MySQL 8 can add columns with `ALGORITHM=INSTANT` in many cases, and can build indexes with `ALGORITHM=INPLACE, LOCK=NONE`. For operations it cannot do online, use tools like `gh-ost` or `pt-online-schema-change`, which copy the table in the background and swap it in.
- **Expand and contract** instead of destructive changes:
  1. Add the new nullable column (or table).
  2. Deploy code that writes to both the old and new column.
  3. Backfill existing rows **in batches** from a queued job or command (`chunkById`, short transactions, pauses between batches).
  4. Switch reads to the new column; add `NOT NULL` or constraints once the data is complete.
  5. Remove the old column in a later release.
- **Never rename or drop a column** that running code still uses in the same deploy.
- Test the migration on a production-sized copy and time it. Run heavy changes off-peak, and keep a rollback plan.

</details>

### 9. What are the main approaches to multi-tenancy in Laravel? `Lead`

<details>
<summary>Show answer</summary>

| Approach | How | Pros | Cons |
| --- | --- | --- | --- |
| **Single database, `tenant_id` column** | Global scope plus a tenant resolver (domain, subdomain or header) | Simple, cheap, easy cross-tenant reporting and migrations | One missed scope leaks data; noisy neighbours; per-tenant restore is hard |
| **Database per tenant** | Switch the connection per request or job | Strong isolation, per-tenant backup and restore, can place big tenants on their own servers | Migrations across N databases, more connections, harder reporting |
| **Schema per tenant** (PostgreSQL) | Switch `search_path` | Middle ground | PostgreSQL-specific; still N schemas to migrate |

Whatever the approach, tenant context must flow everywhere: HTTP requests, **queued jobs** (store the tenant ID on the job), scheduled commands, cache keys, file storage paths and broadcasting channels. Packages such as `stancl/tenancy` and `spatie/laravel-multitenancy` handle much of this. Add automated tests that prove tenant A can never read tenant B's data.

</details>

### 10. How do you make a Laravel app observable in production? `Senior`

<details>
<summary>Show answer</summary>

- **Structured logs with context.** Laravel 11's `Context` facade adds data that is attached to every log entry and **propagated to queued jobs**:

```php
// In a middleware
Context::add('request_id', (string) Str::uuid());
Context::add('user_id', $request->user()?->id);

Log::info('Order placed', ['order_id' => $order->id]);   // includes the context above
```

- **Error tracking** (Sentry, Flare, Bugsnag or similar), with alerts that go to people who will act on them.
- **Metrics and dashboards:** Laravel Pulse for slow requests, slow queries, jobs and exceptions; Horizon for queue throughput and failures; database and server metrics.
- **Health checks:** the built-in `/up` route for load balancers and uptime monitors (listen for the `DiagnosingHealth` event to add checks such as database or Redis connectivity).
- **Alerting on symptoms users feel:** error rate, latency, queue wait time and failed jobs, rather than only CPU usage.
- Log channels set up with daily rotation or shipping to a central log store, and no secrets or personal data in logs.

</details>

### 11. How do you keep a Laravel application up to date and manage technical debt? `Lead`

<details>
<summary>Show answer</summary>

- **Know the support policy:** Laravel ships a major version about once a year. Each version gets bug fixes for 18 months and security fixes for 2 years. Plan upgrades before a version leaves security support, along with your PHP version.
- **Upgrade in small steps:** one major version at a time, following the official upgrade guide. Tools like Laravel Shift and Rector automate much of the mechanical work.
- **A good test suite is the enabler.** Without tests, every upgrade is a risk, so invest in feature tests around critical flows (checkout, payments, order status) first.
- **Keep dependencies current** with regular `composer outdated` / `composer update` cycles, and remove abandoned packages.
- **Make debt visible:** track it as tickets with a business reason ("slows every checkout change"), reserve regular capacity for it (for example a fixed share of each sprint), and pay it down where you are already changing code.
- Avoid big-bang rewrites; refactor incrementally behind tests.

</details>

### 12. Production is down after a deploy. What do you do? `Lead`

<details>
<summary>Show answer</summary>

1. **Stabilise first, debug later.** If the deploy is the likely cause, **roll back** (switch the symlink to the previous release, or redeploy the last good build). Restoring service matters more than finding the root cause right now.
2. **Communicate:** one person coordinates, one channel for updates, and a short status message for support staff and customers.
3. **Gather evidence:** error tracker, logs (with request IDs), failed jobs, recent migrations, config changes and third-party status pages.
4. **Watch out for irreversible steps:** if a migration already ran, check whether the old code works with the new schema (this is why migrations must be backward compatible) before rolling back code.
5. **Verify recovery** with real checks (place a test order, check queue throughput), not just "the homepage loads".
6. **Blameless post-mortem:** timeline, root cause, why it was not caught (tests, staging, review), and concrete follow-up actions with owners, such as adding a test, an alert or a deploy-pipeline check.

</details>

---

[&larr; Previous: Building APIs](11-apis.md) | [Next: SQL and MySQL Essentials &rarr;](13-sql-mysql.md)
