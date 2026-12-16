# 5. Queues and Jobs

Moving slow work out of the request, retries, idempotency and running workers in production.

[Back to contents](../README.md#contents)

---

### 1. Why use queues, and what happens when you dispatch a job? `Junior`

<details>
<summary>Show answer</summary>

Queues move slow or unreliable work (emails, PDFs, courier API calls, image processing, webhooks) **out of the HTTP request**, so responses stay fast and failures can be retried.

```php
class SendOrderConfirmation implements ShouldQueue
{
    use Queueable;

    public function __construct(public Order $order) {}

    public function handle(SmsGateway $sms): void
    {
        $sms->send($this->order->phone, "Order {$this->order->number} confirmed.");
    }
}

SendOrderConfirmation::dispatch($order);
SendOrderConfirmation::dispatch($order)->onQueue('sms')->delay(now()->addMinutes(5));
```

On dispatch, the job is **serialized** and pushed to a queue backend (database, Redis, Amazon SQS, Beanstalkd). A worker process (`php artisan queue:work`) pops it, unserializes it, resolves `handle()` dependencies from the container and runs it. With the `sync` driver the job runs immediately in the same process, which is useful in tests and local development.

</details>

### 2. How do retries, backoff and failed jobs work? `Mid`

<details>
<summary>Show answer</summary>

```php
class SyncCourierStatus implements ShouldQueue
{
    use Queueable;

    public int $tries = 5;                 // attempts before the job is marked failed
    public int $maxExceptions = 3;         // fail early after 3 unhandled exceptions
    public int $timeout = 60;              // seconds before the worker kills the job

    public function backoff(): array
    {
        return [10, 60, 300];              // wait between attempts (last value repeats)
    }

    public function handle(CourierClient $client): void { /* ... */ }

    public function failed(?Throwable $e): void
    {
        // notify the team, mark the shipment for manual follow-up
    }
}
```

- `retryUntil()` sets a deadline instead of an attempt count.
- `$this->release(30)` puts the job back on the queue on purpose; `$this->fail($e)` fails it immediately.
- Failed jobs are stored in the `failed_jobs` table. Inspect them with `queue:failed`, retry with `queue:retry {id|all}`, and clean up with `queue:prune-failed`.
- The worker's `--timeout` must be shorter than the connection's `retry_after`, otherwise a slow job can be picked up twice.

</details>

### 3. How do you make jobs safe to run more than once? `Senior`

<details>
<summary>Show answer</summary>

Queues guarantee **at-least-once** delivery: a job can run twice after a timeout, a worker crash or a manual retry. Design jobs to be **idempotent**:

- Check state before acting: `if ($order->sms_sent_at) return;`, then set the flag in the same transaction as the work.
- Use natural unique keys with `upsert` or unique indexes instead of blind inserts.
- Pass idempotency keys to payment and courier APIs that support them.

Laravel also helps prevent duplicates:

```php
class RebuildProductFeed implements ShouldQueue, ShouldBeUnique
{
    use Queueable;

    public int $uniqueFor = 3600;           // lock expires after an hour

    public function __construct(public int $storeId) {}

    public function uniqueId(): string
    {
        return (string) $this->storeId;      // one pending job per store
    }
}

// Job middleware: never run two at the same time for the same key
public function middleware(): array
{
    return [(new WithoutOverlapping($this->order->id))->releaseAfter(30)];
}
```

`ShouldBeUniqueUntilProcessing` releases the lock as soon as processing starts. Unique jobs need a cache driver that supports atomic locks.

</details>

### 4. Why might a job fail because the model "does not exist yet", and how do you fix it? `Senior`

<details>
<summary>Show answer</summary>

If you dispatch a job **inside a database transaction**, a fast worker can pick it up **before the transaction commits**. It then cannot see the new row (or sees old data), and you get `ModelNotFoundException` or wrong results.

```php
DB::transaction(function () use ($data) {
    $order = Order::create($data);
    SendOrderConfirmation::dispatch($order)->afterCommit();   // waits for COMMIT
});
```

Options:

- `->afterCommit()` per dispatch, or the `ShouldQueueAfterCommit` interface on the job.
- Set `'after_commit' => true` on the queue connection in `config/queue.php` to make it the default.
- For queued listeners, implement `ShouldQueueAfterCommit`. For observers and synchronous listeners, implement `ShouldHandleEventsAfterCommit`.

If the transaction rolls back, jobs marked "after commit" are discarded, which is exactly what you want.

</details>

### 5. What are job chains and batches? `Mid`

<details>
<summary>Show answer</summary>

**Chains** run jobs **in sequence**. If one fails, the rest are not run.

```php
Bus::chain([
    new GenerateInvoicePdf($order),
    new UploadInvoiceToS3($order),
    new EmailInvoice($order),
])->catch(fn (Throwable $e) => report($e))->dispatch();
```

**Batches** run many jobs **in parallel** and track overall progress. They need the `job_batches` table (`php artisan make:queue-batches-table`) and the `Batchable` trait on each job.

```php
$batch = Bus::batch(
    $products->map(fn ($p) => new PushProductToShopify($p))
)
    ->then(fn (Batch $batch) => Notification::send($admin, new SyncFinished))
    ->catch(fn (Batch $batch, Throwable $e) => report($e))
    ->allowFailures()
    ->name('Shopify sync')
    ->dispatch();

Bus::findBatch($batch->id)->progress(); // percentage
```

Inside a batched job, check `if ($this->batch()?->cancelled()) return;` so cancelling the batch stops remaining work.

</details>

### 6. How are Eloquent models serialized into queued jobs? `Mid`

<details>
<summary>Show answer</summary>

Laravel's queueable traits (via `SerializesModels`) store only the model's **class and primary key** (plus loaded relationship names), not the whole object. When the job runs, the model is **re-fetched fresh** from the database.

Consequences:

- The job sees the **current** data, not the data at dispatch time. If you need a snapshot (such as the price when ordered), pass plain values.
- If the model was deleted in the meantime, the job fails with `ModelNotFoundException`. Set `public $deleteWhenMissingModels = true;` to discard such jobs silently.
- Relationships loaded at dispatch time are re-loaded when the job runs, which can be expensive. Call `withoutRelations()` on the model before passing it in, or use the `#[WithoutRelations]` attribute on the property.
- Never put closures, open file handles, PDO connections or huge arrays into a job's properties.

</details>

### 7. How do you run queue workers reliably in production? `Senior`

<details>
<summary>Show answer</summary>

- Run `php artisan queue:work` under a **process manager** such as Supervisor or systemd, so workers restart if they crash. Run several processes per busy queue.
- `queue:work` is a long-running process that keeps the booted app in memory; `queue:listen` reboots for every job (slow, mainly for local development).
- **Restart workers on every deploy** with `php artisan queue:restart`, otherwise they keep running the old code.
- Guard against memory leaks: `--max-jobs=1000`, `--max-time=3600` and `--memory=256`. The process manager starts a fresh worker when one exits.
- Prioritise queues: `--queue=payments,default,emails` processes `payments` first.
- Set `--timeout` below `retry_after` and keep `--tries` sensible.
- For Redis queues, **Laravel Horizon** gives you a dashboard, metrics, auto-balancing of worker processes and configuration in code.

```ini
[program:app-worker]
command=php /var/www/app/artisan queue:work redis --queue=high,default --sleep=3 --tries=3 --max-time=3600
numprocs=4
process_name=%(program_name)s_%(process_num)02d
autostart=true
autorestart=true
stopwaitsecs=3600
user=www-data
```

</details>

### 8. How do you rate limit jobs that call a third-party API? `Senior`

<details>
<summary>Show answer</summary>

Use **job middleware**:

```php
// AppServiceProvider::boot()
RateLimiter::for('courier-api', fn (object $job) => Limit::perMinute(60));

// In the job
public function middleware(): array
{
    return [
        new RateLimited('courier-api'),                      // release the job when over the limit
        (new ThrottlesExceptions(5, 5 * 60))->backoff(1),    // back off after repeated exceptions
    ];
}

public function retryUntil(): DateTime
{
    return now()->addHours(2);   // rate-limited releases count as attempts, so use a deadline
}
```

- `RateLimited` releases the job back onto the queue when the limit is reached (with Redis there is an optimized `RateLimitedWithRedis`).
- `ThrottlesExceptions` acts like a circuit breaker: after N exceptions it stops hammering a failing API for a while.
- Because every release uses an attempt, combine these with `retryUntil()` instead of a small `$tries`.
- You can also route all API jobs to a dedicated queue with a fixed number of workers, which caps concurrency.

</details>

---

[&larr; Previous: Eloquent ORM](04-eloquent.md) | [Next: Caching &rarr;](06-caching.md)
