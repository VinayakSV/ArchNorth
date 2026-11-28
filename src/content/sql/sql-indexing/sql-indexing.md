# Indexing & Query Optimization — Make Slow Queries Fast Without Guessing

<!-- sdlc-stage:start -->
<div class="sdlc-stage">

📍 **SDLC stage: Design — data model** · ShopNorth uses this in [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql)

</div>
<!-- sdlc-stage:end -->

> Every query below runs in the **SQL Playground** above (SQLite in your browser, loaded with ShopNorth's orders, customers and products). Use `EXPLAIN QUERY PLAN` to watch the database change its mind.

---

## Table of Contents

1. The Library Analogy
2. What an Index Actually Is — The B-Tree
3. Reading a Query Plan (EXPLAIN)
4. Single-Column Indexes — The Basics
5. Composite Indexes — Column Order Is Everything
6. Covering Indexes — Never Touch the Table
7. Clustered vs Non-Clustered
8. When Indexes Are Ignored (Sargability)
9. The Cost of Indexes — Writes, Storage, Locks
10. A Real Optimization Walkthrough
11. Practice Assignments (Low / Medium / High)
12. Mini Project — Slow Query Detective
13. Interview Corner
14. Quick Reference

---

## 1. The Library Analogy

Imagine a library with 2 million books piled on the floor in the order they arrived. Someone asks for "every book by Agatha Christie". You have exactly one option: walk past **every single book**. That's a **full table scan**.

Now the librarian builds a **card catalogue**: small cards sorted alphabetically by author, each card saying "shelf 41, position 7". You flip to "C", find "Christie", read 80 cards, and walk to 80 shelves. That card catalogue is an **index**.

Three things fall out of this analogy that most developers miss:

- The catalogue **costs space** and **must be updated** every time a book arrives — indexes slow down writes.
- A catalogue sorted by author is **useless** for "all books published in 1934" — an index only helps queries that match how it's sorted.
- If the card itself says the book's title and year, you don't need to walk to the shelf at all — that's a **covering index**.

---

## 2. What an Index Actually Is — The B-Tree

Almost every relational database (PostgreSQL, MySQL InnoDB, SQL Server, Oracle, SQLite) uses a **B-tree** (strictly a B+tree) as its default index.

```mermaid
graph TD
    R["Root: [ 300 | 600 ]"] --> A["[ 100 | 200 ]"]
    R --> B["[ 400 | 500 ]"]
    R --> C["[ 700 | 800 ]"]
    A --> L1["Leaf: 1..99 → row pointers"]
    A --> L2["Leaf: 100..199"]
    A --> L3["Leaf: 200..299"]
    B --> L4["Leaf: 300..399"]
    B --> L5["Leaf: 400..499"]
    B --> L6["Leaf: 500..599"]
    C --> L7["Leaf: 600..699"]
    C --> L8["Leaf: 700..799"]
    C --> L9["Leaf: 800+"]
    L1 -. next leaf .-> L2
    L2 -. next leaf .-> L3
    L3 -. next leaf .-> L4
```

Key properties you should be able to say out loud:

| Property | Why it matters |
|----------|----------------|
| **Balanced** — every leaf is the same depth | Lookup cost is predictable: `O(log n)` |
| **High fan-out** — each node holds hundreds of keys | 100M rows ≈ only 3-4 levels deep → 3-4 disk reads |
| **Leaves are sorted and linked** | Range queries (`BETWEEN`, `>`, `ORDER BY`) walk leaves sideways — no re-searching |
| **Leaves hold key + row pointer** (or the whole row, if clustered) | Decides whether a second lookup ("heap fetch") is needed |

<div class="callout-info">

**Why not a hash index everywhere?** Hash indexes give `O(1)` equality lookups but **cannot** do ranges, sorting, or prefix matching. PostgreSQL has them (`USING HASH`), but B-tree wins by default because it handles `=`, `<`, `>`, `BETWEEN`, `ORDER BY`, and `LIKE 'abc%'`.

</div>

---

## 3. Reading a Query Plan (EXPLAIN)

**Never guess about performance. Ask the database.**

| Database | Command | What you look for |
|----------|---------|-------------------|
| SQLite (playground) | `EXPLAIN QUERY PLAN SELECT ...` | `SCAN` (bad on big tables) vs `SEARCH ... USING INDEX` (good) |
| PostgreSQL | `EXPLAIN ANALYZE SELECT ...` | `Seq Scan` vs `Index Scan` / `Index Only Scan` / `Bitmap Heap Scan`, actual time, rows |
| MySQL | `EXPLAIN SELECT ...` | `type: ALL` (full scan) vs `ref` / `range` / `const`, `key`, `Extra: Using index` |

Try this in the playground **right now**:

```sql
EXPLAIN QUERY PLAN
SELECT * FROM orders WHERE customer_id = 7;
```

You'll see `SCAN orders` — SQLite reads every order row. (Older SQLite versions print `SCAN TABLE orders`.)

Now create an index and ask again:

```sql
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);

EXPLAIN QUERY PLAN
SELECT * FROM orders WHERE customer_id = 7;
```

Now: `SEARCH orders USING INDEX idx_orders_customer (customer_id=?)`. Same query, completely different access path.

<div class="callout-tip">

**Applying this** — In PostgreSQL, always use `EXPLAIN (ANALYZE, BUFFERS)` in a staging database with production-like data. Plans on a 100-row dev database lie — the planner will happily seq-scan a tiny table even when an index exists, because that's genuinely faster for 100 rows. (SQLite's planner doesn't weigh table size unless you run `ANALYZE`, which is why the playground's 117 orders still show index use.)

