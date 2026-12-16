# 6. Caching

Application cache, invalidation, stampedes and the framework's own caches.

[Back to contents](../README.md#contents)

---

### 1. How do you cache an expensive query in Laravel? `Junior`

<details>
<summary>Show answer</summary>

Use `Cache::remember()`: it returns the cached value if present, otherwise it runs the closure, stores the result for the given TTL and returns it.

```php
$categories = Cache::remember('menu:categories', now()->addHour(), function () {
    return Category::withCount('products')->orderBy('position')->get();
});

Cache::rememberForever('settings:shipping', fn () => ShippingSetting::all());
Cache::forget('menu:categories');

// Pick a store explicitly
Cache::store('redis')->put('fx:usd_pkr', $rate, 600);
```

Drivers include `database` (the Laravel 11 default), `file`, `redis`, `memcached`, `dynamodb` and `array` (per-request, for tests). Use Redis or Memcached in production for speed, atomic locks and tags.

</details>

### 2. What cache invalidation strategies do you know? `Mid`

<details>
<summary>Show answer</summary>

- **TTL only:** accept slightly stale data for a fixed time. Simplest; fine for menus, reports and exchange rates.
- **Explicit invalidation on write:** forget or refresh keys when the data changes, for example in an observer or after a service method saves.
- **Versioned keys:** include a version or `updated_at` in the key (`"product:{$id}:{$product->updated_at->timestamp}"`). Changing data creates a new key and old ones expire naturally.
- **Tags** group related keys so you can flush them together. They are not supported by the `file`, `database` and `dynamodb` drivers, so use Redis or Memcached:

```php
Cache::tags(['products', "store:{$storeId}"])->remember("products:featured:{$storeId}", 3600, fn () => ...);

Cache::tags("store:{$storeId}")->flush();
```

Whatever you choose, build keys consistently (include the tenant, locale and currency when the value depends on them) and never cache user-specific data under a shared key.

</details>

### 3. What is a cache stampede and how do you prevent it? `Senior`

<details>
<summary>Show answer</summary>

When a popular key expires, many requests miss the cache **at the same moment** and all run the expensive query, which can overload the database.

Mitigations:

- **Atomic locks**, so only one process rebuilds the value:

```php
$value = Cache::get('report:daily');

if ($value === null) {
    $value = Cache::lock('report:daily:lock', 10)->block(5, function () {
        return Cache::remember('report:daily', 3600, fn () => Report::buildDaily());
    });
}
```

- **Stale-while-revalidate** with `Cache::flexible()` (available in newer Laravel releases): serve the stale value while a refresh runs in the background after the response.

```php
Cache::flexible('report:daily', [300, 3600], fn () => Report::buildDaily());
// fresh for 5 minutes, then served stale (and refreshed) until 60 minutes
```

- **Jittered TTLs**, so keys created together do not all expire together.
- **Pre-warming** heavy keys from a scheduled job instead of on user requests.

</details>

### 4. What is the difference between the application cache and `config:cache`, `route:cache`, `view:cache` and `event:cache`? `Mid`

<details>
<summary>Show answer</summary>

They are unrelated mechanisms:

- The **application cache** (`Cache::`) stores your data in Redis, the database and so on at runtime.
- The **framework caches** are optimized PHP files written to `bootstrap/cache` (views go to `storage/framework/views`) during deployment:
  - `config:cache` merges all config files into one. After this, `.env` is not read.
  - `route:cache` serializes the route table so routes are not registered on every request.
  - `view:cache` precompiles all Blade templates.
  - `event:cache` stores the discovered event-to-listener map.

`php artisan optimize` runs these in one step, and `optimize:clear` removes them. Run them on every deploy, **after** the new code and `.env` are in place. Run `cache:clear` only when you really mean to empty the application cache.

</details>

### 5. How can HTTP caching complement application caching? `Senior`

<details>
<summary>Show answer</summary>

Application caching saves work on the server; HTTP caching can avoid the request reaching PHP at all, or avoid re-sending the body.

- **`Cache-Control`** headers let browsers and CDNs store responses. Laravel ships a `cache.headers` middleware alias:

```php
Route::get('/api/products/{product}', ShowProduct::class)
    ->middleware('cache.headers:public;max_age=300;etag');
```

- **ETags** with conditional requests: if the client sends `If-None-Match` with the current ETag, the server answers `304 Not Modified` with no body.
- **CDN caching** (Cloudflare, CloudFront) for public pages and assets. Never cache responses that depend on cookies or sessions as `public`.
- Static assets built by Vite get hashed file names, so they can be cached for a year with `immutable`.

</details>

### 6. What should you avoid caching, and what are common caching mistakes? `Mid`

<details>
<summary>Show answer</summary>

- **Caching Eloquent models with loaded relations** for a long time: they are large to serialize and go stale. Cache plain arrays or IDs, or the computed result.
- **User- or tenant-specific data under a global key**, which leaks data between users.
- **Caching before measuring:** cache the slow thing, not everything. A cache hides N+1 problems instead of fixing them.
- **No invalidation plan:** decide when each key changes before adding it.
- **Treating the cache as storage:** it can be evicted or flushed at any time, so the source of truth must be the database.
- **Sharing one Redis database for cache and queues/sessions:** a `cache:clear` (`FLUSHDB`) can wipe queued jobs and log everyone out. Use separate Redis databases or connections.
- **Forgetting serialization limits:** closures and resources cannot be cached.

</details>

---

[&larr; Previous: Queues and Jobs](05-queues-jobs.md) | [Next: Events and Listeners &rarr;](07-events-listeners.md)
