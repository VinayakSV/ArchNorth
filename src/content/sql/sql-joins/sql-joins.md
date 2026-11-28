# SQL Joins — INNER, LEFT, RIGHT, FULL, CROSS, Self

<!-- sdlc-stage:start -->
<div class="sdlc-stage">

📍 **SDLC stage: Design — data model** · ShopNorth uses this in [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql)

</div>
<!-- sdlc-stage:end -->

> **Use the SQL Playground above** — all queries run against ShopNorth's database (products, customers, orders, order items, reviews). Joins are the foundation of relational databases. Master them here.

---

## Table of Contents

1. [Why Joins Exist](#1-why-joins-exist)
2. [The Join Mental Model](#2-join-mental-model)
3. [INNER JOIN — Only Matching Rows](#3-inner-join)
4. [LEFT JOIN — Preserve Left Side](#4-left-join)
5. [RIGHT JOIN — Preserve Right Side](#5-right-join)
6. [FULL OUTER JOIN — Preserve Both Sides](#6-full-outer-join)
7. [CROSS JOIN — Every Combination](#7-cross-join)
8. [SELF JOIN — Table Joins Itself](#8-self-join)
9. [Multi-Table Joins — Three or More Tables](#9-multi-table-joins)
10. [JOIN vs Subquery — When to Use Which](#10-join-vs-subquery)
11. [Performance — How Joins Execute](#11-performance)
12. [Common Mistakes](#12-common-mistakes)

---

## 1. Why Joins Exist

Relational databases store data in **normalised** form — each fact in exactly one place. A customer's name is stored once in `customers`, not repeated in every order. A product's price is stored once in `products`; each order line stores only the `product_id` and the price actually paid.

To answer questions that span multiple tables, you need to **join** them back together.

```
Question: "Which customers bought the noise-cancelling headphones on sale night?"

Answer requires joining:
  order_items (has order_id + product_id)
    + orders     (has customer_id + order_date)
    + customers  (has the customer's name)
    + products   (has the product's name)
```

The fundamental idea: find rows in two tables where a column value matches (usually a foreign key → primary key relationship).

---

## 2. The Join Mental Model

Think of a join as a Venn diagram with rows instead of sets:

```
Table A (left)          Table B (right)
┌──────────────┐        ┌──────────────┐
│ A rows       │        │ B rows       │
│ not in B  ╔══════════════╗           │
│           ║ Matching  ║             │
│           ║  rows     ║             │
│           ╚══════════════╝           │
│              └──────────────┘        │
└──────────────┘

INNER JOIN  = Only the intersection (matching rows)
LEFT JOIN   = Left side + intersection (all A rows)
RIGHT JOIN  = Right side + intersection (all B rows)
FULL JOIN   = Everything from both sides
CROSS JOIN  = Every A row × every B row (no join condition)
```

The join condition (`ON table1.col = table2.col`) determines which rows "match".

---

## 3. INNER JOIN — Only Matching Rows

Returns rows where the join condition is TRUE in **both** tables. Rows without a match in either table are excluded.

### Basic syntax

```sql
SELECT o.order_id, o.order_date, o.status,
       c.first_name || ' ' || c.last_name AS customer
FROM orders o
INNER JOIN customers c ON c.customer_id = o.customer_id
ORDER BY o.order_date DESC;
```

`INNER` is optional — `JOIN` alone means `INNER JOIN`. Both are identical.

### The same table in two roles: a category and its parent

```sql
SELECT p.name            AS product,
       cat.name          AS category,
       parent.name       AS parent_category
FROM products p
JOIN categories cat         ON cat.category_id = p.category_id
LEFT JOIN categories parent ON parent.category_id = cat.parent_id
ORDER BY parent_category, category, product;
```

Note: `categories` is joined twice with different aliases (`cat`, `parent`). This is normal and necessary when the same table plays two different roles. `LEFT JOIN` keeps categories that have no parent.

### Add the brand

```sql
SELECT p.sku,
       p.name    AS product,
       b.name    AS brand,
       b.country AS brand_country,
       p.price,
       p.mrp
FROM products p
JOIN brands b ON b.brand_id = p.brand_id
ORDER BY b.name, p.price DESC;
```

### Full order-line details (6 tables joined)

```sql
SELECT o.order_id,
       c.first_name || ' ' || c.last_name AS customer,
       c.tier,
       p.name     AS product,
       b.name     AS brand,
       cat.name   AS category,
       i.quantity,
       i.unit_price,
       o.status   AS order_status
FROM order_items i
JOIN orders     o   ON o.order_id     = i.order_id
JOIN customers  c   ON c.customer_id  = o.customer_id
JOIN products   p   ON p.product_id   = i.product_id
JOIN brands     b   ON b.brand_id     = p.brand_id
JOIN categories cat ON cat.category_id = p.category_id
ORDER BY i.quantity * i.unit_price DESC
LIMIT 15;
```

<div class="callout-tip">

**Column naming collision**: when two tables have a column with the same name (here `products`, `brands`, and `categories` all have `name`), you MUST qualify them with the table alias: `p.name`, `b.name`, `cat.name`. Unqualified column names in a join cause an "ambiguous column" error.

</div>

---

## 4. LEFT JOIN — Preserve the Left Side

Returns all rows from the **left** table, plus matching rows from the right table. When there's no match in the right table, right-table columns are NULL.

```
LEFT TABLE     RIGHT TABLE     LEFT JOIN RESULT
──────────     ──────────      ────────────────────────────────────────
id  name       id  data        left.id  left.name  right.data
1   Alice      1   X           1        Alice      X
2   Bob        3   Y           2        Bob        NULL  ← no match
3   Carol                      3        Carol      Y
```

### Which products have never been ordered?

```sql
SELECT p.product_id,
       p.name,
       COUNT(i.order_item_id) AS times_ordered
FROM products p
LEFT JOIN order_items i ON i.product_id = p.product_id
GROUP BY p.product_id, p.name
ORDER BY times_ordered ASC;
-- The Robot Vacuum Cleaner and the BLDC Ceiling Fan appear with times_ordered = 0
-- (the LEFT JOIN gives NULL for i.order_item_id, and COUNT ignores NULLs)
```

### Find customers who have never placed an order

```sql
SELECT c.customer_id,
       c.first_name || ' ' || c.last_name AS customer,
       c.joined_on
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;
-- Returns 5 recent sign-ups: Meher Sethi, Rudra Mishra, Siya Verma, Laksh Chawla, Avni Hegde
```

This `LEFT JOIN ... WHERE right_table.key IS NULL` pattern — an **anti-join** — is a standard way to find "rows in A with no match in B". `NOT EXISTS` expresses the same thing and is often clearer (see `sql-subqueries-cte`).

### LEFT JOIN with filtering

```sql
-- CAREFUL: a WHERE clause on the right table turns a LEFT JOIN into an INNER JOIN.
-- This is a very common bug:

-- BUG: filters OUT customers without cash-on-delivery orders
SELECT c.first_name, o.order_id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.payment_method = 'COD';     -- ← This kills the LEFT JOIN!
-- 15 rows: customers without a COD order disappear, because o.payment_method is NULL for them

-- CORRECT: filter in the ON clause — keeps unmatched rows
SELECT c.first_name, o.order_id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
                  AND o.payment_method = 'COD';
-- Now every customer appears; order_id is NULL for those without COD orders
```

<div class="callout-warn">

**The most common LEFT JOIN bug**: putting a filter condition on the right table in the WHERE clause instead of the ON clause. The WHERE clause runs AFTER the join, treating NULLs (from unmatched rows) as not matching the condition, effectively converting the LEFT JOIN into an INNER JOIN.

</div>

---

## 5. RIGHT JOIN — Preserve the Right Side

`RIGHT JOIN` is the mirror of `LEFT JOIN` — it preserves all rows from the right table. It's rarely used in practice because you can always rewrite a RIGHT JOIN as a LEFT JOIN by swapping table order.

```sql
-- These two queries produce the same rows:

-- RIGHT JOIN: every category, with its products (categories without products get NULL)
SELECT cat.name AS category, p.name AS product
FROM products p
RIGHT JOIN categories cat ON cat.category_id = p.category_id
ORDER BY cat.name, p.name;

-- LEFT JOIN (preferred — reads left to right, "start from categories")
SELECT cat.name AS category, p.name AS product
FROM categories cat
LEFT JOIN products p ON p.category_id = cat.category_id
ORDER BY cat.name, p.name;
```

Most style guides recommend avoiding RIGHT JOIN — always restructure as LEFT JOIN for consistency. (SQLite has supported RIGHT and FULL joins since version 3.39, so both run in the playground.)

---

## 6. FULL OUTER JOIN — Preserve Both Sides

Returns all rows from both tables, with NULLs where there's no match on either side. Its classic use is **reconciliation**: comparing two lists that should agree.

The merchandising team planned four flash deals for the Diwali sale. Which planned deals actually sold that night, and what else sold that wasn't planned?

```sql
WITH planned (sku) AS (
    VALUES ('HEADPHONE-NC-01'), ('EARBUDS-TWS-02'), ('AIRFRYER-4L'), ('LED-BULB-6PK')
),
sold AS (
    SELECT DISTINCT p.sku
    FROM order_items i
    JOIN orders o   ON o.order_id = i.order_id
    JOIN products p ON p.product_id = i.product_id
    WHERE o.order_date >= '2026-11-07' AND o.order_date < '2026-11-08'
)
SELECT planned.sku AS planned_deal,
       sold.sku    AS actually_sold
FROM planned
FULL OUTER JOIN sold ON sold.sku = planned.sku
ORDER BY COALESCE(planned.sku, sold.sku);
-- AIRFRYER-4L | NULL            ← a planned deal that sold nothing
-- NULL        | BEDSHEET-KING   ← sold, but not a planned deal
-- EARBUDS-TWS-02 | EARBUDS-TWS-02 ← both
```

For databases without `FULL OUTER JOIN` (MySQL), combine a LEFT JOIN with the unmatched rows of the reverse LEFT JOIN using `UNION ALL`.

---

## 7. CROSS JOIN — Every Combination

Returns the Cartesian product: every row from the left table paired with every row from the right table. No join condition.

```sql
-- 12 categories × 4 payment methods = 48 rows
WITH payment_methods (method) AS (
    VALUES ('UPI'), ('CARD'), ('NETBANKING'), ('COD')
)
SELECT cat.name AS category, pm.method
FROM categories cat
CROSS JOIN payment_methods pm
ORDER BY cat.name, pm.method;
```

The practical use: **a complete report grid**. A plain `GROUP BY` only shows combinations that occurred; a CROSS JOIN builds every combination first, and a LEFT JOIN fills in the numbers, so missing combinations show as 0 instead of disappearing:

```sql
WITH payment_methods (method) AS (
    VALUES ('UPI'), ('CARD'), ('NETBANKING'), ('COD')
),
sales AS (
    SELECT p.category_id, o.payment_method, SUM(i.quantity * i.unit_price) AS revenue
    FROM order_items i
    JOIN orders o   ON o.order_id = i.order_id
    JOIN products p ON p.product_id = i.product_id
    GROUP BY p.category_id, o.payment_method
)
SELECT cat.name AS category, pm.method, COALESCE(s.revenue, 0) AS revenue
FROM categories cat
CROSS JOIN payment_methods pm
LEFT JOIN sales s ON s.category_id = cat.category_id AND s.payment_method = pm.method
ORDER BY cat.name, pm.method;
```

Accidental CROSS JOIN (old-style comma join syntax without a WHERE condition) is a common bug that can produce billions of rows.

---

## 8. SELF JOIN — A Table Joined to Itself

Used when rows in a table have a relationship to other rows in the same table (hierarchical data, pairs, etc.).

### Who referred whom

`customers.referred_by` points to another customer. To show the referrer's name, join `customers` to itself:

```sql
SELECT c.first_name || ' ' || c.last_name                       AS customer,
       COALESCE(r.first_name || ' ' || r.last_name, 'direct')   AS referred_by
FROM customers c
LEFT JOIN customers r ON r.customer_id = c.referred_by
ORDER BY c.customer_id;
-- Ishaan Rao | Aarav Mehta
-- Aarav Mehta | direct      ← LEFT JOIN keeps customers nobody referred
```

### Pairs of customers in the same city

```sql
SELECT c1.first_name || ' & ' || c2.first_name AS pair,
       c1.city
FROM customers c1
JOIN customers c2 ON c1.city = c2.city
                 AND c1.customer_id < c2.customer_id   -- each pair once, no (A, A)
ORDER BY c1.city, pair;
-- Customers with a NULL city never pair up: NULL = NULL is not TRUE
```

### A category and its parent (hierarchy)

```sql
SELECT c.name      AS category,
       parent.name AS parent
FROM categories c
LEFT JOIN categories parent ON parent.category_id = c.parent_id
ORDER BY c.category_id;
-- Top-level categories (Electronics, Home & Kitchen) have no parent → NULL
```

A self-join shows one level of the hierarchy. To walk the whole tree (Electronics → Audio → Headphones), use a recursive CTE — see `sql-subqueries-cte`.

---

## 9. Multi-Table Joins — Three or More Tables

Each additional JOIN adds another table to the result set. Logically they combine left to right, though the query planner may reorder them for efficiency.

### Sale-night headphone buyers

```sql
SELECT o.order_id,
       o.order_date,
       c.first_name || ' ' || c.last_name AS customer,
       c.city,
       i.quantity,
       i.unit_price          -- 5,999: the flash-deal price, not today's 7,999
FROM order_items i
JOIN orders    o ON o.order_id    = i.order_id
JOIN customers c ON c.customer_id = o.customer_id
JOIN products  p ON p.product_id  = i.product_id
WHERE p.sku = 'HEADPHONE-NC-01'
  AND o.order_date >= '2026-11-07' AND o.order_date < '2026-11-08'
ORDER BY o.order_date;
```

### Revenue by category and brand

```sql
SELECT cat.name                              AS category,
       b.name                                AS brand,
       COUNT(DISTINCT o.order_id)            AS orders,
       SUM(i.quantity)                       AS units,
       SUM(i.quantity * i.unit_price)        AS revenue
FROM order_items i
JOIN orders     o   ON o.order_id      = i.order_id
JOIN products   p   ON p.product_id    = i.product_id
JOIN brands     b   ON b.brand_id      = p.brand_id
JOIN categories cat ON cat.category_id = p.category_id
WHERE o.status NOT IN ('CANCELLED', 'REFUNDED')
GROUP BY cat.category_id, cat.name, b.brand_id, b.name
ORDER BY revenue DESC;
```

---

## 10. JOIN vs Subquery — When to Use Which

Both can often solve the same problem. The choice matters for readability and sometimes performance.

### Finding top spenders — JOIN approach

```sql
SELECT c.first_name, c.last_name, spend.total
FROM customers c
JOIN (
    SELECT customer_id, SUM(total_amount) AS total
    FROM orders
    WHERE status NOT IN ('CANCELLED', 'REFUNDED')
    GROUP BY customer_id
) AS spend ON spend.customer_id = c.customer_id
ORDER BY spend.total DESC
LIMIT 5;
```

### Similar question — WHERE + subquery approach

```sql
SELECT first_name, last_name
FROM customers
WHERE customer_id IN (
    SELECT customer_id
    FROM orders
    WHERE status NOT IN ('CANCELLED', 'REFUNDED')
    GROUP BY customer_id
    HAVING SUM(total_amount) > 30000
);
```

### When to prefer JOIN:
- When you need columns from both tables in the output
- When joining on a foreign key (the natural case)
- When performance matters for large datasets (JOIN can use merge/hash strategies)

### When to prefer subquery:
- When you only need existence (use EXISTS)
- When the derived table is used once and is clearer as a subquery
- For scalar values used as a filter

---

## 11. Performance — How Joins Execute

PostgreSQL chooses from three physical join strategies based on cost estimates:

```
┌─────────────────────────────────────────────────────────────────────┐
│  NESTED LOOP JOIN                                                   │
│  For each row in outer table, scan inner table                      │
│  Cost: O(n × m), or O(n × log m) with an index on the inner side    │
│  Best when: outer table is small, inner table has index on join key │
│  Example: 12 categories × scan all order lines for each → bad       │
│           12 categories × index lookup in order lines → good        │
├─────────────────────────────────────────────────────────────────────┤
│  HASH JOIN                                                          │
│  Build hash table from smaller table, probe with larger table       │
│  Cost: O(n + m) but requires memory                                 │
│  Best when: both tables are large, no index, memory available       │
│  Common for: joining two big tables without index on join key       │
├─────────────────────────────────────────────────────────────────────┤
│  MERGE JOIN                                                         │
│  Both tables sorted on join key, merged linearly                    │
│  Cost: O(n log n + m log m) for sorting, then O(n + m)              │
│  Best when: both tables already sorted/indexed on join key          │
│  Common for: joining two tables where both have B-tree indexes      │
└─────────────────────────────────────────────────────────────────────┘
```

### Key rules for join performance

```sql
-- postgres
-- 1. Index foreign key columns used in JOINs (PostgreSQL does NOT create them automatically):
CREATE INDEX idx_orders_customer       ON orders (customer_id);
CREATE INDEX idx_order_items_order     ON order_items (order_id);
CREATE INDEX idx_order_items_product   ON order_items (product_id);

-- 2. Check what strategy PostgreSQL chooses:
EXPLAIN ANALYZE
SELECT o.order_id, c.first_name
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
WHERE c.tier = 'platinum';

-- 3. Filter early — the planner usually pushes filters down, but writing them clearly helps readers:
SELECT c.first_name, o.total_amount
FROM (SELECT * FROM customers WHERE tier = 'platinum') AS c
JOIN orders o ON o.customer_id = c.customer_id;
```

---

## 12. Common Mistakes

### Mistake 1: Forgetting the join condition (accidental CROSS JOIN)

```sql
-- BUG: no join condition — every product paired with every customer!
SELECT p.name, c.first_name
FROM products p, customers c;
-- 28 products × 30 customers = 840 rows (all meaningless)

-- CORRECT: explicit JOINs with conditions
SELECT p.name, c.first_name
FROM order_items i
JOIN products  p ON p.product_id  = i.product_id
JOIN orders    o ON o.order_id    = i.order_id
JOIN customers c ON c.customer_id = o.customer_id;
```

### Mistake 2: WHERE filter on right table turns LEFT JOIN into INNER JOIN

```sql
-- BUG: converts LEFT JOIN to INNER JOIN
SELECT c.first_name, o.order_id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.payment_method = 'COD';  -- ← kills unmatched rows

-- CORRECT: filter in the ON clause
SELECT c.first_name, o.order_id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
                  AND o.payment_method = 'COD';
```

### Mistake 3: Ambiguous column names without table alias

```sql
-- not runnable: this one fails on purpose
-- BUG: the database can't tell which 'name' you mean
SELECT name, price
FROM products
JOIN brands ON brands.brand_id = products.brand_id;
-- ERROR: ambiguous column name: name (both tables have one)
```

```sql
-- CORRECT: qualify every column that exists in more than one table
SELECT p.name AS product, b.name AS brand, p.price
FROM products p
JOIN brands b ON b.brand_id = p.brand_id;
```

### Mistake 4: Joining on the wrong column

```sql
-- BUG: joining a customer's ID to an order's ID — returns wrong data with no error
SELECT c.first_name, o.total_amount
FROM customers c
JOIN orders o ON o.order_id = c.customer_id;   -- ← order_id, not customer_id!

-- CORRECT: always double-check the FK → PK direction
SELECT c.first_name, o.total_amount
FROM customers c
JOIN orders o ON o.customer_id = c.customer_id;
```

---

<!-- practice-pack -->

## 🏢 Real-World Scenarios

<div class="callout-scenario">

**Scenario**: A finance dashboard's revenue total is 75% higher than the accounting ledger. The query joins `orders` to `order_items` (to filter by category) and then sums `orders.total_amount`. **Decision**: Each order appears once per order line, so its total is summed once per line — "fan-out". In ShopNorth's data the correct total is ₹4,68,932.90 and the fanned-out one is ₹8,19,380.90. Sum at the right grain: either sum `quantity * unit_price` from the order lines, or aggregate each table separately before joining. Always sanity-check totals against a trusted source.

</div>

<div class="callout-scenario">

**Scenario**: A report of "all customers and their cash-on-delivery orders" silently drops customers who never used COD, and the sales team thinks the customer base shrank. **Decision**: The filter `o.payment_method = 'COD'` was in the `WHERE` clause after a `LEFT JOIN`, turning it into an inner join. Move right-table filters into the `ON` clause to keep unmatched left rows, and add a row-count check (the report should have exactly one row per customer).

</div>

## 🏋️ Practice Assignments

Run these in the **SQL Playground** above.

### 🟢 Low — Build the reflexes

**L1.** List each product with its brand name and its category name.

<details>
<summary>Show answer</summary>

```sql
SELECT p.name AS product, b.name AS brand, cat.name AS category
FROM products p
JOIN brands     b   ON b.brand_id      = p.brand_id
JOIN categories cat ON cat.category_id = p.category_id
ORDER BY category, product;
```

All three tables have a `name` column, so every one is qualified with its alias.

</details>

**L2.** Find customers who have never placed an order.

<details>
<summary>Show answer</summary>

```sql
SELECT c.customer_id, c.first_name, c.last_name, c.joined_on
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;
```

Five customers — all recent sign-ups. Equivalent and often clearer: `WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.customer_id)`.

</details>

**L3.** Show every category with the number of products directly in it, including categories with zero.

<details>
<summary>Show answer</summary>

```sql
SELECT cat.name, COUNT(p.product_id) AS products
FROM categories cat
LEFT JOIN products p ON p.category_id = cat.category_id
GROUP BY cat.category_id, cat.name
ORDER BY products DESC, cat.name;
```

`COUNT(p.product_id)` (not `COUNT(*)`) counts 0 for Electronics, Audio, and Home & Kitchen — parent categories whose products sit in their sub-categories — because the column is NULL on unmatched rows. `COUNT(*)` would wrongly report 1.

</details>

### 🟡 Medium — Apply it

**M1.** List all customers with the number of their **cash-on-delivery** orders, including customers with zero.

<details>
<summary>Show answer</summary>

```sql
SELECT c.first_name || ' ' || c.last_name AS customer,
       COUNT(o.order_id) AS cod_orders
FROM customers c
LEFT JOIN orders o
       ON o.customer_id = c.customer_id
      AND o.payment_method = 'COD'          -- filter in ON keeps customers with no match
GROUP BY c.customer_id, c.first_name, c.last_name
ORDER BY cod_orders DESC, customer;
```

30 rows, one per customer. With the filter in `WHERE` instead, you'd get only the 15 COD orders.

</details>

**M2.** Show every customer and the name of the customer who referred them, or `'direct'` if nobody did.

<details>
<summary>Show answer</summary>

```sql
SELECT c.first_name || ' ' || c.last_name                     AS customer,
       COALESCE(r.first_name || ' ' || r.last_name, 'direct') AS referred_by
FROM customers c
LEFT JOIN customers r ON r.customer_id = c.referred_by
ORDER BY c.customer_id;
```

A self-join: the same table in two roles. `LEFT JOIN` keeps the customers with `referred_by IS NULL`; an inner join would drop them.

</details>

**M3.** Revenue per brand from delivered orders, with the number of distinct customers who bought the brand.

<details>
<summary>Show answer</summary>

```sql
SELECT b.name,
       COUNT(DISTINCT o.customer_id)      AS customers,
       SUM(i.quantity * i.unit_price)     AS revenue
FROM order_items i
JOIN orders   o ON o.order_id   = i.order_id
JOIN products p ON p.product_id = i.product_id
JOIN brands   b ON b.brand_id   = p.brand_id
WHERE o.status = 'DELIVERED'
GROUP BY b.brand_id, b.name
ORDER BY revenue DESC;
```

Aurora Audio leads. `COUNT(DISTINCT ...)` matters: a customer who bought three Aurora products counts once.

</details>

### 🔴 High — Think like a senior

**H1.** Produce, per product, the units sold and the average review rating — without fan-out inflating either number.

<details>
<summary>Show answer</summary>

Aggregate each child table **separately at the product grain**, then join the aggregates:

```sql
WITH sales AS (
  SELECT product_id, SUM(quantity) AS units
  FROM order_items
  GROUP BY product_id
),
ratings AS (
  SELECT product_id, ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS reviews
  FROM reviews
  GROUP BY product_id
)
SELECT p.name,
       COALESCE(s.units, 0)   AS units_sold,
       r.avg_rating,
       COALESCE(r.reviews, 0) AS reviews
FROM products p
LEFT JOIN sales   s ON s.product_id = p.product_id
LEFT JOIN ratings r ON r.product_id = p.product_id
ORDER BY units_sold DESC;
```

Joining `order_items` and `reviews` directly to `products` creates order lines × reviews rows per product: the Electric Kettle has 20 units sold and 5 reviews, and the naive join reports 100 units. "Aggregate before join" is the standard fix for fan-out.

</details>

**H2.** A 6-table join report takes 40 seconds in PostgreSQL. Walk through how you'd optimize it.

<details>
<summary>Show answer</summary>

(1) `EXPLAIN (ANALYZE, BUFFERS)`: find the most expensive node, large sequential scans, and bad row estimates (estimated 10 rows, actual 2M → wrong join algorithm). (2) Ensure indexes exist on **foreign keys used in joins** (PostgreSQL doesn't create them automatically) and on selective filter columns. (3) Filter early: push date and status filters to the largest table; aggregate before joining when possible (fan-out). (4) Update statistics (`ANALYZE`) if estimates are off; consider extended statistics for correlated columns. (5) Select only needed columns (enables index-only scans). (6) If it's a recurring dashboard over large history, precompute with a materialized view or a summary table refreshed incrementally. Re-measure after each change.

</details>

## 🛠️ Mini Project — Customer 360 View

**Goal**: Build one query-backed "customer profile" combining 5+ tables correctly. 1 evening.

**Build**

1. In the playground: one row per customer with total spend (excluding cancelled orders), number of orders, favourite category (most units bought), last order date, the brand they spent most on, cancellation count, and reviews written — customers with no orders must still appear with zeros or NULLs.
2. Use CTEs to aggregate each metric at the customer grain, then join them to `customers` with `LEFT JOIN`s (no fan-out).
3. Verify: the row count equals the customer count (30), and total spend across all rows equals `SELECT SUM(total_amount) FROM orders WHERE status <> 'CANCELLED'`.
4. Port to PostgreSQL, add the indexes it needs, and compare `EXPLAIN` plans before and after.

**Acceptance criteria**: the two verification checks pass, and a README documents the grain of each CTE.

---

## 🎯 Interview Corner

<div class="callout-interview">

**Q: "What is the difference between INNER JOIN and LEFT JOIN?"**

INNER JOIN returns only rows where the join condition is TRUE in both tables. If a row in the left table has no matching row in the right table, it's excluded. LEFT JOIN preserves every row from the left table regardless of whether there's a match — unmatched rows get NULLs for the right table's columns. The practical difference: INNER JOIN for 'give me rows that exist in both tables', LEFT JOIN for 'give me all rows from the left table and add data from the right where available — or NULL where not'. The LEFT JOIN pattern is also essential for finding rows with no match: LEFT JOIN ... WHERE right_table.id IS NULL.

</div>

<div class="callout-interview">

**Q: "How would you find customers who have no orders?"**

There are three ways. First, LEFT JOIN with an IS NULL filter: join customers to orders with a LEFT JOIN, then filter WHERE orders.order_id IS NULL — this returns customers with no matching order. Second, NOT EXISTS with a correlated subquery: WHERE NOT EXISTS (SELECT 1 FROM orders WHERE customer_id = customers.customer_id) — clearly expresses intent. Third, NOT IN: WHERE customer_id NOT IN (SELECT customer_id FROM orders) — works but is risky if the subquery can return NULLs, which makes NOT IN return zero rows. I'd use NOT EXISTS in production code because it's safe with NULLs, expresses intent clearly, and the planner usually executes it as the same anti-join as the LEFT JOIN version.

</div>

<div class="callout-interview">

**Q: "Explain a situation where you need to join a table to itself."**

The canonical cases are hierarchical data and relationships between rows of the same kind. For hierarchical data — employees and their managers, categories and their parent categories — the table has a self-referencing foreign key, like categories.parent_id referencing categories.category_id. To show each category alongside its parent's name, you join categories as 'c' to categories as 'parent' on c.parent_id = parent.category_id, with a LEFT JOIN so top-level categories survive. Referrals work the same way: customers.referred_by points to another customer. For symmetric relationships, like pairs of customers in the same city, you join the table to itself with different aliases and add a condition like c1.id < c2.id to avoid returning both (A, B) and (B, A).

</div>

<div class="callout-interview">

**Q: "Why does adding a WHERE clause on the right table's column sometimes turn a LEFT JOIN into an INNER JOIN?"**

A LEFT JOIN produces NULLs for all right-table columns when there's no match. The WHERE clause runs after the join. So if you write LEFT JOIN orders o ON ... WHERE o.payment_method = 'COD', customers with no COD orders get NULL for o.payment_method. NULL = 'COD' is NULL (unknown), not TRUE. Since WHERE only passes rows where the condition is TRUE, these customers are excluded — exactly the behaviour of an INNER JOIN. The fix is to move the filter into the ON clause: LEFT JOIN orders o ON o.customer_id = c.customer_id AND o.payment_method = 'COD'. Now the filter is part of the join condition, not a post-join filter, so unmatched customers survive with NULLs.

</div>

<div class="callout-interview">

**Q: "What are the three physical join algorithms PostgreSQL uses?"**

Nested Loop, Hash Join, and Merge Join. Nested Loop: for each row in the outer table, look up matches in the inner table — efficient when the outer table is small and the inner has an index on the join key, O(n × log m) with an index. Hash Join: build a hash table from the smaller input in memory, then probe it with the larger one — O(n + m) but needs memory for the hash. Best for large tables without useful indexes. Merge Join: both inputs sorted on the join key (or read in order from indexes), then merged linearly — O(n + m) after sorting. The planner chooses based on table statistics, available indexes, memory settings, and estimated row counts from ANALYZE. You can see the choice with EXPLAIN.

</div>

---

## Your Practice Checklist

- [ ] Write a 3-table JOIN: order_items + orders + products — show order ID, product name, quantity
- [ ] Use LEFT JOIN to list every category with its product count (including categories with 0)
- [ ] Find customers with no orders — using the LEFT JOIN + IS NULL pattern
- [ ] Write a self-join on customers to show who referred whom
- [ ] Join order_items, orders, customers, products, brands, and categories in one query
- [ ] Reproduce the LEFT JOIN bug (WHERE clause on the right table) and fix it with the ON clause
- [ ] Reproduce the fan-out bug (summing order totals after joining order lines) and fix it
- [ ] Use EXPLAIN ANALYZE in PostgreSQL to see which join strategy is chosen

## Related Topics

- `sql-basics` — SELECT, WHERE, ORDER BY foundations
- `sql-aggregates` — GROUP BY on joined tables
- `sql-subqueries-cte` — Subqueries as alternatives to joins
- `sql-indexing` — Indexes that make joins fast

---

<!-- journey-link:start -->

<div class="callout-journey">

🛒 **ShopNorth Journey** — ShopNorth's top-products report joins order items with orders to count only paid sales, and aggregates before joining so totals never fan out.

**Continue the story:** [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql) · **New here?** [Start the journey](/tutorials/journey-start)

</div>

<!-- journey-link:end -->
