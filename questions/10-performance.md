# 10. Performance

Finding bottlenecks, production optimizations, efficient Eloquent, Octane and big exports.

[Back to contents](../README.md#contents)

---

### 1. A page is slow. How do you find out why? `Mid`

<details>
<summary>Show answer</summary>

Measure before changing anything:

1. **Count and time the queries.** Laravel Debugbar or Telescope locally; Laravel Pulse or an APM tool in production. Look for N+1 patterns, slow queries and queries that return far more rows than displayed.
2. **Log slow database work** from code:

```php
// AppServiceProvider::boot()
DB::whenQueryingForLongerThan(500, function (Connection $connection, QueryExecuted $event) {
    Log::warning('Slow database time for request', ['url' => request()->fullUrl()]);
});
```

3. **Check the database** with `EXPLAIN` on the slow queries and MySQL's slow query log.
4. **Look outside the database:** external HTTP calls made during the request, heavy work that should be queued, large view rendering, missing caches.
5. **Profile PHP** if needed, with a profiler such as Xdebug's profiler or a commercial APM.

Fix the biggest measured cost first, then measure again.

</details>

### 2. What should you do to optimize a Laravel app for production? `Junior`

<details>
<summary>Show answer</summary>

```bash
composer install --no-dev --optimize-autoloader
php artisan optimize        # config, events, routes and views caches
php artisan queue:restart
```

- **OPcache** enabled with enough memory. With `opcache.validate_timestamps=0`, reload PHP-FPM on every deploy.
- A **current PHP version**: each 8.x release brings performance improvements.
- **Redis** for cache, sessions and queues instead of the file driver on busy apps.
- Slow work (emails, PDFs, API calls) moved to **queues**.
- `APP_DEBUG=false`, and log level `warning` or higher, so you are not writing debug logs on every request.
- Assets built with **Vite** (`npm run build`), served compressed with long cache headers or from a CDN.
- Database **indexes** on columns used in `WHERE`, `JOIN` and `ORDER BY`.

</details>

### 3. How do you make Eloquent code faster and lighter? `Mid`

<details>
<summary>Show answer</summary>

```php
// Select only the columns you need
Order::select(['id', 'number', 'total', 'status'])->latest()->paginate(50);

// Count in SQL, not in PHP
$user->orders()->count();       // SELECT COUNT(*)
$user->orders->count();         // loads every order first

// Existence checks
Order::where('phone', $phone)->exists();

// Aggregates without loading relations
Customer::withCount('orders')->withSum('orders', 'total')->get();

// One UPDATE instead of a loop of saves
Order::whereIn('id', $ids)->update(['status' => OrderStatus::Shipped]);

// Plain rows for reports
Order::query()->where('created_at', '>=', $from)->toBase()->get();
```

Also: eager load relationships (and only the ones you use), add indexes for your filters and sorts, process big sets with `chunkById()` or `lazyById()`, and avoid calling queries inside Blade loops.

</details>

### 4. What is Laravel Octane and what are its pitfalls? `Senior`

<details>
<summary>Show answer</summary>

Octane serves the app with a long-running application server (**FrankenPHP**, **RoadRunner** or **Swoole**). The framework boots **once per worker** and then handles many requests from memory, which removes bootstrap cost and can raise throughput considerably.

Because the app stays in memory between requests, you must avoid leaking state:

- **Singletons that capture request-specific data** (the request, the authenticated user, config values) in their constructor keep the **first** request's values. Resolve the request at call time, inject a closure, or use `scoped()` bindings, which are reset per request.
- **Static properties and arrays that grow** (in-memory caches, collected logs) leak memory across requests.
- Code that assumes a fresh process per request, such as global variables or `register_shutdown_function` cleanup, behaves differently.

Use `--max-requests` so workers recycle periodically, run your test suite under Octane, and watch memory usage over time.

</details>

### 5. How would you export a million rows to CSV without running out of memory or time? `Senior`

<details>
<summary>Show answer</summary>

Do not build it inside a normal web request. **Queue** it, **stream** the rows and **write as you go**:

```php
class ExportOrders implements ShouldQueue
{
    use Queueable;

    public int $timeout = 1200;

    public function __construct(public User $user, public array $filters) {}

    public function handle(): void
    {
        $path = 'exports/orders-' . now()->format('Ymd-His') . '.csv';
        $stream = fopen('php://temp', 'w+');
        fputcsv($stream, ['Number', 'Date', 'City', 'Total'], escape: '');

        Order::query()
            ->filter($this->filters)              // your own local scope
            ->select(['id', 'number', 'created_at', 'city', 'total'])
            ->toBase()
            ->lazyById(2000)
            ->each(fn ($o) => fputcsv($stream, [
                $o->number, $o->created_at, $o->city, number_format($o->total / 100, 2, '.', ''),
            ], escape: ''));

        rewind($stream);
        Storage::disk('s3')->writeStream($path, $stream);
        fclose($stream);

        $this->user->notify(new ExportReady(Storage::disk('s3')->temporaryUrl($path, now()->addDay())));
    }
}
```

Key points: chunked or lazy reads by ID, an explicit `escape` argument for the CSV functions (relying on the default is deprecated in PHP 8.4), plain rows instead of models, select only the needed columns, write to a stream instead of building a giant string or array, then notify the user with a temporary link. For smaller exports, `response()->streamDownload()` can stream directly to the browser.

</details>

### 6. Why do deep `OFFSET` pages and `COUNT(*)` get slow on big tables, and what can you do? `Senior`

<details>
<summary>Show answer</summary>

`LIMIT 50 OFFSET 500000` makes the database **read and throw away 500,000 rows** before returning 50, so it gets slower the deeper you go. `paginate()` also runs a `COUNT(*)` on every page, which scans an index or the whole table in InnoDB.

Options:

- **Keyset (cursor) pagination:** `WHERE id < ? ORDER BY id DESC LIMIT 50`. Laravel's `cursorPaginate()` does this. Constant speed, but no page numbers.
- `simplePaginate()` skips the count when you only need next and previous links.
- **Cache or approximate counts** ("10,000+ results") instead of exact totals on every request.
- Make sure the `ORDER BY` column (plus filters) is **indexed**, otherwise every page sorts the full set.
- For admin search across huge tables, use a search engine (Meilisearch, Typesense, OpenSearch) through Laravel Scout.

</details>

### 7. What are OPcache, preloading and JIT? Do they help Laravel? `Senior`

<details>
<summary>Show answer</summary>

- **OPcache** stores compiled PHP bytecode in shared memory, so files are not parsed and compiled on every request. It is essential for any PHP app in production and gives a large win.
- **Preloading** (`opcache.preload`, PHP 7.4+) loads selected files into memory when PHP-FPM starts, so their classes are always available. The gains for Laravel are usually modest, and you must restart PHP-FPM to pick up changes.
- **JIT** (PHP 8.0+) compiles hot bytecode to machine code. It helps **CPU-bound** work (maths, image processing, long loops). Typical Laravel requests are I/O-bound (database, cache, network), so JIT gives little benefit there.

Priorities for a typical app: OPcache tuned properly, then queries and indexes, then caching and queues, and possibly Octane. JIT and preloading come last.

</details>

---

[&larr; Previous: Security](09-security.md) | [Next: Building APIs &rarr;](11-apis.md)