</div>

<div class="callout-info">

**The playground keeps your indexes** until you reload the page, and the experiments below build on each other in order. `IF NOT EXISTS` lets you re-run a block safely. To start an experiment over, reload the page or run `DROP INDEX idx_name;`.

</div>

### PostgreSQL plan cheat sheet

```text
Seq Scan on orders  (cost=0.00..18334.00 rows=5 width=64) (actual time=0.02..95.1 rows=5 loops=1)
  Filter: (customer_id = 7)
  Rows Removed by Filter: 999995        <-- the smoking gun
```

`Rows Removed by Filter` in the hundreds of thousands while returning 5 rows = missing index.

---

## 4. Single-Column Indexes — The Basics

### Scenario: "My Orders" is slow

The "My Orders" page runs this for the signed-in customer:

```sql
SELECT order_id, order_date, status, total_amount
FROM orders
WHERE customer_id = ?
ORDER BY order_date DESC;
```

❌ **Wrong instinct**: "Add more RAM to the DB server." The query reads the whole table no matter how much RAM you have.

✅ **Right fix**: index the column in the `WHERE` clause (you already did, in section 3):

```sql
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
```

### Which columns deserve an index?

| Put an index on... | Why |
|--------------------|-----|
| Foreign keys used in joins (`orders.customer_id`, `order_items.order_id`, `order_items.product_id`) | PostgreSQL and SQLite do **not** auto-index foreign keys. MySQL InnoDB does. |
| Columns in frequent `WHERE` equality filters | Classic lookup |
| Columns in `ORDER BY` of paginated queries | Avoids sorting the whole result set |
| Columns with **high selectivity** (many distinct values: email, order_id) | The index narrows results a lot |

| Think twice about... | Why |
|----------------------|-----|
| Low-cardinality columns alone (`status` with a handful of values, `is_active`) | Index returns a large share of the table — a seq scan is usually cheaper |
| Tiny tables (< a few thousand rows) | Whole table fits in a few pages |
| Write-heavy tables with rarely-read columns | You pay on every insert for nothing |

<div class="callout-scenario">

**Scenario**: ShopNorth's `orders.status` is `DELIVERED` or `SHIPPED` for almost every row; at any moment only a handful of orders are `PENDING_PAYMENT`. Every minute, a job looks for pending orders whose 15-minute payment window has expired (Chapter 3) and cancels them. **Decision**: A normal index on `status` is mostly wasted, but a **partial index** is perfect: `CREATE INDEX idx_orders_pending ON orders(order_date) WHERE status = 'PENDING_PAYMENT';` — tiny, holding only the pending rows, and exactly matching the hot query. Supported in PostgreSQL and SQLite (not MySQL).

</div>

Try it:

```sql
CREATE INDEX IF NOT EXISTS idx_orders_pending ON orders(order_date) WHERE status = 'PENDING_PAYMENT';

EXPLAIN QUERY PLAN
SELECT order_id, order_date
FROM orders
WHERE status = 'PENDING_PAYMENT'
ORDER BY order_date;
```

The plan says `SCAN orders USING COVERING INDEX idx_orders_pending`. A scan is fine here: the partial index holds only the 2 pending orders, not all 117, and they're already sorted by `order_date`.

---

## 5. Composite Indexes — Column Order Is Everything

A composite index on `(a, b, c)` is sorted like a phone book: by `a`, then by `b` within each `a`, then `c` within each `b`.

### The Leftmost Prefix Rule

