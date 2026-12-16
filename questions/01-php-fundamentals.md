# 1. PHP Fundamentals

Types, OOP and the language features every Laravel developer leans on daily.

[Back to contents](../README.md#contents)

---

### 1. What is the difference between `==` and `===`? `Junior`

<details>
<summary>Show answer</summary>

`==` compares values **after type juggling**; `===` compares value **and** type, with no conversion.

```php
0 == '0';      // true
0 === '0';     // false
null == false; // true
'1e3' == '1000'; // true (both numeric strings)
```

PHP 8 made `==` saner when comparing a number with a non-numeric string: the number is cast to a string instead of the string to a number. So `0 == 'foo'` is `false` in PHP 8 (it was `true` in PHP 7).

Prefer `===` (and `in_array($x, $list, true)`) unless you deliberately want loose comparison.

</details>

### 2. What does `declare(strict_types=1)` do? `Junior`

<details>
<summary>Show answer</summary>

By default PHP **coerces** scalar arguments to the declared type when it can: passing `"5"` to `int $n` silently becomes `5`. With `declare(strict_types=1);` at the top of a file, calls **made from that file** must pass exactly the declared scalar type, otherwise a `TypeError` is thrown. (The only allowed widening is `int` to `float`.)

```php
declare(strict_types=1);

function double(int $n): int { return $n * 2; }

double('5'); // TypeError
```

It applies per file, to function calls and return values in that file. It does not change how other files call your code.

</details>

### 3. How are variables and objects passed to functions? `Junior`

<details>
<summary>Show answer</summary>

- **Scalars and arrays** are passed **by value**. Arrays are copy-on-write, so nothing is copied until the function modifies the array.
- **Objects** are passed by value too, but the value is an **object handle**. The function can change the object's properties, but reassigning the parameter does not affect the caller.
- `&$param` passes **by reference**, so reassigning it changes the caller's variable.

```php
function rename(User $user) { $user->name = 'Ali'; }   // caller sees 'Ali'
function replace(User $user) { $user = new User(); }   // caller unaffected
function bump(int &$n) { $n++; }                       // caller's int changes
```

Use `clone` when you need an independent copy of an object (it is shallow unless you implement `__clone()`).

</details>

### 4. Interface vs abstract class: when do you use each? `Junior`

<details>
<summary>Show answer</summary>

| | Interface | Abstract class |
| --- | --- | --- |
| Purpose | A contract: *what* a type can do | A partial implementation: shared *how* |
| Methods | Public signatures only (no state) | Abstract and concrete methods, any visibility |
| Properties | Constants only (PHP 8.4 also allows property declarations with hooks) | Any properties |
| Inheritance | A class can implement many | A class can extend only one |

Use an **interface** to decouple code from implementations (`PaymentGateway` implemented by `StripeGateway` and `JazzCashGateway`), which is also what you bind in Laravel's container. Use an **abstract class** when several classes share real code and state. They combine well: an interface for the contract plus an abstract base class with common behaviour.

</details>

### 5. What are traits and how do you resolve method conflicts? `Mid`

<details>
<summary>Show answer</summary>

Traits are reusable groups of methods (and properties) copied into a class at compile time. They solve horizontal code reuse in a single-inheritance language. Laravel uses them heavily: `HasFactory`, `SoftDeletes`, `Notifiable`.

When two traits define the same method, resolve the conflict with `insteadof` and alias the other with `as`:

```php
trait Loggable  { public function log() { /* ... */ } }
trait Auditable { public function log() { /* ... */ } }

class Order
{
    use Loggable, Auditable {
        Auditable::log insteadof Loggable;
        Loggable::log as protected writeLog;
    }
}
```

Traits can declare abstract methods (forcing the class to implement them), static members and, since PHP 8.2, constants. A class's own methods override trait methods, and trait methods override inherited ones. Overusing traits hides dependencies, so prefer composition for real services.

</details>

### 6. Explain `self`, `static` and late static binding. `Mid`

<details>
<summary>Show answer</summary>

`self::` refers to the class **where the code is written**. `static::` refers to the class **that was actually called** at runtime. Resolving it at runtime is called late static binding.

```php
class Model
{
    public static function create(): static
    {
        return new static();   // the subclass that was called
    }

    public static function base(): self
    {
        return new self();     // always Model
    }
}

class User extends Model {}

User::create(); // User
User::base();   // Model
```

Eloquent relies on this: `User::query()` and `User::find(1)` return `User` instances even though the methods live on `Model`.

</details>

### 7. What are the most important magic methods? `Mid`

<details>
<summary>Show answer</summary>

| Method | Called when |
| --- | --- |
| `__construct()` / `__destruct()` | Object is created / destroyed |
| `__get($name)` / `__set($name, $value)` | Reading / writing an inaccessible or undefined property |
| `__isset()` / `__unset()` | `isset()` / `unset()` on such a property |
| `__call($name, $args)` | Calling an inaccessible instance method |
| `__callStatic($name, $args)` | Calling an inaccessible static method |
| `__toString()` | Object is used as a string |
| `__invoke()` | Object is called like a function |
| `__clone()` | After `clone` |
| `__serialize()` / `__unserialize()` | Serialization |

Laravel examples: Eloquent attributes use `__get`/`__set`, facades use `__callStatic` to forward calls to the underlying service, and single-action controllers and invokable rules use `__invoke`.

</details>

### 8. What is a generator and why would you use one? `Mid`

<details>
<summary>Show answer</summary>

A function that contains `yield` returns a `Generator`. It produces values **lazily**, one at a time, and keeps its state between iterations. Memory stays flat no matter how many items there are.

```php
function readCsv(string $path): Generator
{
    $handle = fopen($path, 'r');
    try {
        while (($row = fgetcsv($handle, escape: '')) !== false) {
            yield $row;
        }
    } finally {
        fclose($handle);
    }
}

foreach (readCsv('orders.csv') as $row) {
    // only one row in memory at a time
}
```

Generators can yield keys (`yield $key => $value`), delegate with `yield from`, and receive values via `send()`. Laravel's `LazyCollection` and Eloquent's `cursor()` / `lazy()` are built on generators.

</details>

### 9. Closures vs arrow functions: how do they capture variables? `Mid`

<details>
<summary>Show answer</summary>

- A **closure** (`function () use ($x) {}`) captures only what you list in `use`, **by value** at the time of creation. Use `use (&$x)` to capture by reference.
- An **arrow function** (`fn ($y) => $x + $y`, PHP 7.4+) captures any outer variable it uses **automatically, by value**. It is a single expression and cannot modify outer variables.

```php
$rate = 0.16;
$withTax = fn (int $amount) => $amount + (int) round($amount * $rate);

$total = 0;
array_walk($items, function ($item) use (&$total) { $total += $item['price']; });
```

Inside a class, both bind `$this` automatically (unless declared `static`). `Closure::bind()` / `bindTo()` change the bound object and scope.

</details>

### 10. How does exception handling work in PHP? `Junior`

<details>
<summary>Show answer</summary>

Everything that can be thrown implements `Throwable`, which has two branches:

- `Exception`: problems your application can anticipate and handle (validation, missing records, failed HTTP calls).
- `Error`: engine-level problems such as `TypeError`, `ValueError`, `ArgumentCountError` and `DivisionByZeroError`.

```php
try {
    $order = $gateway->charge($amount);
} catch (PaymentDeclined $e) {
    return back()->withErrors(['card' => $e->getMessage()]);
} catch (ConnectionException | TimeoutException $e) {
    report($e);
    throw new PaymentUnavailable(previous: $e);
} finally {
    $lock->release();
}
```

Good practice: create domain-specific exception classes, catch only what you can handle, keep the original exception via `previous`, and let the rest bubble up to Laravel's exception handler.

</details>

### 11. What is PSR-4 autoloading and how does Composer use it? `Junior`

<details>
<summary>Show answer</summary>

PSR-4 maps a **namespace prefix** to a **base directory**. The rest of the fully-qualified class name becomes the file path:

```json
"autoload": {
    "psr-4": { "App\\": "app/" }
}
```

`App\Http\Controllers\OrderController` is then loaded from `app/Http/Controllers/OrderController.php`. Composer generates `vendor/autoload.php`, which registers an autoloader so classes are included on first use, with no manual `require`.

Run `composer dump-autoload` after changing the mapping. In production use `composer install --no-dev --optimize-autoloader` (or `--classmap-authoritative`) to build a class map and skip filesystem lookups.

</details>

### 12. What are PSRs, and which ones matter for Laravel developers? `Mid`

<details>
<summary>Show answer</summary>

PSRs are PHP Standards Recommendations published by PHP-FIG, so frameworks and libraries can interoperate.

- **PSR-1 / PSR-12** (now extended by **PER Coding Style**): coding style. Laravel Pint ships `laravel` (the default), `psr12` and `per` presets, among others.
- **PSR-4**: autoloading (see the previous question).
- **PSR-3**: logger interface. Laravel's logger (Monolog) implements it.
- **PSR-7 / PSR-17**: HTTP message interfaces and factories. Laravel uses Symfony HttpFoundation internally but can convert to PSR-7 (with a bridge package) when you type-hint `ServerRequestInterface`.
- **PSR-11**: container interface. Laravel's container implements `Psr\Container\ContainerInterface`.
- **PSR-14**: event dispatcher. **PSR-16**: simple cache. **PSR-18**: HTTP client.

Coding against PSR interfaces keeps a package framework-agnostic.

</details>

---

[Next: Modern PHP (8.x) &rarr;](02-modern-php.md)
