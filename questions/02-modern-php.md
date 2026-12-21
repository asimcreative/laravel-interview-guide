# 2. Modern PHP (8.x)

Features from PHP 8.0 to 8.6 that show up in modern Laravel code and in interviews.

[Back to contents](../README.md#contents)

---

### 1. What are enums and how do you use them in Laravel? `Junior`

<details>
<summary>Show answer</summary>

Enums (PHP 8.1) define a closed set of possible values as a type. **Pure** enums have only cases; **backed** enums map each case to an `int` or `string`, which makes them storable in a database.

```php
enum OrderStatus: string
{
    case Pending = 'pending';
    case Shipped = 'shipped';
    case Delivered = 'delivered';

    public function label(): string
    {
        return match ($this) {
            self::Pending => 'Awaiting confirmation',
            self::Shipped => 'On the way',
            self::Delivered => 'Delivered',
        };
    }
}

OrderStatus::from('shipped');   // OrderStatus::Shipped, ValueError if unknown
OrderStatus::tryFrom('lost');   // null
OrderStatus::cases();           // all cases
```

Enums can have methods, constants and static methods, and implement interfaces, but they cannot hold state and cannot be instantiated with `new`.

In Laravel: cast an attribute with `'status' => OrderStatus::class`, validate with `Rule::enum(OrderStatus::class)`, and type-hint a backed enum in a route action for implicit enum binding (an invalid value returns 404).

</details>

### 2. What are `readonly` properties and `readonly` classes? `Mid`

<details>
<summary>Show answer</summary>

A `readonly` property (PHP 8.1) can be initialized **once**, from inside the class scope (since PHP 8.4 also from a child class, because readonly implies `protected(set)`), and never changed afterwards. It must be typed, and before PHP 8.6 it cannot have a default value. A `readonly` class (PHP 8.2) makes every declared property readonly and forbids dynamic properties.

```php
final readonly class Money
{
    public function __construct(
        public int $amount,      // minor units
        public string $currency,
    ) {}

    public function add(Money $other): static
    {
        return new static($this->amount + $other->amount, $this->currency);
    }
}
```

They are ideal for value objects and DTOs. Two caveats:

- Readonly is shallow: a readonly property holding an object (say a `Collection`) still lets you mutate that object.
- Before PHP 8.3, `clone` could not change readonly properties ("wither" methods had to build a new instance). PHP 8.3 allows re-initializing them inside `__clone()`, and PHP 8.5 adds `clone($this, ['amount' => 750])`.

</details>

### 3. How does `match` differ from `switch`? `Junior`

<details>
<summary>Show answer</summary>

`match` (PHP 8.0) is an **expression** that returns a value.

- It uses **strict** comparison (`===`); `switch` uses loose `==`.
- There is no fall-through and no `break`. Each arm is a single expression, and arms can list several conditions separated by commas.
- If nothing matches and there is no `default`, it throws `UnhandledMatchError`, so missing cases surface immediately.

```php
$fee = match (true) {
    $total >= 5000 => 0,
    $city === 'Karachi', $city === 'Lahore' => 150,
    default => 250,
};
```

Use `switch` only when an arm needs several statements. Otherwise `match` is shorter and safer.

</details>

### 4. What are named arguments and what are the trade-offs? `Junior`

<details>
<summary>Show answer</summary>

Named arguments (PHP 8.0) pass values by parameter name, in any order, and let you skip optional parameters:

```php
htmlspecialchars($text, double_encode: false);

$user = User::factory()->create(attributes: ['name' => 'Sara']);

str_pad(string: $invoiceNo, length: 8, pad_string: '0', pad_type: STR_PAD_LEFT);
```

Benefits: self-documenting calls, especially with booleans, and no need to repeat defaults. Trade-off: **parameter names become part of your public API**, so renaming a parameter is a breaking change for callers. Positional arguments must come before named ones, and the same parameter cannot be passed twice.

</details>

### 5. What is constructor property promotion? `Junior`

<details>
<summary>Show answer</summary>

Since PHP 8.0, adding a visibility modifier to a constructor parameter declares the property and assigns it in one step:

```php
// Before
class CreateOrder
{
    private OrderRepository $orders;
    public function __construct(OrderRepository $orders) { $this->orders = $orders; }
}

// PHP 8.0+
class CreateOrder
{
    public function __construct(
        private readonly OrderRepository $orders,
        private readonly CourierService $courier,
    ) {}
}
```

This is the standard style for dependency injection in Laravel services, jobs and controllers. Promoted parameters can be `readonly`, can have defaults, and can be mixed with normal parameters.

</details>

### 6. What is first-class callable syntax? `Mid`

<details>
<summary>Show answer</summary>

PHP 8.1 lets you create a `Closure` from any callable by calling it with `...`:

```php
$upper = strtoupper(...);                 // Closure for a function
$format = $this->formatPrice(...);        // bound instance method
$make = Str::slug(...);                   // static method

collect(['a', 'b'])->map(strtoupper(...)); // ['A', 'B']
```

Compared with strings and arrays (`'strtoupper'`, `[$this, 'formatPrice']`), it is checked when the closure is created, static analysis tools understand it, IDE refactoring works, and it respects the scope where it was created (a private method can be exposed safely).

</details>

### 7. Explain union, intersection and DNF types, plus `mixed`, `never` and `void`. `Mid`

<details>
<summary>Show answer</summary>

| Type | Since | Meaning |
| --- | --- | --- |
| `int\|string` (union) | 8.0 | Either type |
| `?Foo` | 7.1 | Shorthand for `Foo\|null` |
| `mixed` | 8.0 | Any value, including `null` |
| `static` return type | 8.0 | The called class (late static binding) |
| `Countable&Traversable` (intersection) | 8.1 | Must satisfy **all** types |
| `never` | 8.1 | Function never returns (always throws or exits) |
| `(A&B)\|null` (DNF) | 8.2 | Unions of intersections |
| standalone `null`, `false`, `true` | 8.2 | Literal types |
| `void` | 7.1 | Returns nothing |

```php
function fail(string $message): never
{
    throw new DomainException($message);
}

function cacheKey(int|string $id): string { return "order:{$id}"; }
```

Precise types catch bugs earlier and make tools like PHPStan/Larastan far more effective.

</details>

### 8. What do the nullsafe operator and null coalescing do? `Junior`

<details>
<summary>Show answer</summary>

- `??` returns the left operand if it exists and is not `null`, otherwise the right one. It does not raise warnings for undefined keys.
- `??=` assigns only if the left side is `null` or undefined.
- `?->` (PHP 8.0, nullsafe) short-circuits the **rest of the chain** to `null` when the left side is `null`.

```php
$city = $order->customer?->address?->city ?? 'Unknown';

$options['timeout'] ??= 10;
```

Do not use `?->` to hide data that should exist. If an order must have a customer, a loud error is better than a silent `null`.

</details>

### 9. What are attributes and where does Laravel use them? `Mid`

<details>
<summary>Show answer</summary>

Attributes (PHP 8.0) are structured, machine-readable metadata attached to classes, methods, properties, parameters or constants. They replace docblock annotations and are read through Reflection (`ReflectionClass::getAttributes()`).

```php
#[Attribute(Attribute::TARGET_METHOD)]
final class RequiresRole
{
    public function __construct(public string $role) {}
}
```

Built-in PHP attributes include `#[\SensitiveParameter]` (8.2, hides values in stack traces), `#[\Override]` (8.3, errors if no parent method exists) and `#[\Deprecated]` (8.4).

In the Laravel ecosystem you will see `#[ObservedBy(...)]` and `#[ScopedBy(...)]` on Eloquent models, and PHPUnit's `#[Test]` and `#[DataProvider]` in tests.

</details>

### 10. What notable features arrived in PHP 8.3 to 8.6? `Senior`

<details>
<summary>Show answer</summary>

**PHP 8.3**

- Typed class constants: `const string VERSION = '1.0';`
- `#[\Override]` attribute.
- `json_validate()` checks JSON without decoding it.
- Dynamic class constant fetch: `Status::{$name}`.
- Readonly properties can be re-initialized during `__clone()`.

**PHP 8.4**

- **Property hooks**: `get`/`set` logic attached to a property, with no boilerplate getters and setters.
- **Asymmetric visibility**: `public private(set) string $status;` (readable everywhere, writable only inside the class).
- `new Foo()->bar()` without wrapping parentheses.
- `array_find()`, `array_find_key()`, `array_any()`, `array_all()`.
- Lazy objects (used by frameworks and ORMs), the `#[\Deprecated]` attribute, and a standards-compliant HTML5 parser (`Dom\HTMLDocument`).

```php
class Product
{
    public string $sku {
        set => strtoupper(trim($value));
    }

    public private(set) int $stock = 0;
}
```

**PHP 8.5**

- **Pipe operator** `|>`: passes the value on the left to the callable on the right, so nested calls read top to bottom.
- **Clone with**: `clone($object, ['property' => $value])`, which makes "wither" methods on readonly classes one line.
- `array_first()` and `array_last()` (`null` for an empty array).
- `#[\NoDiscard]`: a warning when a caller ignores the return value; cast with `(void)` to ignore it on purpose.
- A built-in URI extension with standards-compliant parsers, `Uri\Rfc3986\Uri` and `Uri\WhatWg\Url`.

```php
$slug = '  Blue Cotton Kurta '
    |> trim(...)
    |> strtolower(...)
    |> (fn (string $s) => str_replace(' ', '-', $s));   // "blue-cotton-kurta"

final readonly class Money
{
    public function __construct(public int $amount, public string $currency) {}

    public function withAmount(int $amount): static
    {
        return clone($this, ['amount' => $amount]);
    }
}
```

**PHP 8.6**

- **Partial function application**: a `?` placeholder creates a closure with the other arguments filled in. It pairs well with the pipe operator.
- `clamp($value, $min, $max)`.
- Readonly properties may have default values.
- A `Time\Duration` class, and JSON error messages that include the location of the error.

```php
$slugify = str_replace(' ', '-', ?);
$slugify('blue cotton kurta');   // "blue-cotton-kurta"

$slug = '  Blue Cotton Kurta ' |> trim(...) |> strtolower(...) |> str_replace(' ', '-', ?);

$perPage = clamp(500, 1, 100);   // 100
```

Check your production PHP version and the range your Laravel version supports before using these: Laravel 12 supports PHP 8.2 to 8.5, Laravel 13 supports PHP 8.3 to 8.6.

</details>

---

[&larr; Previous: PHP Fundamentals](01-php-fundamentals.md) | [Next: Laravel Core &rarr;](03-laravel-core.md)