An index on `(customer_id, status, order_date)` can serve:

| Query filter | Uses index? | Why |
|--------------|-------------|-----|
| `customer_id = 7` | ✅ Yes | Leftmost column |
| `customer_id = 7 AND status = 'DELIVERED'` | ✅ Yes | Leftmost two |
| `customer_id = 7 AND status = 'DELIVERED' AND order_date > '2026-10-01'` | ✅ Fully | All three, range on last |
| `status = 'DELIVERED'` | ❌ No (mostly) | Skips the first column — like finding a first name in a phone book sorted by surname. At best the database scans the whole index |
| `customer_id = 7 AND order_date > '2026-10-01'` | ⚠️ Partially | Uses `customer_id`, then filters dates within that slice |

### The Golden Rule of Column Order

> **Equality columns first, then range columns, then sort columns.**

```sql
-- Query: a customer's delivered orders, newest first
SELECT order_id, total_amount
FROM orders
WHERE customer_id = ? AND status = 'DELIVERED'
ORDER BY order_date DESC;

-- ❌ Range/sort column first: can't use customer_id efficiently
CREATE INDEX IF NOT EXISTS idx_bad ON orders(order_date, customer_id, status);

-- ✅ Equalities first, sort column last: seek + pre-sorted result, no sort step
CREATE INDEX IF NOT EXISTS idx_good ON orders(customer_id, status, order_date);
```

Try it in the playground:

```sql
CREATE INDEX IF NOT EXISTS idx_good ON orders(customer_id, status, order_date);

EXPLAIN QUERY PLAN
SELECT order_id, total_amount FROM orders
WHERE customer_id = 3 AND status = 'DELIVERED'
ORDER BY order_date DESC;
```

You get `SEARCH orders USING INDEX idx_good (customer_id=? AND status=?)`, and there's **no** `USE TEMP B-TREE FOR ORDER BY` line — the index already delivers rows in date order. With only `idx_bad` available, SQLite would show `SCAN orders USING INDEX idx_bad`: it walks the *entire* index in date order, just to skip the sort, and checks every entry against the customer and status.

<div class="callout-interview">

**Q: "Does column order matter in a composite index?"**

Yes, completely. The index is sorted by the first column, then the second within it, and so on, so it can only be used for a leftmost prefix of its columns. I order columns as equality filters first, then the range filter, then the sort column — a range condition stops the index from being used for any columns after it.

</div>

<div class="callout-warn">

**Don't build one index per column** hoping the DB combines them. PostgreSQL can combine them with a Bitmap AND, but it's usually slower than one well-ordered composite index, and you pay write cost for every one of them.

</div>

---

## 6. Covering Indexes — Never Touch the Table

A normal index lookup is two steps: (1) find the key in the index, (2) follow the pointer to the table row to get the other columns. Step 2 is random I/O — often the most expensive part.

If **every column the query needs** is in the index, step 2 disappears. That's a **covering index**.

```sql
-- The "My Orders" summary only needs customer_id, order_date, total_amount
CREATE INDEX IF NOT EXISTS idx_cover ON orders(customer_id, order_date, total_amount);

EXPLAIN QUERY PLAN
SELECT order_date, total_amount FROM orders WHERE customer_id = 3;
-- → SEARCH orders USING COVERING INDEX idx_cover (customer_id=?)
```

| Database | How it shows up | Syntax to add non-key columns |
|----------|-----------------|------------------------------|
| PostgreSQL | `Index Only Scan` | `CREATE INDEX ... ON t(a) INCLUDE (b, c);` |
| SQL Server | no Key Lookup in plan | `INCLUDE (b, c)` |
| MySQL | `Extra: Using index` | just add the columns to the key |
| SQLite | `USING COVERING INDEX` | just add the columns to the key |

<div class="callout-tip">

**Applying this** — Covering indexes are the #1 trick for hot read endpoints (dashboards, "My Orders" pages). But `SELECT *` kills them instantly — the index can't cover every column. Selecting only the columns you need isn't just style; it unlocks index-only scans.

</div>

---

## 7. Clustered vs Non-Clustered

| | Clustered index | Non-clustered (secondary) index |
|--|----------------|------------------------------|
| What's in the leaf | **The actual row data** | Key + pointer to the row |
| How many per table | **One** (data can only be physically sorted one way) | Many |
| MySQL InnoDB | The primary key **is** the clustered index | Leaf stores the **primary key value**, so a lookup = secondary index → PK index |
| SQL Server | Chosen explicitly (defaults to PK) | Leaf stores clustering key or RID |
| PostgreSQL | **No true clustered index.** Table is a heap; `CLUSTER` command sorts once but isn't maintained | All indexes point to heap tuple locations (ctid) |
| SQLite | `INTEGER PRIMARY KEY` = the rowid B-tree (clustered-like) | Point to rowid |

