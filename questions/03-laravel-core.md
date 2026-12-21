# 3. Laravel Core

How a Laravel application boots and handles a request: the container, providers, facades, middleware, routing and validation. Answers target Laravel 12 and 13; "Laravel 11+" marks features that arrived with the Laravel 11 skeleton.

[Back to contents](../README.md#contents)

---

### 1. Walk through the lifecycle of an HTTP request in Laravel. `Mid`

<details>
<summary>Show answer</summary>

1. **`public/index.php`** is the entry point. It checks for maintenance mode, loads Composer's autoloader and gets the application from `bootstrap/app.php`.
2. **`bootstrap/app.php`** builds the application with `Application::configure()->withRouting()->withMiddleware()->withExceptions()->create()`.
3. `$app->handleRequest(Request::capture())` resolves the **HTTP kernel**. The kernel runs the bootstrappers: load `.env`, load config, register the exception handler, register facades, then **register** and **boot** all service providers.
4. The request passes through the **global middleware** stack (a pipeline).
5. The **router** matches a route, runs its middleware group (`web` or `api`) and any route middleware, resolves the controller from the container (injecting dependencies) and calls the action.
6. The returned value is converted to a `Response`, travels back out through the middleware (which can modify it) and is sent to the client.
7. Finally the kernel calls `terminate()`: terminable middleware and `terminating` callbacks run after the response is sent.

</details>

### 2. What is the service container and how do you bind things into it? `Mid`

<details>
<summary>Show answer</summary>

The container is Laravel's dependency injection engine. It builds objects and their dependencies. Concrete classes with resolvable constructor dependencies need **no binding at all**: Laravel uses reflection to auto-wire them. You bind when you need to map an interface to an implementation, control the lifetime or pass configuration.

```php
// AppServiceProvider::register()
$this->app->bind(PaymentGateway::class, JazzCashGateway::class);   // new instance every time

$this->app->singleton(ExchangeRates::class, fn ($app) =>
    new ExchangeRates(config('services.fx.key'))                   // one instance per app lifetime
);

$this->app->scoped(TenantContext::class);  // one per request or queued job (reset by Octane and workers)

$this->app->when(InvoicePdfExporter::class)                        // contextual binding
    ->needs(Filesystem::class)
    ->give(fn () => Storage::disk('s3'));
```

Resolve with constructor or method injection (preferred), `app(Foo::class)` or `$this->app->make(Foo::class)`.

</details>

### 3. What is the difference between `register()` and `boot()` in a service provider? `Junior`

<details>
<summary>Show answer</summary>

- **`register()`** runs first, for every provider. Only **bind things into the container** here. Other providers may not have registered yet, so do not resolve or use other services.
- **`boot()`** runs after **all** providers are registered. Here you can use any service: define gates and rate limiters, register event listeners, view composers, macros, route model bindings, `Model::preventLazyLoading()`, and so on.

In Laravel 11+ the skeleton ships with a single `AppServiceProvider`. Extra providers are listed in `bootstrap/providers.php` (`php artisan make:provider` adds them automatically). A provider that only registers bindings can implement `DeferrableProvider` and list them in `provides()`, so it loads only when one of those services is needed.

</details>

### 4. How do facades work? Are they static calls? `Mid`

<details>
<summary>Show answer</summary>

Facades look static but are not. A facade class extends `Illuminate\Support\Facades\Facade` and defines `getFacadeAccessor()`, which returns a container key. When you call `Cache::get('key')`, PHP hits `__callStatic()`, which resolves the real object from the container (and caches it) and forwards the call.

```php
class Cache extends Facade
{
    protected static function getFacadeAccessor(): string
    {
        return 'cache';
    }
}
```

Because the instance comes from the container, facades are testable: `Cache::shouldReceive('get')->andReturn(...)`, `Mail::fake()`, `Queue::fake()`.

Facades vs dependency injection: injection makes a class's dependencies explicit in its constructor, which helps when a class grows. Facades are concise and fine in controllers, routes and small classes. **Real-time facades** (`use Facades\App\Services\ExchangeRates;`) turn any class into a facade.

</details>

### 5. How is middleware configured in Laravel 11+? `Mid`

<details>
<summary>Show answer</summary>

There is no `app/Http/Kernel.php` any more. Middleware is configured in `bootstrap/app.php`:

```php
->withMiddleware(function (Middleware $middleware) {
    $middleware->append(AddSecurityHeaders::class);              // global
    $middleware->web(append: [HandleInertiaRequests::class]);    // add to the web group
    $middleware->alias(['role' => EnsureUserHasRole::class]);    // short name
    $middleware->preventRequestForgery(except: ['webhooks/*']);  // CSRF exclusions (validateCsrfTokens() in Laravel 11 and 12)
})
```

A middleware receives the request and a `$next` closure. Code before `$next($request)` runs before the controller, and code after it can modify the response. Parameters come after a colon:

```php
// Route::put('/orders/{order}', ...)->middleware('role:admin,manager');
public function handle(Request $request, Closure $next, string ...$roles): Response
{
    abort_unless($request->user()?->hasAnyRole($roles), 403);

    return $next($request);
}
```

A middleware can also define `terminate($request, $response)` to run work after the response has been sent.

</details>

### 6. What changed in the Laravel 11 application skeleton? `Mid`

<details>
<summary>Show answer</summary>

Laravel 11 introduced a much slimmer default structure:

- `bootstrap/app.php` configures **routing, middleware and exception handling**. There are no `app/Http/Kernel.php`, `app/Console/Kernel.php` or `app/Exceptions/Handler.php` files by default.
- Only **`AppServiceProvider`** ships. The Auth, Broadcast, Event and Route providers are gone, and extra providers go in `bootstrap/providers.php`.
- **Scheduled tasks** are defined in `routes/console.php` with the `Schedule` facade.
- `routes/api.php` and `routes/channels.php` are opt-in: `php artisan install:api` (which also installs Sanctum) and `php artisan install:broadcasting`.
- Fewer config files are published. Run `php artisan config:publish` for the ones you need.
- New apps default to **SQLite**, with the `database` driver for sessions, cache and queues.
- A **`/up` health-check route** is registered by default.
- Model casts can be defined in a `casts()` method instead of the `$casts` property.
- The base `Controller` is an empty abstract class. Traits like `AuthorizesRequests` are no longer included by default.

Applications upgraded from Laravel 10 can keep their old structure; adopting the new one is optional.

</details>

### 7. Explain implicit route model binding and its options. `Junior`

<details>
<summary>Show answer</summary>

When a route segment name matches a type-hinted action parameter, Laravel fetches the model automatically and returns **404** if it is not found.

```php
Route::get('/orders/{order}', [OrderController::class, 'show']);
public function show(Order $order) { /* ... */ }

// Bind by another column
Route::get('/products/{product:slug}', ...);

// Child models are scoped to the parent (custom key implies scoping)
Route::get('/stores/{store}/products/{product:slug}', ...);

// Include soft-deleted models, or customise the "not found" response
Route::get('/orders/{order}', ...)->withTrashed();
Route::get('/orders/{order}', ...)->missing(fn () => redirect()->route('orders.index'));
```

Override `getRouteKeyName()` on the model to change the default key everywhere. For custom resolution logic, use `Route::bind('order', fn (string $value) => Order::where('number', $value)->firstOrFail())` in `AppServiceProvider::boot()`. Backed enums can be bound implicitly too.

</details>

### 8. What are form requests and why use them? `Junior`

<details>
<summary>Show answer</summary>

A form request is a class that holds **authorization and validation** for one action, keeping controllers thin. Laravel runs it before the controller method is called.

```php
class StoreOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('create', Order::class);
    }

    public function rules(): array
    {
        return [
            'items' => ['required', 'array', 'min:1'],
            'items.*.sku' => ['required', 'exists:products,sku'],
            'items.*.qty' => ['required', 'integer', 'between:1,20'],
            'phone' => ['required', 'regex:/^03\d{9}$/'],
        ];
    }

    protected function prepareForValidation(): void
    {
        $this->merge(['phone' => preg_replace('/\D/', '', (string) $this->phone)]);
    }
}

public function store(StoreOrderRequest $request)
{
    $order = $this->orders->create($request->validated());
}
```

On failure, web requests are redirected back with errors and old input. Requests that expect JSON get a **422** response with an `errors` object. If `authorize()` returns false, the response is 403. Use `$request->validated()` or `$request->safe()->only([...])`, never `$request->all()`, when persisting data.

</details>

### 9. Why should `env()` only be called inside config files? `Junior`

<details>
<summary>Show answer</summary>

In production you run `php artisan config:cache`, which merges all config files into one cached PHP file. **Once the config is cached, the `.env` file is no longer loaded**, so `env('STRIPE_KEY')` called from a controller or service returns `null` (unless the variable exists in the real server environment).

The rule: read environment variables only in `config/*.php`, and use `config()` everywhere else.

```php
// config/services.php
'courier' => [
    'key' => env('COURIER_API_KEY'),
    'base_url' => env('COURIER_BASE_URL', 'https://api.example.com'),
],

// anywhere else
$key = config('services.courier.key');
```

This also gives you one place to see every setting, with defaults.

</details>

### 10. How do you customise exception reporting and rendering in Laravel 11+? `Mid`

<details>
<summary>Show answer</summary>

Use `withExceptions()` in `bootstrap/app.php`:

```php
->withExceptions(function (Exceptions $exceptions) {
    $exceptions->dontReport([InvalidCouponException::class]);

    $exceptions->report(function (PaymentFailedException $e) {
        // send to an extra channel; return false to stop default logging
    });

    $exceptions->render(function (OrderLockedException $e, Request $request) {
        if ($request->expectsJson()) {
            return response()->json(['message' => $e->getMessage()], 409);
        }
    });

    $exceptions->shouldRenderJsonWhen(
        fn (Request $request, Throwable $e) => $request->is('api/*') || $request->expectsJson()
    );
})
```

An exception class can also define its own `report()` and `render($request)` methods. Use the `report($e)` helper to log an exception without interrupting the request, and `abort(404)` / `abort_if()` for HTTP errors.

</details>

### 11. How does the task scheduler work in Laravel 11+? `Mid`

<details>
<summary>Show answer</summary>

You define tasks in code and add **one cron entry** on the server that runs `schedule:run` every minute. Laravel decides which tasks are due.

```php
// routes/console.php
use Illuminate\Support\Facades\Schedule;

Schedule::command('orders:sync-courier-status')
    ->everyFifteenMinutes()
    ->withoutOverlapping()
    ->onOneServer();

Schedule::job(new PruneAbandonedCarts)->dailyAt('03:00');
```

```cron
* * * * * cd /var/www/app && php artisan schedule:run >> /dev/null 2>&1
```

- `withoutOverlapping()` skips a run while the previous one is still going.
- `onOneServer()` makes sure only one server runs the task when several share the same cron. It requires a cache driver with atomic locks (Redis, database, Memcached or DynamoDB).
- Locally, `php artisan schedule:work` runs the scheduler in the foreground, and `schedule:list` shows upcoming runs.

</details>

### 12. When would you use a `LazyCollection` instead of a `Collection`? `Mid`

<details>
<summary>Show answer</summary>

A `Collection` holds **every item in memory**. A `LazyCollection` is backed by a generator and processes items **one at a time**, so memory stays flat for huge data sets while you keep the familiar collection methods.

```php
LazyCollection::make(function () {
    $handle = fopen(storage_path('imports/products.csv'), 'r');
    while (($row = fgetcsv($handle, escape: '')) !== false) {
        yield $row;
    }
    fclose($handle);
})
    ->skip(1)                // header
    ->chunk(500)
    ->each(fn ($rows) => Product::upsert(
        $rows->map(fn ($row) => ['sku' => $row[0], 'price' => $row[1]])->values()->all(),
        ['sku'],     // unique by
        ['price'],   // columns to update
    ));

// Eloquent: one model in memory at a time
foreach (Order::where('status', 'pending')->cursor() as $order) { /* ... */ }
```

Use a normal `Collection` for small or medium data that you need to iterate several times. Use a lazy one for imports, exports and large tables.

</details>

---

[&larr; Previous: Modern PHP](02-modern-php.md) | [Next: Eloquent ORM &rarr;](04-eloquent.md)
