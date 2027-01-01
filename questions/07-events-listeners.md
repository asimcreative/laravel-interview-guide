# 7. Events and Listeners

Decoupling side effects with events, queued listeners and knowing when not to use them.

[Back to contents](../README.md#contents)

---

### 1. What are events and listeners, and how are they registered in Laravel 11+? `Junior`

<details>
<summary>Show answer</summary>

An **event** is a simple class describing something that happened (`OrderPlaced`). **Listeners** react to it. The code that fires the event does not need to know who is listening, so side effects stay decoupled from the main action.

```php
class OrderPlaced
{
    use Dispatchable, SerializesModels;

    public function __construct(public Order $order) {}
}

class NotifyWarehouse
{
    public function handle(OrderPlaced $event): void
    {
        // ...
    }
}

OrderPlaced::dispatch($order);   // or event(new OrderPlaced($order))
```

Laravel 11+ **discovers listeners automatically**: in any class in `app/Listeners`, every public method whose name starts with `handle` (or is `__invoke`) and type-hints an event is registered for that event. You can also register manually in `AppServiceProvider::boot()` with `Event::listen(OrderPlaced::class, NotifyWarehouse::class)`. Run `php artisan event:list` to see the map, and `event:cache` in production.

</details>

### 2. How do queued listeners work? `Mid`

<details>
<summary>Show answer</summary>

Implement `ShouldQueue` on the listener and Laravel pushes it to the queue instead of running it inside the request. Queue options work as they do on jobs.

```php
class SendOrderSms implements ShouldQueueAfterCommit
{
    public string $queue = 'sms';
    public int $tries = 3;

    public function handle(OrderPlaced $event): void { /* ... */ }

    public function shouldQueue(OrderPlaced $event): bool
    {
        return $event->order->customer->sms_opt_in;   // skip queueing entirely when false
    }

    public function failed(OrderPlaced $event, Throwable $e): void { /* ... */ }
}
```

`ShouldQueueAfterCommit` (which extends `ShouldQueue`) pushes the job only after the surrounding database transaction commits, so the listener never sees uncommitted data. For listeners that run synchronously, and for observers, the equivalent is `ShouldHandleEventsAfterCommit`. Each queued listener becomes its own job, so one failing listener does not block the others.

</details>

### 3. Observers vs events: which should you use? `Mid`

<details>
<summary>Show answer</summary>

- **Model observers** react to **persistence** events (`created`, `updated`, `deleted`). They are good for technical concerns tied to the row itself: generating a slug or number, clearing a cache key, writing an audit log.
- **Domain events** (`OrderPlaced`, `PaymentReceived`, `OrderCancelled`) describe **business** facts, are dispatched explicitly from a service or action, and carry exactly the data listeners need.

Prefer domain events for business processes. "An order was placed" is not the same as "a row was inserted into `orders`": imports, seeders and admin edits also insert rows, and you probably don't want to text the customer for those. Explicit events are also easier to find when reading the code.

</details>

### 4. What is an event subscriber? `Mid`

<details>
<summary>Show answer</summary>

A subscriber is a class that listens to **several events** and registers the mapping itself, which keeps related handlers together:

```php
class OrderEventSubscriber
{
    public function handlePlaced(OrderPlaced $event): void { /* ... */ }
    public function handleCancelled(OrderCancelled $event): void { /* ... */ }

    public function subscribe(Dispatcher $events): array
    {
        return [
            OrderPlaced::class => 'handlePlaced',
            OrderCancelled::class => 'handleCancelled',
        ];
    }
}

// AppServiceProvider::boot()
Event::subscribe(OrderEventSubscriber::class);
```

**Watch out for double registration:** discovery also picks up `handle*` methods on subscribers. If this class lives in `app/Listeners` and you also call `Event::subscribe()`, each handler runs **twice** (two SMS messages, two audit rows). Keep subscribers outside the discovered directories (for example in `app/Subscribers`), or drop the manual `subscribe()` call and let discovery register the methods. Check with `php artisan event:list`.

Use subscribers when one concern (say, analytics or audit logging) reacts to many events. Use individual listeners when each reaction is independent and may need its own queue settings.

</details>

### 5. When do events make code worse? `Senior`

<details>
<summary>Show answer</summary>

Events add indirection: you cannot see from the dispatch site what will happen. They are a poor fit when:

- **The caller needs the result** or must know whether it succeeded. Call a service directly instead.
- **Order matters** between listeners. Listeners should be independent; an ordered workflow belongs in a service or a job chain.
- **There is exactly one reaction that is part of the use case.** If an order is not valid without its stock reservation, reserve stock in the same service and transaction rather than in a listener.
- **Events trigger events that trigger events**, creating hidden chains that are hard to debug and test.

Good uses: optional or secondary side effects (notifications, analytics, cache busting, webhooks to other systems) and extension points for other modules. In tests, `Event::fake([OrderPlaced::class])` plus `Event::assertDispatched()` keeps the main flow testable on its own.

</details>

---

[&larr; Previous: Caching](06-caching.md) | [Next: Testing &rarr;](08-testing.md)