<div class="callout-scenario">

**Scenario**: A MySQL team uses random UUIDv4 as the primary key on a 500M-row `orders` table, and insert throughput keeps degrading. **Answer**: In InnoDB the PK is the clustered index, so random UUIDs insert into random pages → page splits, fragmentation, and a cold buffer pool. Also every secondary index stores the 16-byte PK. Fix: use a time-ordered ID (auto-increment `BIGINT`, UUIDv7, or ULID) so inserts append to the right edge of the B-tree.

</div>

---

## 8. When Indexes Are Ignored (Sargability)

A predicate is **sargable** ("Search ARGument ABLE") if the database can use an index seek for it. The usual rule: **don't wrap the indexed column in anything**.

| ❌ Non-sargable | ✅ Sargable rewrite |
|----------------|--------------------|
| `WHERE LOWER(email) = 'a@b.com'` | Store normalized, or create an expression index: `CREATE INDEX ON customers(LOWER(email))` |
| `WHERE date(order_date) = '2026-11-07'` | `WHERE order_date >= '2026-11-07' AND order_date < '2026-11-08'` |
| `WHERE total_amount * 1.18 > 5000` | `WHERE total_amount > 5000 / 1.18` |
| `WHERE last_name LIKE '%sharma'` | Leading wildcard can't seek — use full-text / trigram (`pg_trgm`) index |
| `WHERE CAST(product_id AS TEXT) = '12'` | Compare with the correct type: `WHERE product_id = 12` |
| `WHERE a = 1 OR b = 2` (separate indexes) | Often fine in PG (BitmapOr); otherwise `UNION ALL` of two indexed queries |

The other SQL tutorials write `date(order_date) = '2026-11-07'` because it reads well on a 117-row table. On a real orders table, write the range.

<div class="callout-warn">

**The silent type-mismatch trap (Java + JPA)**: an indexed `VARCHAR` column compared against a numeric bind parameter, or a MySQL column with a different collation than the parameter, forces an implicit cast on the **column** side → full scan. It looks identical in the code review. Always check `EXPLAIN` of the actual SQL Hibernate generates (`spring.jpa.show-sql=true` or p6spy).

</div>

Other reasons the planner skips an index:

- **Low selectivity**: the filter matches a large fraction of the table; seq scan is cheaper.
- **Stale statistics**: planner thinks the table is small. Run `ANALYZE` (PostgreSQL) / `ANALYZE TABLE` (MySQL).
- **Leftmost prefix not satisfied** in a composite index.

---

## 9. The Cost of Indexes — Writes, Storage, Locks

Every index is a separate B-tree the database must update on `INSERT`, on `DELETE`, and on `UPDATE` of an indexed column.

| Cost | Impact |
|------|--------|
| Write amplification | 1 insert into a table with 6 indexes = 7 B-tree writes + WAL for each |
| Storage & memory | Indexes compete with table data for buffer cache |
| Lock / build time | Plain `CREATE INDEX` in PostgreSQL blocks writes for the duration |
| Planner confusion | Many similar indexes = more plans to evaluate, occasionally wrong picks |

<div class="callout-tip">

**Applying this** — In production PostgreSQL, always create indexes with `CREATE INDEX CONCURRENTLY` (doesn't block writes; can't run inside a transaction, so in Flyway put it in its own migration with transactions disabled). In MySQL 8, `ALTER TABLE ... ADD INDEX ..., ALGORITHM=INPLACE, LOCK=NONE`. And periodically find unused indexes: PostgreSQL `pg_stat_user_indexes WHERE idx_scan = 0`.

</div>

---

## 10. A Real Optimization Walkthrough

**Symptom**: The "Top products this month" admin report takes 9 seconds on the production database.

```sql
SELECT p.product_id, p.name,
       SUM(oi.quantity)                 AS units,
       SUM(oi.quantity * oi.unit_price) AS revenue
FROM orders o
JOIN order_items oi ON oi.order_id   = o.order_id
JOIN products    p  ON p.product_id = oi.product_id
WHERE o.status = 'DELIVERED'
  AND substr(o.order_date, 1, 7) = '2026-10'
GROUP BY p.product_id, p.name
ORDER BY revenue DESC
LIMIT 10;
```

