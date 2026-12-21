# 9. Security

CSRF, XSS, SQL injection, mass assignment, authorization, rate limiting and safe defaults in production.

[Back to contents](../README.md#contents)

---

### 1. How does Laravel protect against CSRF? `Junior`

<details>
<summary>Show answer</summary>

Cross-site request forgery tricks a logged-in user's browser into sending a state-changing request to your site. Laravel's CSRF middleware (part of the `web` group) rejects `POST`, `PUT`, `PATCH` and `DELETE` requests whose token does not match the one stored in the user's session, with a **419** response.

Laravel 13 renamed the middleware to `PreventRequestForgery` and checks the request's origin first. Modern browsers send a `Sec-Fetch-Site` header that page scripts cannot change. When it says `same-origin`, the request passes without a token. In every other case (another site, a subdomain, or an old browser that does not send the header) Laravel falls back to the token check, so keep `@csrf` in your forms.

```blade
<form method="POST" action="{{ route('orders.cancel', $order) }}">
    @csrf
    @method('PATCH')
    <button type="submit">Cancel order</button>
</form>
```

- For JavaScript requests, send the token in an `X-CSRF-TOKEN` header (from a `<meta name="csrf-token">` tag), or rely on the `XSRF-TOKEN` cookie that Axios sends back automatically as `X-XSRF-TOKEN`.
- Session cookies default to `SameSite=Lax`, which adds another layer of protection.
- Exclude third-party webhooks in `bootstrap/app.php` with `$middleware->preventRequestForgery(except: ['webhooks/*'])` in Laravel 13, or `$middleware->validateCsrfTokens(except: ['webhooks/*'])` in Laravel 11 and 12 (deprecated in 13, but still working). Verify their signatures instead.
- Laravel 13 can also rely on the origin alone: `$middleware->preventRequestForgery(originOnly: true)`. There is no token fallback then, and a refused request gets a **403** instead of a 419. Add `allowSameSite: true` to accept requests from your own subdomains.
- Stateless token-authenticated API routes do not use CSRF tokens. Sanctum's cookie-based SPA authentication does.

</details>

### 2. How does Blade prevent XSS, and where can XSS still happen? `Junior`

<details>
<summary>Show answer</summary>

`{{ $value }}` passes output through `htmlspecialchars()` (via the `e()` helper), so `<script>` becomes harmless text. `{!! $value !!}` prints **raw** HTML and must only be used with trusted or sanitized content.

XSS can still happen when:

- You use `{!! !!}` with user input. Sanitize rich text with an HTML sanitizer library before storing or printing it.
- You put user data into **JavaScript**. Use `@json($data)` or `{{ Js::from($data) }}` rather than echoing inside a `<script>` block by hand.
- You print user-supplied **URLs**: `href="{{ $url }}"` is escaped but can still be `javascript:alert(1)`. Validate the scheme (`url` validation rule, allow only `http`/`https`).
- You set `innerHTML` in front-end code with API data.

A Content-Security-Policy header is a strong second line of defence.

</details>

### 3. Is Eloquent safe from SQL injection? Where can injection still happen? `Mid`

<details>
<summary>Show answer</summary>

The query builder and Eloquent use **PDO prepared statements with bound parameters**, so values passed to `where()`, `create()`, `update()` and similar methods cannot change the SQL.

Injection is still possible when you build SQL strings yourself:

```php
// Vulnerable
Order::whereRaw("phone = '{$request->phone}'")->get();
DB::select("SELECT * FROM orders WHERE city = '$city'");

// Safe: bindings
Order::whereRaw('phone = ?', [$request->phone])->get();
DB::select('SELECT * FROM orders WHERE city = ?', [$city]);
```

**Column and table names cannot be bound.** Never pass user input directly to `orderBy()`, `select()`, `groupBy()` or column arguments. Whitelist instead:

```php
$sort = in_array($request->sort, ['created_at', 'total', 'number'], true) ? $request->sort : 'created_at';
$direction = $request->direction === 'asc' ? 'asc' : 'desc';

Order::orderBy($sort, $direction)->paginate();
```

</details>

### 4. What is mass assignment and how do you guard against it? `Junior`

<details>
<summary>Show answer</summary>

Mass assignment means filling many attributes from an array, as in `User::create($request->all())`. If the request contains `is_admin=1` or `balance=99999`, those fields get written too.

Defences:

- Declare `$fillable` (an allow-list) on models, or a careful `$guarded`. Avoid `$guarded = []` unless you never pass raw input.
- **Persist only validated data:** `$request->validated()` or `$request->safe()->only([...])`. This matters more than `$fillable`.
- Set privileged fields explicitly in trusted code: `$user->forceFill(['is_admin' => true])->save()`.
- Turn on `Model::preventSilentlyDiscardingAttributes()` in development so non-fillable keys throw instead of being dropped silently, which surfaces mistakes.

```php
class Order extends Model
{
    protected $fillable = ['customer_id', 'shipping_address', 'payment_method', 'notes'];
    // status, total and discount are set by services, never from input
}
```

</details>

### 5. Gates vs policies: how does authorization work in Laravel? `Mid`

<details>
<summary>Show answer</summary>

- A **gate** is a closure for an ability that is not tied to a model, such as "view the sales dashboard".
- A **policy** is a class grouping the abilities for one model (`view`, `update`, `delete` on `Order`). Policies in `app/Policies` named `{Model}Policy` are discovered automatically.

```php
// AppServiceProvider::boot()
Gate::define('view-reports', fn (User $user) => $user->hasRole('manager'));
Gate::before(fn (User $user) => $user->is_super_admin ? true : null);

class OrderPolicy
{
    public function update(User $user, Order $order): bool
    {
        return $user->id === $order->user_id && $order->status === OrderStatus::Pending;
    }
}
```

Checking abilities:

```php
Gate::authorize('update', $order);                       // throws 403 on failure
$request->user()->can('update', $order);                 // bool
Route::put('/orders/{order}', ...)->can('update', 'order');
// Blade: @can('update', $order) ... @endcan
```

In Laravel 11+ the base controller no longer includes the `AuthorizesRequests` trait, so `$this->authorize()` only works if you add it. `Gate::authorize()` works everywhere. Return `Response::denyAsNotFound()` from a policy when you don't want to reveal that a resource exists.

</details>

### 6. How do you rate limit routes in Laravel? `Mid`

<details>
<summary>Show answer</summary>

Define named limiters, usually in `AppServiceProvider::boot()`, and attach them with the `throttle` middleware:

```php
RateLimiter::for('login', function (Request $request) {
    return Limit::perMinute(5)->by(Str::lower($request->input('email')) . '|' . $request->ip());
});

RateLimiter::for('api', function (Request $request) {
    return $request->user()?->is_partner
        ? Limit::perMinute(600)->by($request->user()->id)
        : Limit::perMinute(60)->by($request->user()?->id ?: $request->ip());
});

Route::post('/login', LoginController::class)->middleware('throttle:login');
Route::post('/otp/send', SendOtp::class)->middleware('throttle:3,10'); // 3 per 10 minutes
```

Over the limit, Laravel returns **429 Too Many Requests** with a `Retry-After` header. Limits can be per second (`Limit::perSecond`), per minute, hour or day, and you can return several limits at once. For custom logic (for example OTP resends), use `RateLimiter::attempt()` or `tooManyAttempts()`/`hit()` directly. Rate limiting needs a shared cache store (such as Redis) when you run several servers.

</details>

### 7. What is the difference between hashing and encryption, and how does Laravel handle passwords? `Junior`

<details>
<summary>Show answer</summary>

- **Hashing** is one-way. You can only check whether an input matches. Use it for **passwords**.
- **Encryption** is reversible with a key. Use it for data you must read back, such as API tokens of third-party services or CNIC numbers.

```php
$user->password = Hash::make($plain);        // bcrypt by default, argon2id available
Hash::check($plain, $user->password);        // verify
Hash::needsRehash($user->password);          // after raising cost or changing algorithm

// Or let the model do it
protected function casts(): array
{
    return ['password' => 'hashed', 'courier_api_key' => 'encrypted'];
}

$token = Crypt::encryptString($secret);       // AES-256 with APP_KEY
$secret = Crypt::decryptString($token);
```

Encryption depends on `APP_KEY`. Changing the key makes existing encrypted values and sessions unreadable. Laravel 11+ supports graceful rotation by moving old keys to `APP_PREVIOUS_KEYS`.

</details>

### 8. How do you handle file uploads securely? `Mid`

<details>
<summary>Show answer</summary>

```php
$request->validate([
    'receipt' => ['required', 'file', 'mimes:jpg,png,pdf', 'max:4096'], // KB
]);

$path = $request->file('receipt')->store('receipts', 'local');      // non-public disk, random file name
```

- Validate type and size on the server. `mimes` checks the type detected from the file **contents**; add `extensions:jpg,png,pdf` to also check the user-supplied extension.
- Let Laravel generate the file name (`store()` uses a random hash). Never build paths from `getClientOriginalName()`.
- Store private documents on a **non-public disk** (or private S3) and serve them through a controller that checks authorization, or with short-lived signed URLs (`Storage::temporaryUrl()` on S3).
- Never let uploads land in a directory where the web server executes PHP.
- Limit sizes at every layer: validation, PHP's `upload_max_filesize`/`post_max_size`, and the web server.
- For images shown publicly, re-encoding them (for example resizing with an image library) also strips unexpected content.

</details>

### 9. What configuration mistakes most often expose Laravel apps in production? `Mid`

<details>
<summary>Show answer</summary>

- **`APP_DEBUG=true` in production.** The error page reveals stack traces, queries and environment details. Always use `APP_ENV=production` and `APP_DEBUG=false`.
- **Web root pointed at the project root instead of `public/`**, which can expose `.env`, `storage/` and source code.
- **`.env` committed to Git** or shared in chats. Rotate any secret that was ever exposed.
- **Missing HTTPS**, or session cookies not marked `secure` (`SESSION_SECURE_COOKIE=true`).
- **Outdated dependencies.** Run `composer audit` in CI and keep Laravel on a supported, patched version.
- **Leftover tooling:** Telescope or debug routes publicly reachable, or `phpinfo()` files left behind.
- **Over-permissive CORS** (`allowed_origins => ['*']` together with credentials).
- **Missing security headers:** HSTS, CSP, `X-Content-Type-Options` and `frame-ancestors`/`X-Frame-Options`.

</details>

### 10. What is IDOR and how do you prevent it? When would you use signed URLs? `Senior`

<details>
<summary>Show answer</summary>

**Insecure Direct Object Reference** happens when a user changes an ID in a URL or payload (`/orders/1043` to `/orders/1044`) and the app returns someone else's data because it never checks ownership.

Prevent it by **always authorizing access to the specific record**:

```php
// Scope the lookup to the user...
$order = $request->user()->orders()->findOrFail($id);

// ...or authorize the bound model with a policy
Gate::authorize('view', $order);
```

UUIDs or ULIDs (`HasUuids`, `HasUlids`) make IDs hard to guess, but they are **not** authorization.

**Signed URLs** grant access to a link without a login, and the signature makes the URL tamper-proof. Good for invoice downloads in emails, unsubscribe links and order tracking pages:

```php
$url = URL::temporarySignedRoute('orders.invoice', now()->addDays(7), ['order' => $order]);

Route::get('/orders/{order}/invoice', DownloadInvoice::class)
    ->name('orders.invoice')
    ->middleware('signed');
```

Changing any parameter invalidates the signature, and the request gets a 403.

</details>

---

[&larr; Previous: Testing](08-testing.md) | [Next: Performance &rarr;](10-performance.md)
