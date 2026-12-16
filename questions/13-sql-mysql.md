# 13. SQL and MySQL Essentials

Indexes, query plans, joins, grouping, transactions, isolation levels, locking and data types, with the Laravel side of each. Examples assume MySQL 8 with InnoDB.

[Back to contents](../README.md#contents)

---

### 1. How do indexes work, and what is the leftmost-prefix rule? `Mid`

<details>
<summary>Show answer</summary>

InnoDB indexes are **B+ trees**: sorted structures that let MySQL find rows by key in a few page reads instead of scanning the whole table. The table itself is stored in primary key order (the **clustered index**), and secondary indexes store the indexed columns plus the primary key.

A **composite index** on `(status, city, created_at)` is sorted by `status`, then `city`, then `created_at`. It can be used for queries that filter on a **leftmost prefix** of those columns:

| Query filter | Uses the index? |
| --- | --- |
| `status = ?` | Yes |
| `status = ? AND city = ?` | Yes |
| `status = ? AND city = ? AND created_at > ?` | Yes, all three |
| `city = ?` | Usually no: it skips the first column (MySQL 8 can sometimes use a skip scan) |
| `status = ? AND created_at > ?` | Seeks on `status` only; `created_at` is checked on the index entries (index condition pushdown) |

Put **equality** columns first and the **range** or sort column last. Indexes speed up reads but slow down writes and use space, so index the queries you actually run.

```php
Schema::table('orders', function (Blueprint $table) {
    $table->index(['status', 'city', 'created_at']);
});
```

</details>

### 2. How do you read `EXPLAIN`, and what is a covering index? `Senior`

<details>
<summary>Show answer</summary>

Prefix a query with `EXPLAIN` (or `EXPLAIN ANALYZE` in MySQL 8.0.18+ to actually run it and see timings). Key columns:

- **type:** from best to worst, roughly `const` / `eq_ref` (unique lookups), `ref` (non-unique index lookup), `range` (index range), `index` (full index scan), `ALL` (full table scan).
- **key:** the index actually chosen (`NULL` means none).
- **rows:** the estimated rows examined. Compare it with the rows returned.
- **Extra:** `Using index` (covering index, good), `Using where`, `Using filesort` (extra sort step), `Using temporary` (temporary table, often from `GROUP BY` or `DISTINCT`).

A **covering index** contains every column the query needs, so MySQL never touches the table rows:

```sql
-- Index on (customer_id, created_at, total)
SELECT created_at, total FROM orders WHERE customer_id = 42 ORDER BY created_at DESC;
-- Extra: Using index, with no filesort because the index order matches
```

In Laravel, get the plan with `Order::where(...)->explain()` or copy the SQL from Debugbar or Telescope.

</details>

### 3. Explain the different JOIN types. How do you find rows with no match? `Junior`

<details>
<summary>Show answer</summary>

- **INNER JOIN:** only rows that match in both tables.
- **LEFT JOIN:** all rows from the left table, with `NULL`s where the right side has no match.
- **RIGHT JOIN:** the mirror image (usually rewritten as a LEFT JOIN for readability).
- **CROSS JOIN:** every combination (Cartesian product).
- MySQL has no `FULL OUTER JOIN`; emulate it with a `UNION` of a left and a right join.

Rows **without** a match (an anti-join), for example customers who never ordered:

```sql
SELECT c.* FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL;

-- or, often clearer:
SELECT c.* FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
```

```php
Customer::doesntHave('orders')->get();     // Eloquent builds the NOT EXISTS for you
```

Make sure join columns are indexed, typically the foreign keys.

</details>

### 4. What is the difference between `WHERE` and `HAVING`? What does `ONLY_FULL_GROUP_BY` enforce? `Mid`

<details>
<summary>Show answer</summary>

- `WHERE` filters **rows before grouping** and can use indexes.
- `HAVING` filters **groups after aggregation**, so it can use aggregates such as `COUNT(*)` or `SUM(total)`.

```sql
SELECT city, COUNT(*) AS orders, SUM(total) AS revenue
FROM orders
WHERE created_at >= '2026-12-01'          -- rows
GROUP BY city
HAVING COUNT(*) >= 100                    -- groups
ORDER BY revenue DESC;
```

Put every condition that does not need an aggregate in `WHERE`, which is cheaper.

`ONLY_FULL_GROUP_BY` (enabled by default in modern MySQL, and by Laravel's `strict` connection mode) rejects queries that select a non-aggregated column that is not in the `GROUP BY` and not functionally dependent on it. Without it, MySQL returns an arbitrary value for such columns, which is a silent bug. Fix the query (add the column to `GROUP BY`, aggregate it, or use `ANY_VALUE()` if any value is truly fine) rather than turning strict mode off.

</details>

### 5. What does ACID mean, and how do you use transactions in Laravel? `Junior`

<details>
<summary>Show answer</summary>

- **Atomicity:** all statements in the transaction succeed, or none do.
- **Consistency:** constraints (foreign keys, unique indexes) hold before and after.
- **Isolation:** concurrent transactions do not see each other's intermediate states (to the degree set by the isolation level).
- **Durability:** once committed, data survives a crash.

```php
$order = DB::transaction(function () use ($cart, $customer) {
    $order = $customer->orders()->create([...]);
    $order->items()->createMany($cart->items());
    Product::whereIn('id', $cart->productIds())->decrement('stock');   // simplified

    return $order;
}, attempts: 3);   // retried automatically if a deadlock occurs
```

If the closure throws, everything is rolled back and the exception is re-thrown. Keep transactions **short**: no HTTP calls or emails inside (dispatch jobs with `afterCommit()` instead), because long transactions hold locks and block other requests.

</details>

### 6. What are the transaction isolation levels and which anomalies do they prevent? `Senior`

<details>
<summary>Show answer</summary>

| Level | Dirty read | Non-repeatable read | Phantom read |
| --- | --- | --- | --- |
| READ UNCOMMITTED | Possible | Possible | Possible |
| READ COMMITTED | Prevented | Possible | Possible |
| **REPEATABLE READ** (InnoDB default) | Prevented | Prevented | Prevented for consistent reads; locking reads use next-key locks |
| SERIALIZABLE | Prevented | Prevented | Prevented |

- **Dirty read:** reading another transaction's uncommitted changes.
- **Non-repeatable read:** reading the same row twice and getting different values because someone committed in between.
- **Phantom read:** re-running a range query and getting new rows.

InnoDB uses **MVCC**: in REPEATABLE READ, plain `SELECT`s read from a consistent snapshot taken at the first read, so they never block writers. Locking reads (`FOR UPDATE`, `FOR SHARE`) and writes see the **latest** committed data and lock the rows and gaps they touch.

A key point: a snapshot read does not prevent **lost updates**. Two transactions can both read `stock = 1` and both sell the item. For read-then-write logic, use locking reads or atomic updates (next question).

</details>

### 7. How do you prevent overselling stock when two customers buy the last item at the same time? `Senior`

<details>
<summary>Show answer</summary>

**Option 1: atomic conditional update** (simplest, no explicit locks):

```php
$updated = Product::whereKey($productId)
    ->where('stock', '>=', $qty)
    ->decrement('stock', $qty);

if ($updated === 0) {
    throw new OutOfStockException();
}
```

The database applies the condition and the decrement as one statement, so only one buyer can win the last unit.

**Option 2: pessimistic locking** when you need to read, decide and write several things:

```php
DB::transaction(function () use ($productId, $qty) {
    $product = Product::whereKey($productId)->lockForUpdate()->firstOrFail();  // SELECT ... FOR UPDATE

    if ($product->stock < $qty) {
        throw new OutOfStockException();
    }

    $product->decrement('stock', $qty);
    // create the order line, etc.
});
```

Other transactions trying to lock the same row wait until this one commits. `sharedLock()` (compiled to `LOCK IN SHARE MODE` on MySQL, equivalent to `FOR SHARE` in MySQL 8) allows concurrent readers but blocks writers.

**Option 3: optimistic locking:** add a `version` column, update with `WHERE id = ? AND version = ?`, and retry if no rows were affected. Good when conflicts are rare.

Lock rows in a consistent order and keep transactions short to avoid deadlocks, and pass `attempts` to `DB::transaction()` to retry when one happens.

</details>

### 8. Which data types should you use for money, text and dates in MySQL? `Mid`

<details>
<summary>Show answer</summary>

- **Money:** never `FLOAT` or `DOUBLE` (binary floating point cannot represent 0.1 exactly). Use `DECIMAL(12,2)`, or store **integer minor units** (paisa or cents) in a `BIGINT` and format on output, which also keeps PHP arithmetic exact.
- **Text:** use the `utf8mb4` character set. MySQL's legacy `utf8` is actually 3-byte `utf8mb3` and cannot store emoji or some scripts. Laravel's default connection already uses `utf8mb4`. Use `VARCHAR(n)` for bounded strings and `TEXT` for long content.
- **Dates and times:**
  - `TIMESTAMP` is stored in UTC and converted to and from the session time zone. Its range ends in **2038**.
  - `DATETIME` is stored as given, without time zone conversion, with a range up to year 9999.
  - A common convention: keep the app and database in **UTC**, store `DATETIME`/`TIMESTAMP` in UTC, and convert to `Asia/Karachi` (or the user's zone) only for display.
- **Booleans:** `TINYINT(1)` (`$table->boolean()`), with `'boolean'` casts in models.
- **Enums:** a `VARCHAR` with a PHP backed enum cast is easier to evolve than a MySQL `ENUM` column, which needs a schema change for every new value.

</details>

### 9. Why might a query ignore your index? `Senior`

<details>
<summary>Show answer</summary>

A condition must be **sargable** (searchable with an index). Common reasons it is not:

- **Leading wildcards:** `LIKE '%ali%'` cannot use a B-tree index (`LIKE 'ali%'` can). For real text search, use a `FULLTEXT` index (`$table->fullText('name')` with `whereFullText()`) or a search engine via Laravel Scout.
- **Functions on the column:** `WHERE DATE(created_at) = '2026-12-16'` or `WHERE LOWER(email) = ?`. Rewrite as a range (`created_at >= '2026-12-16' AND created_at < '2026-12-17'`) or add a **functional index** (MySQL 8.0.13+). Note that Laravel's `whereDate()` compiles to `DATE(created_at) = ?` on MySQL, so on big tables prefer two `where()` calls with `>=` and `<`.
- **Implicit type conversion:** comparing a `VARCHAR` phone column to an integer (`WHERE phone = 3001234567`) forces a conversion on every row. Bind it as a string.
- **Not the leftmost prefix** of a composite index.
- **`OR` across different columns:** may need separate indexes (index merge) or a `UNION`.
- **Low selectivity:** if a value matches a large share of the table (such as `status = 'delivered'`), a full scan can genuinely be cheaper, and the optimizer chooses it.
- **Stale statistics:** run `ANALYZE TABLE` after large data changes.

</details>

### 10. Normalization vs denormalization: when would you denormalize? `Mid`

<details>
<summary>Show answer</summary>

**Normalization** (up to roughly third normal form) stores each fact **once**: customers in `customers`, orders referencing them by `customer_id`. It avoids update anomalies and keeps data consistent.

**Denormalization** deliberately duplicates or precomputes data to make reads faster or to preserve history. Common, justified cases:

- **Historical snapshots:** copy the product name and unit price into `order_items`, and the shipping address into `orders`. Later product edits must not change past orders. This is a business requirement, not only an optimization.
- **Counters and aggregates:** `products.reviews_count` or `customers.lifetime_value`, updated by events or jobs, instead of counting on every page view.
- **Reporting tables:** daily sales summaries built by a scheduled job.

The cost: you must keep copies in sync (transactions, events, periodic reconciliation jobs). Start normalized, then denormalize specific hot paths when measurements show the need, or when history must be preserved.

</details>

---

[&larr; Previous: Architecture and Lead-Level](12-architecture-lead.md) | [Back to contents](../README.md#contents)