**Step 1 — Measure.** Put `EXPLAIN QUERY PLAN` in front of the query. The plan starts with `SCAN oi`: SQLite reads **every order line ever sold**, then looks up each line's order to check its status and month. Nothing lets it find October's delivered orders directly.

**Step 2 — Find the non-sargable predicate.** `substr(o.order_date, 1, 7)` wraps the column. Rewrite as a range:

```sql
-- not runnable: fragment of the WHERE clause above
WHERE o.status = 'DELIVERED'
  AND o.order_date >= '2026-10-01' AND o.order_date < '2026-11-01'
```

**Step 3 — Index the filter: equality, then range.** `status` is compared with `=`, `order_date` with a range:

```sql
CREATE INDEX IF NOT EXISTS idx_orders_status_date ON orders(status, order_date);
```

In SQLite, `order_id` is the rowid and sits in every index, so this index also covers the join column.

**Step 4 — Index the foreign key.** For each matching order, the database must find its lines. `order_items.order_id` is a foreign key, and foreign keys are **not** indexed automatically. Index it, and add the columns the report reads so the index covers them:

```sql
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id, product_id, quantity, unit_price);
```

**Step 5 — Check the last join.** `products.product_id` is the `INTEGER PRIMARY KEY` (the rowid B-tree). Nothing to do.

**Step 6 — Re-measure.** All in one block for the playground:

```sql
CREATE INDEX IF NOT EXISTS idx_orders_status_date ON orders(status, order_date);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id, product_id, quantity, unit_price);

EXPLAIN QUERY PLAN
SELECT p.product_id, p.name,
       SUM(oi.quantity)                 AS units,
       SUM(oi.quantity * oi.unit_price) AS revenue
FROM orders o
JOIN order_items oi ON oi.order_id   = o.order_id
JOIN products    p  ON p.product_id = oi.product_id
WHERE o.status = 'DELIVERED'
  AND o.order_date >= '2026-10-01' AND o.order_date < '2026-11-01'
GROUP BY p.product_id, p.name
ORDER BY revenue DESC
LIMIT 10;
```

The plan now reads `SEARCH o USING COVERING INDEX idx_orders_status_date (status=? AND order_date>? AND order_date<?)`, then `SEARCH oi USING COVERING INDEX idx_order_items_order (order_id=?)`. The two `USE TEMP B-TREE` lines for `GROUP BY` and `ORDER BY` remain, and that's fine: they now sort a handful of October rows, not the whole table. (Remove `EXPLAIN QUERY PLAN` to see the report: the Compact Soundbar leads October with ₹20,997.)

```mermaid
flowchart LR
    A[Slow query reported] --> B[EXPLAIN / EXPLAIN ANALYZE]
    B --> C{Full scan on big table?}
    C -- yes --> D[Check predicates are sargable]
    D --> E[Design index: equality → range → sort → covered cols]
    E --> F[CREATE INDEX CONCURRENTLY in staging]
    F --> G[Re-run EXPLAIN ANALYZE]
    G --> H{Faster & writes OK?}
    H -- yes --> I[Ship via migration]
    H -- no --> D
    C -- no --> J[Look at joins, row estimates, stats, N+1 in app]
```

<div class="callout-interview">

**Q: "A query was fast yesterday and slow today, nothing deployed. What do you check?"**

Plan changes first: stale statistics after a big data load (run `ANALYZE`), a parameter value with very different selectivity (plan caching / parameter sniffing), table bloat after mass deletes, or a lock held by a long-running transaction. I compare `EXPLAIN ANALYZE` now vs the known-good plan and check `pg_stat_activity` for blockers.

</div>

---

## 11. 🏋️ Practice Assignments

All of these run in the SQL Playground at the top of this page. Try each one before opening the answer.

### 🟢 Low — Build the reflexes

**L1.** Run `EXPLAIN QUERY PLAN SELECT * FROM orders WHERE coupon_code = 'DIWALI10';`. What access method do you see? Now add an index and re-run.

<details>
<summary>Show answer</summary>

Before: `SCAN orders` (full scan). Then:

```sql
CREATE INDEX IF NOT EXISTS idx_orders_coupon ON orders(coupon_code);
EXPLAIN QUERY PLAN SELECT * FROM orders WHERE coupon_code = 'DIWALI10';
```

After: `SEARCH orders USING INDEX idx_orders_coupon (coupon_code=?)`. Better still: 95 of the 117 orders have no coupon, so a partial index `ON orders(coupon_code) WHERE coupon_code IS NOT NULL` stores only the 22 orders that used one. SQLite and PostgreSQL both use it for `coupon_code = 'DIWALI10'`, because an equality match implies `IS NOT NULL`.

