# 4. Eloquent ORM

Relationships, eager loading, scopes, casts, events and working with large tables.

[Back to contents](../README.md#contents)

---

### 1. What relationship types does Eloquent support? `Junior`

<details>
<summary>Show answer</summary>

```php
class User extends Model
{
    public function profile(): HasOne        { return $this->hasOne(Profile::class); }
    public function orders(): HasMany        { return $this->hasMany(Order::class); }
    public function roles(): BelongsToMany   { return $this->belongsToMany(Role::class)->withTimestamps(); }
}

class Order extends Model
{
    public function user(): BelongsTo        { return $this->belongsTo(User::class); }
}

class Country extends Model
{
    // countries -> users -> orders
    public function orders(): HasManyThrough { return $this->hasManyThrough(Order::class, User::class); }
}

class Comment extends Model
{
    public function commentable(): MorphTo   { return $this->morphTo(); }
}

class Post extends Model
{
    public function comments(): MorphMany    { return $this->morphMany(Comment::class, 'commentable'); }
    public function tags(): MorphToMany      { return $this->morphToMany(Tag::class, 'taggable'); }
}
```

Also available: `hasOneThrough`, `morphOne` and `morphedByMany`. For polymorphic relations, register `Relation::enforceMorphMap(['post' => Post::class, ...])` so the database stores short aliases instead of class names, which would otherwise break when you rename a class.

</details>

### 2. What is the N+1 query problem and how do you prevent it? `Junior`

<details>
<summary>Show answer</summary>

N+1 happens when you load N records with one query and then access a relationship on each of them, which fires **one extra query per record**.

```php
// 1 query for orders + 1 query per order for its customer
foreach (Order::latest()->take(50)->get() as $order) {
    echo $order->customer->name;
}

// 2 queries in total
$orders = Order::with('customer')->latest()->take(50)->get();

// Nested and constrained eager loading
Order::with(['items.product', 'customer:id,name'])->get();

// Already have the models? Load lazily in one query
$orders->load('payments');
$orders->loadMissing('customer');
```

Catch it early by making lazy loading throw outside production:

```php
// AppServiceProvider::boot()
Model::preventLazyLoading(! app()->isProduction());
```

`Model::shouldBeStrict()` turns on this check plus errors for silently discarded and missing attributes. Laravel Debugbar or Telescope show the query count per request.

</details>

### 3. What is the difference between `with()`, `whereHas()` and `withCount()`? `Mid`

<details>
<summary>Show answer</summary>

- **`with('relation')`** eager loads the related models. It does **not** filter the parent rows.
- **`whereHas('relation', fn)`** filters parents to those that have matching related rows. It does **not** load them.
- **`withWhereHas('relation', fn)`** does both with the same constraint.
- **`withCount` / `withSum` / `withAvg` / `withExists`** add aggregate columns without loading the related models.

```php
// Customers who placed a COD order this month, with those orders loaded
$customers = Customer::withWhereHas('orders', fn ($q) => $q
    ->where('payment_method', 'cod')
    ->where('created_at', '>=', now()->startOfMonth())
)->get();

// Products with review count and average rating, no reviews loaded
$products = Product::withCount('reviews')
    ->withAvg('reviews', 'rating')
    ->orderByDesc('reviews_count')
    ->paginate();
// $product->reviews_count, $product->reviews_avg_rating
```

</details>

### 4. What are local and global scopes? `Mid`

<details>
<summary>Show answer</summary>

A **local scope** is a reusable query constraint that you call explicitly:

```php
class Order extends Model
{
    public function scopePending(Builder $query): void
    {
        $query->where('status', OrderStatus::Pending);
    }

    public function scopePlacedBetween(Builder $query, Carbon $from, Carbon $to): void
    {
        $query->whereBetween('created_at', [$from, $to]);
    }
}

Order::pending()->placedBetween($from, $to)->get();
```

Laravel 12 also lets you mark a method with the `#[Scope]` attribute instead of using the `scope` prefix.

A **global scope** is applied to **every** query on the model automatically, for example multi-tenancy or "only active" filters:

```php
class TenantScope implements Scope
{
    public function apply(Builder $builder, Model $model): void
    {
        $builder->where($model->qualifyColumn('tenant_id'), app(TenantContext::class)->id());
    }
}

#[ScopedBy([TenantScope::class])]
class Product extends Model {}

Product::withoutGlobalScope(TenantScope::class)->count(); // opt out explicitly
```

Use global scopes sparingly: invisible filters surprise people. `SoftDeletes` is itself a global scope.

</details>

### 5. How do accessors, mutators and casts work in modern Laravel? `Mid`

<details>
<summary>Show answer</summary>

**Accessors and mutators** are defined with a single method that returns an `Attribute`:

```php
use Illuminate\Database\Eloquent\Casts\Attribute;

protected function phone(): Attribute
{
    return Attribute::make(
        get: fn (string $value) => '+92 ' . substr($value, 1),
        set: fn (string $value) => preg_replace('/\D/', '', $value),
    );
}
```

**Casts** convert attributes to and from native types. In Laravel 11+ you can define them in a `casts()` method:

```php
protected function casts(): array
{
    return [
        'status' => OrderStatus::class,        // backed enum
        'meta' => AsArrayObject::class,         // JSON column as an object
        'delivered_at' => 'immutable_datetime',
        'total' => 'decimal:2',                 // string with 2 decimals
        'cod_fee' => 'integer',
        'api_secret' => 'encrypted',
        'password' => 'hashed',
    ];
}
```

For your own types, write a class implementing `CastsAttributes` (`get()` and `set()`), for example a `Money` value object built from `amount` and `currency` columns.

</details>

### 6. What are model events and observers, and what are their pitfalls? `Mid`

<details>
<summary>Show answer</summary>

Eloquent fires events during a model's lifecycle: `retrieved`, `creating`/`created`, `updating`/`updated`, `saving`/`saved`, `deleting`/`deleted`, `restoring`/`restored`, `trashed`, `forceDeleting`/`forceDeleted` and `replicating`. An **observer** groups the handlers for one model:

```php
#[ObservedBy([OrderObserver::class])]
class Order extends Model {}

class OrderObserver
{
    public function creating(Order $order): void
    {
        $order->number ??= OrderNumber::next();
    }

    public function updated(Order $order): void
    {
        if ($order->wasChanged('status')) {
            OrderStatusChanged::dispatch($order);
        }
    }
}
```

Pitfalls:

- **Mass updates and deletes do not fire model events**: `Order::where(...)->update([...])` bypasses observers because no models are loaded.
- Hidden side effects make code hard to follow. Keep observers small and move business processes into explicit services or events.
- Inside a transaction, an observer may run before the commit. Implement `ShouldHandleEventsAfterCommit` on the observer when it dispatches jobs or calls external services.
- Use `saveQuietly()` or `Model::withoutEvents()` when you deliberately need to skip events.

</details>

### 7. Compare `chunk()`, `chunkById()`, `lazy()` and `cursor()`. `Senior`

<details>
<summary>Show answer</summary>

| Method | Queries | Memory | Notes |
| --- | --- | --- | --- |
| `chunk(500, fn)` | One per chunk, `LIMIT/OFFSET` | One chunk | Skips rows if you **update the filtered column** while iterating; offset gets slow on big tables |
| `chunkById(500, fn)` | One per chunk, `WHERE id > ?` | One chunk | Safe when updating rows; fast on big tables |
| `lazy(500)` / `lazyById(500)` | Chunked, like the above | One chunk | Returns a `LazyCollection` you can `filter`, `map` or `each` |
| `cursor()` | **One** query | One model hydrated at a time | PDO may still buffer the whole result set; cannot eager load |

```php
Order::where('status', 'pending')
    ->where('created_at', '<', now()->subDays(7))
    ->chunkById(500, function (Collection $orders) {
        $orders->each->markAsAbandoned();
    });
```

Rules of thumb: use `chunkById` or `lazyById` when modifying the rows you are iterating over; use `lazy` for read-only pipelines; for plain bulk changes, a single `update()` query beats iterating at all.

</details>

### 8. `firstOrCreate`, `updateOrCreate`, `createOrFirst` and `upsert`: when to use which? `Mid`

<details>
<summary>Show answer</summary>

```php
// Find by the first array; create with both arrays merged if not found
$customer = Customer::firstOrCreate(['phone' => $phone], ['name' => $name]);

// Find by the first array, then update or create with the second
Stock::updateOrCreate(['sku' => $sku, 'warehouse_id' => 1], ['quantity' => $qty]);

// Try to INSERT first and rely on a UNIQUE index; on duplicate, fetch the existing row
Customer::createOrFirst(['phone' => $phone], ['name' => $name]);

// Bulk insert-or-update in ONE query (needs a unique index on the "uniqueBy" columns)
Product::upsert($rows, uniqueBy: ['sku'], update: ['price', 'stock']);
```

- `firstOrCreate` and `updateOrCreate` are **select-then-write**, so two concurrent requests can both insert. Back them with a unique index, or use `createOrFirst`, which is built for that race.
- `upsert` is fast for imports but **does not fire model events** and does not apply mutators or casts per model.

</details>

### 9. How do soft deletes work and what should you watch out for? `Junior`

<details>
<summary>Show answer</summary>

Add the `SoftDeletes` trait and a `deleted_at` column (`$table->softDeletes()`). `delete()` then sets the timestamp instead of removing the row, and a global scope hides trashed rows from normal queries.

```php
Order::withTrashed()->find($id);
Order::onlyTrashed()->where('deleted_at', '<', now()->subYear())->get();
$order->restore();
$order->forceDelete();
```

Watch out for:

- **Unique indexes:** a soft-deleted user still holds their email. Adding `deleted_at` to the unique index does **not** fix it, because MySQL treats NULLs as distinct (any number of active rows could then share an email). Use a virtual column such as `active_email` (`email` when `deleted_at IS NULL`, otherwise NULL) with a unique index on it, and ignore trashed rows in validation (`Rule::unique('users')->withoutTrashed()`).
- **Raw queries and the query builder** (`DB::table`) do not apply the scope.
- **Table growth:** use the `Prunable` or `MassPrunable` traits with `model:prune` to clean up old rows.
- **Related data:** soft deleting a parent does not cascade to its children by itself.

</details>

### 10. How do you get the latest related record per parent efficiently? `Senior`

<details>
<summary>Show answer</summary>

Use a **"one of many"** relationship. Eloquent builds a subquery that picks one row per parent, so you can eager load it without N+1 queries or loading every child.

```php
class Customer extends Model
{
    public function latestOrder(): HasOne
    {
        return $this->hasOne(Order::class)->latestOfMany();
    }

    public function largestOrder(): HasOne
    {
        return $this->hasOne(Order::class)->ofMany('total', 'max');
    }
}

$customers = Customer::with('latestOrder')->paginate(25);
```

`oldestOfMany()` is also available. Without this, people often write `with('orders')` and call `->first()` in PHP, which loads every order for every customer.

</details>

### 11. How do you work with many-to-many pivot data? `Mid`

<details>
<summary>Show answer</summary>

```php
class Order extends Model
{
    public function products(): BelongsToMany
    {
        return $this->belongsToMany(Product::class)
            ->using(OrderProduct::class)          // optional custom Pivot model
            ->withPivot(['quantity', 'unit_price'])
            ->withTimestamps();
    }
}

$order->products()->attach($productId, ['quantity' => 2, 'unit_price' => 149900]);
$order->products()->updateExistingPivot($productId, ['quantity' => 3]);
$order->products()->detach($productId);

// Make the relation match exactly this set (attach new, detach missing)
$user->roles()->sync([1, 3]);
$user->roles()->syncWithoutDetaching([5]);

foreach ($order->products as $product) {
    $product->pivot->quantity;
}
```

A custom pivot model (extending `Pivot`) lets you add casts, accessors and events to the pivot row. When the pivot grows into a real concept with its own relations, promote it to a full model with `hasMany`.

</details>

### 12. What is the difference between `paginate()`, `simplePaginate()` and `cursorPaginate()`? `Mid`

<details>
<summary>Show answer</summary>

| | `paginate()` | `simplePaginate()` | `cursorPaginate()` |
| --- | --- | --- | --- |
| Queries | Data + `COUNT(*)` | Data only | Data only |
| Navigation | Page numbers, total | Next / previous | Next / previous (encoded cursor) |
| SQL | `LIMIT/OFFSET` | `LIMIT/OFFSET` | `WHERE id > ? LIMIT` (keyset) |
| Deep pages on big tables | Slow | Slow | Fast |
| Stable when rows are inserted | No | No | Yes |

```php
Order::latest('id')->cursorPaginate(50);
```

Cursor pagination needs an ordering on a unique column (or unique combination) and cannot jump to page 37. It is ideal for feeds, infinite scroll and APIs over large tables. Use `paginate()` when users need page numbers and totals.

</details>

### 13. When would you use the query builder or raw SQL instead of Eloquent? `Senior`

<details>
<summary>Show answer</summary>

Eloquent hydrates a full model object per row, with casts, accessors and events. That is great for domain logic and CRUD, but it has a cost for reporting or bulk work.

- **Query builder** (`DB::table('orders')`) returns plain `stdClass` rows: faster and lighter for reports, exports and aggregates. `Order::query()->toBase()` gives you the same from an Eloquent query.
- **Bulk statements** (`update()`, `delete()`, `insert()`, `upsert()`) change thousands of rows in one query instead of loading models.
- **Raw expressions** (`selectRaw`, `DB::select`) for window functions, CTEs or vendor-specific SQL. **Always use bindings**:

```php
$rows = DB::select(
    'SELECT city, COUNT(*) AS orders, SUM(total) AS revenue
       FROM orders
      WHERE created_at >= ?
      GROUP BY city
      ORDER BY revenue DESC',
    [now()->subMonth()]
);
```

Remember that the query builder bypasses model events, casts and global scopes such as soft deletes and tenancy filters, so apply those conditions yourself.

</details>

---

[&larr; Previous: Laravel Core](03-laravel-core.md) | [Next: Queues and Jobs &rarr;](05-queues-jobs.md)
