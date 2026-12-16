# 8. Testing

Feature and unit tests, the database, factories, fakes and mocks. Examples use PHPUnit syntax; Pest supports the same helpers.

[Back to contents](../README.md#contents)

---

### 1. What is the difference between feature tests and unit tests? `Junior`

<details>
<summary>Show answer</summary>

- **Unit tests** check one class or function in isolation: no HTTP, usually no database, very fast. They suit pure logic such as price calculations, value objects and parsers. In Laravel they live in `tests/Unit` and often extend `PHPUnit\Framework\TestCase` directly, so the framework is not booted.
- **Feature tests** boot the application and exercise a slice of it, typically an HTTP request through routing, middleware, validation, controllers, the database and the response. They live in `tests/Feature` and extend `Tests\TestCase`.

```php
// Unit
public function test_cod_fee_is_free_above_threshold(): void
{
    $this->assertSame(0, (new CodFee(threshold: 5000))->for(6000));
}

// Feature
public function test_guest_cannot_view_orders(): void
{
    $this->get('/orders')->assertRedirect('/login');
}
```

In Laravel apps, feature tests usually give the most confidence per line of test code. Use unit tests for complex logic with many cases.

</details>

### 2. `RefreshDatabase`, `DatabaseTransactions` or `DatabaseMigrations`? `Mid`

<details>
<summary>Show answer</summary>

| Trait | What it does | Speed |
| --- | --- | --- |
| `RefreshDatabase` | Migrates once per test run (if needed), then wraps **each test in a transaction** that is rolled back | Fast (the usual choice) |
| `LazilyRefreshDatabase` | Same, but only for tests that actually touch the database | Faster in mixed suites |
| `DatabaseTransactions` | Only wraps tests in transactions; assumes the schema already exists | Fast |
| `DatabaseMigrations` | Runs `migrate:fresh` before **every** test | Slow |
| `DatabaseTruncation` | Truncates tables instead of using transactions (useful for browser tests) | Medium |

Test against the **same database engine as production** (for example MySQL in Docker or CI) at least in CI. SQLite in memory is fast, but it differs in JSON functions, strictness, collations and some schema changes, so certain bugs only appear in MySQL.

</details>

### 3. How do you use model factories effectively? `Mid`

<details>
<summary>Show answer</summary>

```php
class OrderFactory extends Factory
{
    public function definition(): array
    {
        return [
            'customer_id' => Customer::factory(),
            'number' => 'ORD-' . fake()->unique()->numerify('######'),
            'status' => OrderStatus::Pending,
            'total' => fake()->numberBetween(1000, 50000),
        ];
    }

    public function shipped(): static
    {
        return $this->state(fn () => ['status' => OrderStatus::Shipped, 'shipped_at' => now()]);
    }
}

// Usage
Order::factory()->shipped()->create();
Order::factory()->for($customer)->count(3)->create();                 // belongsTo
Customer::factory()->has(Order::factory()->count(2))->create();       // hasMany
Order::factory()->count(4)->sequence(
    ['status' => OrderStatus::Pending],
    ['status' => OrderStatus::Delivered],
)->create();
Order::factory()->make();                                              // not saved
```

Keep `definition()` minimal but valid, express scenarios as named **states**, and set in each test only the attributes that test is about.

</details>

### 4. How do you test code that sends mail, dispatches jobs or calls external APIs? `Mid`

<details>
<summary>Show answer</summary>

Use Laravel's **fakes**. They replace the real service with a recorder and give you assertions.

```php
public function test_placing_an_order_notifies_and_books_courier(): void
{
    Mail::fake();
    Queue::fake();
    Http::fake([
        'courier.example.com/*' => Http::response(['tracking' => 'TRK123'], 201),
    ]);
    Http::preventStrayRequests();   // fail on any request that was not faked

    $customer = Customer::factory()->create();

    $this->actingAs($customer->user)
        ->post('/checkout', ['payment_method' => 'cod'])
        ->assertRedirect();

    Mail::assertQueued(OrderConfirmation::class, fn ($mail) => $mail->hasTo($customer->email));
    Queue::assertPushed(BookCourier::class);
    Http::assertSentCount(0);       // the courier is booked by the queued job, not here
}
```

Also available: `Event::fake()`, `Notification::fake()` with `assertSentTo()`, `Bus::fake()` with `assertChained()` and `assertBatched()`, and `Storage::fake('s3')` with `UploadedFile::fake()->image('photo.jpg')`. To test the job itself, call its `handle()` method directly in a separate test with `Http::fake()`.

</details>

### 5. How do you test authentication and authorization? `Junior`

<details>
<summary>Show answer</summary>

```php
public function test_customer_cannot_view_someone_elses_order(): void
{
    $order = Order::factory()->create();
    $stranger = User::factory()->create();

    $this->actingAs($stranger)
        ->get(route('orders.show', $order))
        ->assertForbidden();
}

public function test_api_token_needs_the_right_ability(): void
{
    Sanctum::actingAs(User::factory()->create(), ['orders:read']);

    $this->postJson('/api/orders', [])->assertForbidden();
}

// Test policies directly too
$this->assertTrue($owner->can('update', $order));
$this->assertFalse($stranger->can('update', $order));
```

Test both sides: the allowed user gets in, and every other kind of user (guest, other customer, wrong role) is rejected. Missing authorization checks are among the most common real-world bugs.

</details>

### 6. Mocks, spies or fakes: what is the difference and when do you use each? `Senior`

<details>
<summary>Show answer</summary>

- A **fake** is a working lightweight implementation that records what happened (`Mail::fake()`, `Http::fake()`, an in-memory repository). You assert on outcomes afterwards.
- A **mock** sets expectations **up front** (`shouldReceive('book')->once()->with(...)`) and fails if they are not met.
- A **spy** records calls without expectations, and you verify them afterwards.

```php
$this->mock(CourierClient::class, function (MockInterface $mock) {
    $mock->shouldReceive('book')->once()->andReturn(new Booking('TRK123'));
});

$spy = $this->spy(AuditLogger::class);
// ... act ...
$spy->shouldHaveReceived('log')->with('order.cancelled', Mockery::any());

Cache::shouldReceive('get')->with('fx:usd_pkr')->andReturn(280);   // facade mock
```

Prefer fakes and real collaborators when practical. Heavy mocking ties tests to implementation details, so refactoring breaks tests even when behaviour is unchanged. Mock at **boundaries** you don't own: payment gateways, couriers, SMS providers.

</details>

### 7. How do you test time-dependent code? `Mid`

<details>
<summary>Show answer</summary>

Control the clock instead of sleeping or depending on the real date:

```php
public function test_unpaid_orders_expire_after_48_hours(): void
{
    $order = Order::factory()->create(['status' => OrderStatus::Pending]);

    $this->travel(47)->hours();
    $this->artisan('orders:expire');
    $this->assertSame(OrderStatus::Pending, $order->fresh()->status);

    $this->travel(2)->hours();
    $this->artisan('orders:expire');
    $this->assertSame(OrderStatus::Expired, $order->fresh()->status);
}
```

Other helpers: `$this->travelTo(Carbon::parse('2026-12-31 23:59'))`, `$this->freezeTime()`, `$this->travelBack()`, and `Carbon::setTestNow()` in plain PHPUnit. This only works if your code reads time through `now()` or Carbon rather than `time()` or `new DateTime()`.

</details>

### 8. How do you test a JSON API endpoint? `Junior`

<details>
<summary>Show answer</summary>

```php
public function test_it_creates_an_order(): void
{
    $user = User::factory()->create();
    $product = Product::factory()->create(['price' => 1500]);

    $this->actingAs($user)
        ->postJson('/api/orders', [
            'items' => [['product_id' => $product->id, 'qty' => 2]],
        ])
        ->assertCreated()
        ->assertJsonPath('data.total', 3000)
        ->assertJsonStructure(['data' => ['id', 'number', 'status', 'items']]);

    $this->assertDatabaseHas('orders', ['user_id' => $user->id, 'total' => 3000]);
}

public function test_it_validates_input(): void
{
    $this->actingAs(User::factory()->create())
        ->postJson('/api/orders', ['items' => []])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['items']);
}
```

`postJson()` sends `Accept: application/json`, so validation errors come back as 422 JSON instead of redirects. For complex payloads, the fluent `assertJson(fn (AssertableJson $json) => ...)` API checks types and values precisely.

</details>

---

[&larr; Previous: Events and Listeners](07-events-listeners.md) | [Next: Security &rarr;](09-security.md)