</details>

**L2.** Which of these can use an index on `customers(email)`? (a) `email = 'aarav.mehta@example.com'` (b) `email LIKE 'aarav%'` (c) `email LIKE '%example.com'` (d) `LOWER(email) = 'aarav.mehta@example.com'`

<details>
<summary>Show answer</summary>

(a) ✅ equality. (b) ✅ in principle: a prefix match can seek in a B-tree. In SQLite, only when the index's collation matches `LIKE`'s case rules: `LIKE` is case-insensitive, the index is case-sensitive, so the playground falls back to a scan. `GLOB 'aarav*'` is case-sensitive and seeks. In PostgreSQL with a non-C collation you need a `text_pattern_ops` index. (c) ❌ leading wildcard. (d) ❌ function on column — needs an expression index on `LOWER(email)`.

`email` is declared `UNIQUE`, so the index already exists. Compare the two plans:

```sql
EXPLAIN QUERY PLAN SELECT * FROM customers WHERE email LIKE 'aarav%';   -- SCAN customers
```

```sql
EXPLAIN QUERY PLAN SELECT * FROM customers WHERE email GLOB 'aarav*';   -- SEARCH ... (email>? AND email<?)
```

</details>

**L3.** `EXPLAIN QUERY PLAN SELECT * FROM products WHERE sku = 'HEADPHONE-NC-01';` already shows an index, though nobody created one. Why? And why does `customers.customer_id` never need an index?

<details>
<summary>Show answer</summary>

`sku` is declared `UNIQUE`, and a database enforces uniqueness with an index, so SQLite created `sqlite_autoindex_products_1` automatically. `customer_id` is declared `INTEGER PRIMARY KEY`, which in SQLite is the rowid: the table itself is a B-tree keyed on it (`SEARCH customers USING INTEGER PRIMARY KEY`). In every major database, primary keys and `UNIQUE` constraints get an index automatically. Foreign keys do **not** (except in MySQL InnoDB): `order_items.order_id` had no index until section 10.

</details>

### 🟡 Medium — Design decisions

**M1.** The product page shows a product's 5-star reviews, newest first. Design **one** index that makes this seek *and* avoid a sort step:

```sql
SELECT review_id, reviewed_on FROM reviews
WHERE product_id = 2 AND rating = 5
ORDER BY reviewed_on DESC;
```

<details>
<summary>Show answer</summary>

Equality columns first, then the sort column; the selected columns are then all in the index:

```sql
CREATE INDEX IF NOT EXISTS idx_reviews_product_rating_date ON reviews(product_id, rating, reviewed_on);
EXPLAIN QUERY PLAN
SELECT review_id, reviewed_on FROM reviews
WHERE product_id = 2 AND rating = 5
ORDER BY reviewed_on DESC;
```

