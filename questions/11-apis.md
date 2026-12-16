# 11. Building APIs

Resources, Sanctum, versioning, errors, pagination, idempotency and calling other APIs.

[Back to contents](../README.md#contents)

---

### 1. What are API resources and why use them? `Junior`

<details>
<summary>Show answer</summary>

API resources are a **transformation layer** between your models and the JSON you return. They keep the response shape stable even when the database changes, and stop you from leaking columns by accident.

```php
class OrderResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'number' => $this->number,
            'status' => $this->status->value,
            'total' => $this->total,                                    // minor units
            'customer' => new CustomerResource($this->whenLoaded('customer')),
            'items_count' => $this->whenCounted('items'),
            'internal_notes' => $this->when($request->user()?->isStaff(), $this->internal_notes),
            'created_at' => $this->created_at->toIso8601String(),
        ];
    }
}

return new OrderResource($order->load('customer'));
return OrderResource::collection(Order::with('customer')->paginate());
```

`whenLoaded()` includes a relation only if it was eager loaded, which avoids hidden N+1 queries. Responses are wrapped in a `data` key by default (`JsonResource::withoutWrapping()` turns that off), and paginated collections add `links` and `meta` automatically.

</details>

### 2. How does Sanctum authenticate SPAs and mobile apps? `Mid`

<details>
<summary>Show answer</summary>

Sanctum supports two modes:

**1. SPA authentication (cookies).** For a first-party front end on the same top-level domain. The SPA calls `GET /sanctum/csrf-cookie`, then logs in through a normal login route. After that, requests are authenticated by the **session cookie** with CSRF protection, and no token is stored in JavaScript. In Laravel 11+, enable it with `$middleware->statefulApi()` and list the front-end domains in `SANCTUM_STATEFUL_DOMAINS`.

**2. API tokens.** For mobile apps, CLIs and server-to-server calls:

```php
// After verifying credentials
$token = $user->createToken('android-app', ['orders:read', 'orders:create'])->plainTextToken;

// Client sends: Authorization: Bearer <token>
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/orders', [OrderController::class, 'index']);
});

$request->user()->tokenCan('orders:create');   // check an ability
$request->user()->currentAccessToken()->delete(); // logout this device
```

Tokens are stored **hashed** in `personal_access_tokens` and can expire (`sanctum.expiration`). `php artisan install:api` installs Sanctum and creates `routes/api.php`.

</details>

### 3. Sanctum or Passport: which should you choose? `Mid`

<details>
<summary>Show answer</summary>

- **Sanctum** is lightweight: cookie authentication for your own SPA, plus simple personal access tokens with abilities. It covers most apps where **you own the clients** (web front end, mobile app, internal services).
- **Passport** is a full **OAuth2 server** (authorization code with PKCE, client credentials, refresh tokens, and so on). Choose it when **third-party applications** need to access your users' data with consent ("Sign in with YourApp" or a public developer platform), or when a client requires OAuth2.

If you are not sure, start with Sanctum. Passport brings more moving parts (clients, keys, grants) that are only worth it when you need OAuth2 flows.

</details>

### 4. How do you version an API? `Mid`

<details>
<summary>Show answer</summary>

Common strategies:

- **URI versioning:** `/api/v1/orders`, `/api/v2/orders`. Explicit, easy to route, cache and debug. The most common choice.
- **Header versioning:** `Accept: application/vnd.example.v2+json` or a custom header. Clean URLs, but harder to test in a browser and to cache.

```php
// routes/api.php
Route::prefix('v1')->name('v1.')->group(base_path('routes/api_v1.php'));
Route::prefix('v2')->name('v2.')->group(base_path('routes/api_v2.php'));
```

Practical rules: keep versions for **breaking** changes only (adding fields is not breaking), version the **resources** and request validation rather than copying all business logic, give clients a deprecation window (a `Sunset` header and changelog), and monitor traffic on the old version before removing it.

</details>

### 5. Which HTTP status codes should an API return, and how do you keep error responses consistent? `Junior`

<details>
<summary>Show answer</summary>

| Code | Use |
| --- | --- |
| 200 OK | Successful read or update with a body |
| 201 Created | Resource created (optionally with a `Location` header) |
| 204 No Content | Success without a body (for example `DELETE`) |
| 401 Unauthorized | Not authenticated |
| 403 Forbidden | Authenticated but not allowed |
| 404 Not Found | Resource does not exist (or must not be revealed) |
| 409 Conflict | State conflict (order already shipped, duplicate) |
| 422 Unprocessable Content | Validation failed |
| 429 Too Many Requests | Rate limited |
| 500 / 503 | Server error / maintenance or dependency down |

Laravel's validation errors already have a consistent shape:

```json
{ "message": "The phone field is required.", "errors": { "phone": ["The phone field is required."] } }
```

Keep everything else in the same style: in Laravel 11+, use `$exceptions->shouldRenderJsonWhen()` so API routes always get JSON, and `$exceptions->render()` to map domain exceptions to clear messages and codes. Never return stack traces to clients.

</details>

### 6. How do you paginate API responses? `Junior`

<details>
<summary>Show answer</summary>

Pass a paginator to a resource collection and Laravel adds `links` and `meta`:

```php
public function index(Request $request)
{
    $orders = $request->user()->orders()
        ->with('items')
        ->latest('id')
        ->paginate($request->integer('per_page', 20));

    return OrderResource::collection($orders);
}
```

```json
{
  "data": [{ "id": 42, "number": "ORD-000042" }],
  "links": { "first": "...?page=1", "last": "...?page=8", "prev": null, "next": "...?page=2" },
  "meta": { "current_page": 1, "per_page": 20, "total": 156, "last_page": 8 }
}
```

Cap `per_page` (for example with `min(..., 100)`) so clients cannot request a million rows. For mobile feeds and large tables, use `cursorPaginate()`, which returns `next_cursor` and `prev_cursor` instead of page numbers and stays fast at any depth.

</details>

### 7. How do you make a "create order" or "charge payment" endpoint safe to retry? `Senior`

<details>
<summary>Show answer</summary>

Mobile networks drop responses, and clients retry. Without protection, a retried `POST` creates a **second order or charge**. Use an **idempotency key**:

1. The client generates a unique key per logical operation and sends it in an `Idempotency-Key` header.
2. The server takes a lock on that key, so concurrent duplicates wait or fail fast.
3. If the key was already processed, return the **stored response** instead of running the action again.
4. Otherwise, process the request, store the response with the key (for example for 24 hours) and return it.

```php
public function store(StoreOrderRequest $request)
{
    $idempotencyKey = $request->header('Idempotency-Key');
    abort_if(blank($idempotencyKey) || strlen($idempotencyKey) > 100, 400, 'A valid Idempotency-Key header is required.');

    $key = 'idem:' . $request->user()->id . ':' . $idempotencyKey;

    return Cache::lock($key . ':lock', 10)->block(5, function () use ($key, $request) {
        if ($cached = Cache::get($key)) {
            return response()->json($cached['body'], $cached['status']);
        }

        $order = $this->placeOrder->handle($request->validated());
        $response = (new OrderResource($order))->response()->setStatusCode(201);

        Cache::put($key, ['body' => $response->getData(true), 'status' => 201], now()->addDay());

        return $response;
    });
}
```

Back it up with database constraints (a unique `client_reference` column), and pass the key through to payment gateways that support idempotency themselves.

</details>

### 8. How do you call third-party APIs robustly from Laravel? `Mid`

<details>
<summary>Show answer</summary>

Use the HTTP client (a wrapper around Guzzle) with **timeouts, retries and explicit error handling**, and keep the configuration in one place:

```php
// AppServiceProvider::boot()
Http::macro('courier', fn () => Http::baseUrl(config('services.courier.url'))
    ->withToken(config('services.courier.key'))
    ->acceptJson()
    ->connectTimeout(3)
    ->timeout(10)
    ->retry(3, 200, fn (Throwable $e) => $e instanceof ConnectionException)
);

// Usage
$response = Http::courier()->post('/shipments', $payload)->throw();
$tracking = $response->json('tracking_number');
```

- **Always set timeouts.** Without them, a slow provider ties up your PHP workers.
- **Retry only safe failures** (connection errors, 503s) and non-duplicating requests, or use the provider's idempotency keys.
- Call slow or unreliable APIs **from queued jobs**, not in the user's request.
- Wrap each provider in a small client class (`CourierClient`) so the rest of the app does not depend on raw HTTP details, and fake it in tests with `Http::fake()` and `Http::preventStrayRequests()`.
- Log failures with context, and consider a circuit breaker (`ThrottlesExceptions` on jobs) for providers that go down often.

</details>

---

[&larr; Previous: Performance](10-performance.md) | [Next: Architecture and Lead-Level &rarr;](12-architecture-lead.md)