Before: `SCAN reviews` plus `USE TEMP B-TREE FOR ORDER BY`. After: `SEARCH reviews USING COVERING INDEX idx_reviews_product_rating_date (product_id=? AND rating=?)` and **no** temp B-tree. (`review_id` is the rowid, already present in every SQLite index, so it's covered without listing it.)

</details>

**M2.** Rewrite this to be sargable and add a suitable index:

```sql
SELECT * FROM orders WHERE substr(order_date, 1, 10) = '2026-11-07';
```

<details>
<summary>Show answer</summary>

```sql
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(order_date);

SELECT * FROM orders
WHERE order_date >= '2026-11-07' AND order_date < '2026-11-08';
```

Both versions return the 22 sale-night orders, but only the range compares the raw column, so the B-tree can seek to the first matching key and walk the linked leaves (`SEARCH orders USING INDEX ... (order_date>? AND order_date<?)`). This works because ISO-8601 strings sort chronologically. `date(order_date) = '2026-11-07'` would scan, just like `substr`.

</details>

**M3.** You have indexes `(customer_id)` and `(customer_id, order_date)`. Is one redundant?

<details>
<summary>Show answer</summary>

Yes — `(customer_id)` is a leftmost prefix of `(customer_id, order_date)`, so the composite serves every query the single-column one does (slightly larger to scan, but negligible). Drop `(customer_id)` to save write cost. Exception: if the single-column index is `UNIQUE` it enforces a constraint and must stay. If you worked through this page in the playground, `idx_orders_customer` from section 3 is now redundant too: `idx_good` and `idx_cover` both start with `customer_id`.

</details>

### 🔴 High — Think like a senior

**H1.** ShopNorth's `orders` table (PostgreSQL) has grown to 400M rows and needs a new index on `(customer_id, status)`. Orders arrive 24x7, peaking at 150 orders/s on sale nights. Write the migration plan.

<details>
<summary>Show answer</summary>

1. Verify the need with `EXPLAIN (ANALYZE, BUFFERS)` against a production-sized replica.
2. Migration using `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_customer_status ON orders(customer_id, status);` in its own Flyway migration with transactions disabled (`executeInTransaction=false` in the migration's `.conf`).
3. Run off-peak, and never in the days before a sale; watch replication lag, IO, and `pg_stat_progress_create_index`.
4. If it fails midway it leaves an `INVALID` index — detect via `pg_index.indisvalid = false`, `DROP INDEX CONCURRENTLY`, retry.
5. After deploy: confirm usage via `pg_stat_user_indexes.idx_scan` and p99 latency; remove any index it makes redundant (an existing `(customer_id)` index, for example).

</details>

**H2.** The search box runs `WHERE name LIKE '%term%'` over 5M products and must return in < 100 ms. B-trees can't help. What are your options and trade-offs?

<details>
<summary>Show answer</summary>

- **PostgreSQL `pg_trgm` + GIN index** (`CREATE INDEX ... USING GIN (name gin_trgm_ops)`): supports `LIKE '%x%'` and `ILIKE`, stays in the DB, transactional. Cost: large index, slower writes. Good first choice.
- **Full-text search** (`tsvector` + GIN): matches words, not substrings, with stemming and ranking. A good fit for product names and descriptions ("kettles" finds "Electric Kettle").
- **Elasticsearch/OpenSearch**: best relevance, fuzziness, typo tolerance, and facets (brand, price band), which is why most shops end up here; the cost is another system to run and eventual consistency (sync via CDC/Kafka).
- **Product change**: prefix search only (`LIKE 'term%'`) works with a normal B-tree — often the cheapest "optimization" is asking whether infix search is truly needed.

</details>

---

## 12. 🛠️ Mini Project — Slow Query Detective

**Goal**: Take a deliberately slow Spring Boot + PostgreSQL endpoint, prove *why* it's slow, fix it with indexes, and show before/after numbers. Doable in 2-3 evenings; great story for "tell me about a performance issue you fixed".

**Setup (Docker)**

```bash
docker run -d --name pg-idx -e POSTGRES_PASSWORD=pass -p 5432:5432 postgres:16
```

```sql
-- postgres
CREATE TABLE orders (
  id          BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL,
  status      VARCHAR(20) NOT NULL,
  created_at  TIMESTAMP NOT NULL,
  amount      NUMERIC(10,2) NOT NULL
);

INSERT INTO orders (customer_id, status, created_at, amount)
SELECT (random() * 100000)::bigint,
       (ARRAY['PENDING_PAYMENT','PAID','SHIPPED','DELIVERED','CANCELLED'])[1 + floor(random() * 5)::int],
       now() - (random() * interval '365 days'),
       round((random() * 5000)::numeric, 2)
FROM generate_series(1, 5000000);
ANALYZE orders;
```

**Tasks**

1. Build `GET /customers/{id}/orders?status=PAID&page=0` with Spring Data JPA, sorted by `created_at DESC`, page size 20.
2. Measure: `EXPLAIN (ANALYZE, BUFFERS)` of the generated SQL, and p50/p95 latency with a simple load test (`hey` or `k6`, 200 requests).
3. Add the right composite index (`customer_id, status, created_at DESC`), re-measure. Then try making it covering with `INCLUDE (amount)` and a DTO projection instead of the entity.
4. Add a second endpoint: `GET /reports/daily-revenue?from=&to=`. Write it first with `DATE(created_at) = ...` style filtering, then fix sargability.
5. Write a `README` table: query, plan before/after, latency before/after, index size (`pg_relation_size`), insert throughput impact.

**Acceptance criteria**

- Page endpoint < 10 ms p95 on 5M rows.
- You can explain every line in the final `EXPLAIN ANALYZE` output.
- Index creation is in a Flyway migration using `CONCURRENTLY`.

**Stretch**: add `pg_stat_statements`, find the top 3 queries by `total_exec_time`, and write a one-paragraph "tuning report" as you would for your team.

---

## 🎯 Interview Corner

<div class="callout-interview">

**Q: "How does a database index work, and why doesn't every column have one?"**

Most relational databases use a B+tree: a balanced, high fan-out tree whose sorted leaves hold the indexed key plus a pointer to the row, so lookups cost `O(log n)` — three or four page reads even for hundreds of millions of rows — and range scans walk the linked leaves. Indexes aren't free: every insert, delete, and update of an indexed column must also update every index, they consume disk and buffer cache, and building them can lock the table. On a write-heavy table like an event log, six indexes can cut insert throughput dramatically. So I index for the queries that actually run, verified with `EXPLAIN`, and remove indexes with zero scans in `pg_stat_user_indexes`.

**Follow-up trap**: "So should I index a boolean column?" → Usually not on its own — the selectivity is too low and the planner will prefer a seq scan. If the query targets the rare value, use a partial index like `WHERE is_active = false`.

</div>

<div class="callout-interview">

**Q: "Composite index on (a, b) vs two separate indexes on a and b — which is better?"**

For a query filtering on both `a = ? AND b = ?`, the composite index wins: one seek straight to the matching entries. Two separate indexes force the database to either pick one and filter the rest, or build bitmaps from both and intersect them (PostgreSQL's BitmapAnd), which is more work. Separate indexes are more flexible if queries filter on `b` alone, since the composite only helps queries that include its leftmost column. My rule is to design indexes around the hottest query shapes: equality columns first, range next, sort column last.

**Follow-up trap**: "Which column goes first, the more selective one?" → Selectivity matters less than query shape. The column that is *always* filtered with equality goes first; a column used with a range must come after the equality columns, or the columns after it can't be used for seeking.

</div>

<div class="callout-interview">

**Q: "Your API endpoint got slow after the table crossed 20 million rows. Walk me through debugging it."**

First I confirm it's the database, using APM traces or Hibernate SQL logging, and rule out N+1 queries in the application layer. Then I take the exact SQL with real bind values and run `EXPLAIN (ANALYZE, BUFFERS)` on a replica. I look for sequential scans with a huge "Rows Removed by Filter", sorts spilling to disk, nested loops with bad row estimates, and non-sargable predicates like functions on columns. I fix it with the right composite or covering index, created `CONCURRENTLY`, or with a query rewrite, and re-measure. If it's pagination with a big `OFFSET`, I switch to keyset pagination (`WHERE created_at < :lastSeen ORDER BY created_at DESC LIMIT 20`).

</div>

<div class="callout-interview">

**Q: "What's a covering index and when would you use one?"**

A covering index contains every column a query needs — filter, sort, and selected columns — so the database answers from the index alone without visiting the table: an Index Only Scan in PostgreSQL or "Using index" in MySQL. That removes the random I/O of fetching rows, which is often the dominant cost. I use them for hot, narrow read paths like "last 20 orders for a customer" with a DTO projection. PostgreSQL's `INCLUDE` clause adds payload columns without making them part of the sort key. The trade-off is a wider index and more write cost, and `SELECT *` defeats it entirely.

**Follow-up trap**: "Index Only Scan but it's still reading the heap — why?" → PostgreSQL must check the visibility map; pages changed since the last `VACUUM` still need a heap visit. Vacuum health affects index-only scans.

</div>

---

## Quick Reference

| Concept | One-Liner |
|---------|-----------|
| B+tree | Balanced, sorted, linked leaves → `O(log n)` seeks + cheap ranges |
| EXPLAIN | Always measure; `Seq Scan` + huge rows-removed = missing index |
| Leftmost prefix | `(a,b,c)` serves `a`, `a,b`, `a,b,c` — not `b` alone |
| Column order | Equality → range → sort → covered |
| Covering index | All needed columns in index → no table visit |
| Clustered | Table rows stored in index order; one per table; InnoDB PK |
| Sargable | Never wrap the indexed column in a function or cast |
| Partial index | Index only the rows you query (`WHERE status = 'PENDING_PAYMENT'`) |
| Foreign keys | Not indexed automatically (except InnoDB): index the ones you join on |
| Cost | Every index slows writes; drop unused ones |
| Prod DDL | `CREATE INDEX CONCURRENTLY` (PG), `LOCK=NONE` (MySQL) |

---

## Related Topics

- `sql-joins` — join algorithms depend on indexes on join keys
- `sql-window-functions` — `PARTITION BY` / `ORDER BY` can use indexes too
- `database-decisions` — when relational indexing isn't enough

> **An index is a promise about how you'll read the data. Make that promise only for queries you've measured — every promise has a price on every write.**

---

<!-- journey-link:start -->

<div class="callout-journey">

🛒 **ShopNorth Journey** — Every index in ShopNorth's order and inventory databases exists for a named query — including partial indexes for pending orders and expiring holds.

**Continue the story:** [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql) · **New here?** [Start the journey](/tutorials/journey-start)

</div>

<!-- journey-link:end -->
