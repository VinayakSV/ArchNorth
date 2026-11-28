# SQL Subqueries & CTEs — WITH, EXISTS, Recursive

<!-- sdlc-stage:start -->
<div class="sdlc-stage">

📍 **SDLC stage: Design — data model** · ShopNorth uses this in [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql)

</div>
<!-- sdlc-stage:end -->

> **Use the SQL Playground above** — every query runs live against ShopNorth's database (products, categories, customers, orders, order items, reviews). Subqueries and CTEs are the tools that turn SQL from "retrieve data" into "solve problems."

---

## Table of Contents

1. [What a Subquery Is](#1-what-is-a-subquery)
2. [Scalar Subqueries](#2-scalar-subqueries)
3. [Row and Table Subqueries](#3-row-table-subqueries)
4. [Correlated Subqueries](#4-correlated-subqueries)
5. [EXISTS and NOT EXISTS](#5-exists-not-exists)
6. [IN vs EXISTS vs JOIN — When to Use Which](#6-in-vs-exists-vs-join)
7. [Common Table Expressions — WITH](#7-cte-with)
8. [Recursive CTEs — Hierarchical Data](#8-recursive-cte)
9. [CTE vs Subquery vs Temp Table](#9-cte-vs-subquery-vs-temp)
10. [Lateral Joins (PostgreSQL)](#10-lateral-joins)
11. [Interview Questions](#11-interview-questions)

---

## 1. What a Subquery Is

A subquery is a `SELECT` statement nested inside another SQL statement. Think of it as running first: the outer query then uses its result.

```sql
-- Customers who placed at least one order bigger than the average order
SELECT first_name, last_name, tier
FROM customers
WHERE customer_id IN (
    SELECT customer_id              -- ← inner query (subquery)
    FROM orders
    WHERE status <> 'CANCELLED'
      AND total_amount > (
          SELECT AVG(total_amount)  -- ← doubly nested subquery (₹4,186.90)
          FROM orders
          WHERE status <> 'CANCELLED'
      )
)
ORDER BY tier, last_name;
-- 21 of the 25 customers who have ordered
```

Subqueries can appear in:
- `WHERE` clause (most common)
- `FROM` clause (as a derived table)
- `SELECT` clause (scalar subqueries)
- `HAVING` clause
- `JOIN` condition

---

## 2. Scalar Subqueries

A **scalar subquery** returns exactly one row and one column — a single value. It can appear anywhere a value can appear.

```sql
-- Each product's price vs the catalog average (₹4,474)
SELECT sku, name, price,
       (SELECT ROUND(AVG(price)) FROM products)         AS catalog_avg,
       price - (SELECT ROUND(AVG(price)) FROM products) AS vs_avg
FROM products
ORDER BY vs_avg DESC;
```

```sql
-- Each customer's total spend vs the average customer's spend
SELECT
    c.first_name || ' ' || c.last_name AS customer,
    c.tier,
    SUM(o.total_amount)                AS total_spent,
    (SELECT ROUND(AVG(customer_total))
     FROM (SELECT SUM(total_amount) AS customer_total
           FROM orders
           WHERE status <> 'CANCELLED'
           GROUP BY customer_id) AS t) AS avg_customer_spend
FROM customers c
JOIN orders o ON o.customer_id = c.customer_id
WHERE o.status <> 'CANCELLED'
GROUP BY c.customer_id, c.first_name, c.last_name, c.tier
ORDER BY total_spent DESC
LIMIT 10;
-- The average buyer has spent ₹18,757; Dhruv Malhotra (platinum) leads with ₹45,128.90
```

<div class="callout-warn">

**A scalar subquery that returns more than one row**: PostgreSQL raises "ERROR: more than one row returned by a subquery used as an expression." SQLite does not: it silently uses the first row, so the bug goes unnoticed. Make sure a scalar subquery can only ever return one row: use an aggregate, filter on a primary key, or use `ORDER BY ... LIMIT 1`.

</div>

```sql
-- Headphones (category 3) has three products. SQLite quietly picks one of them;
-- PostgreSQL would stop with the error above.
SELECT (SELECT name FROM products WHERE category_id = 3) AS which_headphones;
```

---

## 3. Row and Table Subqueries (Derived Tables)

A subquery in the FROM clause creates a **derived table** (also called an inline view). The outer query treats its result as a temporary table.

```sql
-- Top 5 customers by spend, with their tier
SELECT c.first_name || ' ' || c.last_name AS customer,
       c.tier,
       top_spenders.total_spent,
       top_spenders.orders
FROM (
    SELECT customer_id, SUM(total_amount) AS total_spent, COUNT(*) AS orders
    FROM orders
    WHERE status <> 'CANCELLED'
    GROUP BY customer_id
    ORDER BY total_spent DESC
    LIMIT 5
) AS top_spenders                    -- ← derived table: give it an alias (MySQL and PostgreSQL before v16 require one)
JOIN customers c ON c.customer_id = top_spenders.customer_id
ORDER BY top_spenders.total_spent DESC;
```

```sql
-- Average order value and items per order, by payment method
SELECT o.payment_method,
       COUNT(*)                   AS orders,
       ROUND(AVG(o.total_amount)) AS avg_order_value,
       ROUND(AVG(lines.items), 2) AS avg_items_per_order
FROM orders o
JOIN (
    SELECT order_id, SUM(quantity) AS items   -- one row per order...
    FROM order_items
    GROUP BY order_id
) AS lines ON lines.order_id = o.order_id     -- ...so the join can't multiply orders
WHERE o.status <> 'CANCELLED'
GROUP BY o.payment_method
ORDER BY avg_order_value DESC;
```

The derived table collapses `order_items` to one row per order *before* the join. Joining the raw line items instead would repeat each order once per line and inflate `COUNT(*)` and `AVG(total_amount)`: the fan-out trap from the [Joins tutorial](/tutorials/sql-joins).

---

## 4. Correlated Subqueries

A **correlated subquery** references a column from the outer query, so logically it runs again for every outer row. That makes it easy to write and, on large tables, easy to make slow.

```sql
-- Each customer's biggest order
SELECT
    c.first_name || ' ' || c.last_name AS customer,
    c.tier,
    (SELECT MAX(o.total_amount)
     FROM orders o
     WHERE o.customer_id = c.customer_id   -- ← references the outer query's c
       AND o.status <> 'CANCELLED')        AS biggest_order
FROM customers c
ORDER BY biggest_order DESC NULLS LAST;
-- The 5 customers who never ordered get NULL and sort last
```

```sql
-- Products priced above their own category's average
SELECT p.name, cat.name AS category, p.price
FROM products p
JOIN categories cat ON cat.category_id = p.category_id
WHERE p.price > (
    SELECT AVG(p2.price)                   -- correlated: same category
    FROM products p2
    WHERE p2.category_id = p.category_id   -- ← reference to the outer p
)
ORDER BY category, p.price DESC;
-- 10 products, e.g. the 27-inch Monitor (₹17,999) in Computer Accessories, where the average is ₹5,016
```

```sql
-- Each customer's order count next to the total for their tier
SELECT
    c.first_name || ' ' || c.last_name AS customer,
    c.tier,
    (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.customer_id) AS orders,
    (SELECT COUNT(*)
     FROM orders o2
     JOIN customers c2 ON c2.customer_id = o2.customer_id
     WHERE c2.tier = c.tier)                                         AS tier_total_orders
FROM customers c
ORDER BY c.tier, orders DESC;
```

<div class="callout-tip">

**Correlated subquery performance**: conceptually, the subquery runs once per outer row. With 100,000 outer rows and 1,000 rows scanned per run, that's 100M row reads. Optimisers rewrite some cases into joins (PostgreSQL turns `EXISTS` and `IN` into semi-joins), but a scalar subquery in the `SELECT` list usually stays a per-row subplan. Check with `EXPLAIN ANALYZE`; a `JOIN` + `GROUP BY` or a window function is often the faster rewrite.

</div>

---

## 5. EXISTS and NOT EXISTS

`EXISTS` checks whether a subquery returns any rows. It stops at the first matching row.

### Customers who have used a coupon at least once

```sql
SELECT c.first_name, c.last_name, c.tier
FROM customers c
WHERE EXISTS (
    SELECT 1                     -- ← '1' is conventional; the selected value is ignored
    FROM orders o
    WHERE o.customer_id = c.customer_id
      AND o.coupon_code IS NOT NULL
)
ORDER BY c.tier, c.last_name;
-- 15 customers
```

### Customers who have never ordered

```sql
SELECT c.first_name, c.last_name, c.joined_on
FROM customers c
WHERE NOT EXISTS (
    SELECT 1
    FROM orders o
    WHERE o.customer_id = c.customer_id
)
ORDER BY c.joined_on;
-- 5 recent sign-ups: the audience for a "complete your first order" email
```

### Restock alert: sold on sale night, almost nothing left

```sql
SELECT p.sku, p.name, s.on_hand - s.reserved AS available
FROM products p
JOIN stock s ON s.product_id = p.product_id
WHERE s.on_hand - s.reserved < 10
  AND EXISTS (
    SELECT 1
    FROM order_items oi
    JOIN orders o ON o.order_id = oi.order_id
    WHERE oi.product_id = p.product_id
      AND date(o.order_date) = '2026-11-07'
);
-- TAWA-NS-28: the non-stick tawa sold out on sale night
```

### NOT EXISTS vs NOT IN — why NOT EXISTS is safer

This trap is live in the playground. `customers.referred_by` is NULL for the 17 customers who signed up without a referral:

```sql
-- "Customers who never referred anyone": looks right, returns ZERO rows
SELECT first_name, last_name
FROM customers
WHERE customer_id NOT IN (SELECT referred_by FROM customers);
```

```sql
-- NOT EXISTS is NULL-safe: returns the 20 customers who never referred anyone
SELECT c.first_name, c.last_name
FROM customers c
WHERE NOT EXISTS (
    SELECT 1
    FROM customers r
    WHERE r.referred_by = c.customer_id
    -- rows with a NULL referred_by never match an actual id,
    -- so they can't affect the result
)
ORDER BY c.customer_id;
```

Why `NOT IN` fails: for customer 26, `26 NOT IN (1, 2, NULL, ...)` means `26 <> 1 AND 26 <> 2 AND 26 <> NULL AND ...`. The comparison with NULL is UNKNOWN, so the whole condition is UNKNOWN, and `WHERE` drops the row. Every row hits that NULL, so every row is dropped. If you must use `NOT IN`, filter the NULLs out: `NOT IN (SELECT referred_by FROM customers WHERE referred_by IS NOT NULL)`.

---

## 6. IN vs EXISTS vs JOIN — When to Use Which

```
Scenario: Find customers who have placed orders

IN:
  SELECT * FROM customers
  WHERE customer_id IN (SELECT customer_id FROM orders);

EXISTS:
  SELECT * FROM customers c
  WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.customer_id);

JOIN:
  SELECT DISTINCT c.*
  FROM customers c
  JOIN orders o ON o.customer_id = c.customer_id;   -- DISTINCT: Dhruv alone has 12 orders
```

| Approach | Best for | Caveat |
|----------|----------|--------|
| `IN (subquery)` | Short lists, non-correlated | Risky with NULLs in subquery |
| `IN (values)` | Static lists | Fine for small lists |
| `EXISTS` | Checking existence | Safer than NOT IN; short-circuits |
| `NOT EXISTS` | "Has no matching rows" | Always prefer over NOT IN |
| `JOIN` | Need columns from joined table | May need DISTINCT to avoid duplicates |
| `LEFT JOIN + IS NULL` | "No match" pattern | Alternative to NOT EXISTS |

PostgreSQL's planner turns `IN (subquery)` and `EXISTS` into the same semi-join, so they usually perform the same; choose for readability and correctness. `NOT IN` is different: because of the NULL rule above, the planner can't turn it into an anti-join, so `NOT EXISTS` is often faster as well as safer.

---

## 7. Common Table Expressions — WITH

CTEs (Common Table Expressions) define named temporary result sets at the top of a query. They make complex queries readable by breaking them into named, sequential steps.

### Basic CTE syntax

```sql
WITH sale_night_orders AS (               -- name the step
    SELECT order_id, customer_id, total_amount
    FROM orders
    WHERE date(order_date) = '2026-11-07'
      AND status <> 'CANCELLED'
)
SELECT COUNT(*)                     AS orders,  -- then use it like a table
       ROUND(SUM(total_amount), 2)  AS revenue
FROM sale_night_orders;
```

### Multiple CTEs — building complex logic step by step

```sql
-- Step 1: revenue per product (cancelled orders excluded)
-- Step 2: rank products within each category
-- Step 3: keep the best seller per category

WITH product_sales AS (
    SELECT p.product_id,
           p.name,
           p.category_id,
           SUM(oi.quantity)                 AS units,
           SUM(oi.quantity * oi.unit_price) AS revenue
    FROM order_items oi
    JOIN orders   o ON o.order_id   = oi.order_id
    JOIN products p ON p.product_id = oi.product_id
    WHERE o.status <> 'CANCELLED'
    GROUP BY p.product_id, p.name, p.category_id
),
ranked AS (
    SELECT *,
           ROW_NUMBER() OVER (PARTITION BY category_id ORDER BY revenue DESC) AS rn
    FROM product_sales
)
SELECT cat.name AS category,
       r.name   AS best_seller,
       r.units,
       r.revenue
FROM ranked r
JOIN categories cat ON cat.category_id = r.category_id
WHERE r.rn = 1
ORDER BY r.revenue DESC;
-- Headphones leads: 18 noise-cancelling headphones for ₹1,21,982
```

### CTE for readable customer analytics

```sql
WITH customer_orders AS (
    SELECT c.customer_id,
           c.first_name || ' ' || c.last_name AS customer,
           c.tier,
           COUNT(o.order_id)                  AS order_count,
           COALESCE(SUM(o.total_amount), 0)   AS total_spent,
           MIN(o.order_date)                  AS first_order,
           MAX(o.order_date)                  AS latest_order
    FROM customers c
    LEFT JOIN orders o ON o.customer_id = c.customer_id
                      AND o.status <> 'CANCELLED'
    GROUP BY c.customer_id, c.first_name, c.last_name, c.tier
),
tier_averages AS (
    SELECT tier,
           ROUND(AVG(order_count), 1) AS avg_orders_in_tier,
           ROUND(AVG(total_spent))    AS avg_spend_in_tier
    FROM customer_orders
    GROUP BY tier
)
SELECT co.customer,
       co.tier,
       co.order_count,
       ta.avg_orders_in_tier,
       co.total_spent,
       ta.avg_spend_in_tier,
       ROUND(co.total_spent - ta.avg_spend_in_tier) AS spend_vs_tier_avg
FROM customer_orders co
JOIN tier_averages ta ON ta.tier = co.tier
ORDER BY co.tier, co.total_spent DESC;
```

### Reusing a CTE multiple times

Without a CTE, a query that needs the same intermediate result twice has to repeat the whole subquery. With a CTE, you define it once and reference it as often as you need:

```sql
-- Which tiers place the ₹10,000+ orders?
WITH big_orders AS (
    SELECT o.order_id, o.order_date, o.total_amount, c.tier
    FROM orders o
    JOIN customers c ON c.customer_id = o.customer_id
    WHERE o.total_amount >= 10000
      AND o.status <> 'CANCELLED'
)
SELECT tier,
       COUNT(*) AS big_orders,
       ROUND(100.0 * COUNT(*) / (SELECT COUNT(*) FROM big_orders), 1) AS pct_of_big_orders
FROM big_orders                          -- first reference
GROUP BY tier
ORDER BY big_orders DESC;                -- the scalar subquery is the second reference
-- Silver customers place 5 of the 9 big orders
```

---

## 8. Recursive CTEs — Hierarchical Data

Recursive CTEs solve hierarchical problems: category trees, org charts, referral chains, bill-of-materials, and number or date series.

### Structure

```sql
-- not runnable: template
WITH RECURSIVE cte_name AS (
    -- Anchor member (base case)
    SELECT ...
    FROM ...
    WHERE ...

    UNION ALL

    -- Recursive member (refers back to cte_name)
    SELECT ...
    FROM ... JOIN cte_name ON ...
    -- Must have a termination condition!
)
SELECT * FROM cte_name;
```

### Generate a sequence of numbers

```sql
WITH RECURSIVE nums(n) AS (
    SELECT 1
    UNION ALL
    SELECT n + 1 FROM nums WHERE n < 20
)
SELECT n FROM nums;
-- Returns: 1, 2, 3, ..., 20
```

### Generate a date series (fill the gaps in a report)

A sales report grouped by day has no row for a day with no orders. Generate every date first, then `LEFT JOIN` the orders onto it:

```sql
-- Every day from 1 to 9 November 2026, including days with zero orders
WITH RECURSIVE days(day) AS (
    SELECT date('2026-11-01')
    UNION ALL
    SELECT date(day, '+1 day')
    FROM days
    WHERE day < '2026-11-09'
)
SELECT d.day, COUNT(o.order_id) AS orders
FROM days d
LEFT JOIN orders o ON date(o.order_date) = d.day
GROUP BY d.day
ORDER BY d.day;
-- 2 and 4 November show 0; 7 November (sale night) shows 22
```

PostgreSQL has `generate_series('2026-11-01'::date, '2026-11-09', interval '1 day')` for this; the recursive CTE works in both.

### Walk down a tree: the category hierarchy

ShopNorth's `categories` table stores each category's `parent_id`. One recursive query returns the whole subtree with depth and path:

```sql
WITH RECURSIVE tree AS (
    -- Anchor: the top-level category
    SELECT category_id, name, parent_id, 0 AS depth, name AS path
    FROM categories
    WHERE name = 'Electronics'

    UNION ALL

    -- Recursive: the children of every category found so far
    SELECT c.category_id, c.name, c.parent_id, t.depth + 1, t.path || ' > ' || c.name
    FROM categories c
    JOIN tree t ON c.parent_id = t.category_id
    WHERE t.depth < 10                     -- ← termination guard
)
SELECT depth, path FROM tree ORDER BY path;
-- Electronics > Audio > Headphones, Electronics > Audio > Speakers, ...
```

### Walk up a tree: breadcrumbs for a product page

```sql
WITH RECURSIVE crumbs AS (
    -- Anchor: the product's own category
    SELECT cat.category_id, cat.name, cat.parent_id, 0 AS level
    FROM products p
    JOIN categories cat ON cat.category_id = p.category_id
    WHERE p.sku = 'HEADPHONE-NC-01'

    UNION ALL

    -- Recursive: the parent of the last category found
    SELECT parent.category_id, parent.name, parent.parent_id, crumbs.level + 1
    FROM categories parent
    JOIN crumbs ON parent.category_id = crumbs.parent_id
)
SELECT group_concat(name, ' > ') AS breadcrumb
FROM (SELECT name FROM crumbs ORDER BY level DESC);
-- Electronics > Audio > Headphones
```

`group_concat` is SQLite's name; PostgreSQL uses `string_agg(name, ' > ' ORDER BY level DESC)`.

### All products under a category, at any depth

```sql
-- The query behind the "Electronics" filter page
WITH RECURSIVE subtree(category_id) AS (
    SELECT category_id FROM categories WHERE name = 'Electronics'
    UNION ALL
    SELECT c.category_id
    FROM categories c
    JOIN subtree s ON c.parent_id = s.category_id
)
SELECT COUNT(*) AS products_under_electronics
FROM products
WHERE category_id IN (SELECT category_id FROM subtree);
-- 15: no product sits directly in Electronics; they're all in its subcategories
```

### Follow a chain: who joined through whose referral

```sql
WITH RECURSIVE chain AS (
    SELECT customer_id,
           first_name || ' ' || last_name AS customer,
           0 AS generation,
           first_name AS path
    FROM customers
    WHERE customer_id = 1                  -- Aarav Mehta

    UNION ALL

    SELECT c.customer_id,
           c.first_name || ' ' || c.last_name,
           ch.generation + 1,
           ch.path || ' → ' || c.first_name
    FROM customers c
    JOIN chain ch ON c.referred_by = ch.customer_id
    WHERE ch.generation < 10
)
SELECT generation, customer, path FROM chain ORDER BY generation, customer;
-- Aarav → Vihaan → Shaurya → Riya: three generations of referrals
```

<div class="callout-warn">

**Infinite recursion**: if the recursive member never stops producing rows (a missing termination condition, or a cycle in the data such as a category that is its own grandparent), the query runs until it times out or fills temporary disk. PostgreSQL and SQLite have no recursion limit; SQL Server stops at 100 levels by default (`MAXRECURSION`) and MySQL at 1,000 (`cte_max_recursion_depth`). Always add a depth limit, and for data that could contain a cycle, track the visited ids in a path and skip them (Practice H1). In the playground, an unguarded query on a cycle never finishes and freezes the browser tab.

</div>

---

## 9. CTE vs Subquery vs Temp Table

| Approach | Readability | Reusability | Performance | Use when |
|----------|-------------|-------------|-------------|----------|
| **Subquery (inline)** | Low for complex | Not reusable | Same as CTE | Simple, one-off |
| **CTE (WITH)** | High | Reuse in same query | Usually same as a subquery* | Complex, multi-step |
| **`AS MATERIALIZED` CTE** | High | Reuse in same query | Computed once; the planner can't push filters into it | You want an optimisation fence |
| **Temp Table** | Medium | Multiple queries | Can be indexed; lasts for the session | Multi-query pipelines |

*PostgreSQL changed CTE behaviour in v12. Before v12, every CTE was materialised: computed once and stored, which also stopped the planner from pushing outer filters into it. From v12, a CTE referenced **once** (and without side effects) is inlined like a subquery; a CTE referenced **two or more times** is still materialised by default. Override either way with `AS MATERIALIZED` or `AS NOT MATERIALIZED`. SQLite (3.35+) follows the same rules and accepts the same keywords.

```sql
-- Computed once, then read twice
WITH sale_night AS MATERIALIZED (
    SELECT order_id, total_amount, coupon_code
    FROM orders
    WHERE date(order_date) = '2026-11-07'
      AND status <> 'CANCELLED'
)
SELECT 'with coupon' AS slice, COUNT(*) AS orders, SUM(total_amount) AS revenue
FROM sale_night WHERE coupon_code IS NOT NULL
UNION ALL
SELECT 'without coupon', COUNT(*), SUM(total_amount)
FROM sale_night WHERE coupon_code IS NULL;
-- 15 of the 21 sale-night orders used a coupon
```

### When to use a Temp Table

```sql
-- Temp tables help multi-step processing: compute once, index, query many times.
-- Works in PostgreSQL and SQLite.
DROP TABLE IF EXISTS completed_orders;

CREATE TEMP TABLE completed_orders AS
SELECT o.*, c.tier, c.city
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
WHERE o.status IN ('DELIVERED', 'SHIPPED');

-- Add an index for fast lookups
CREATE INDEX idx_completed_orders_tier ON completed_orders(tier);

-- Now use it in several queries without recomputing
SELECT city, COUNT(*) AS orders FROM completed_orders GROUP BY city;
SELECT tier, SUM(total_amount) AS revenue FROM completed_orders GROUP BY tier;

-- Dropped automatically at the end of the session
```

---

## 10. Lateral Joins (PostgreSQL)

`LATERAL` lets a subquery in the `FROM` clause reference columns from earlier tables in the same `FROM` clause: a correlated subquery that can return several rows and several columns.

```sql
-- postgres
-- For each customer, their 2 biggest orders
SELECT c.first_name, c.last_name, top_orders.order_id, top_orders.total_amount
FROM customers c
CROSS JOIN LATERAL (
    SELECT o.order_id, o.total_amount
    FROM orders o
    WHERE o.customer_id = c.customer_id    -- ← references the outer c
      AND o.status <> 'CANCELLED'
    ORDER BY o.total_amount DESC
    LIMIT 2                                -- ← top 2 per customer
) AS top_orders
ORDER BY c.last_name, top_orders.total_amount DESC;
```

`CROSS JOIN LATERAL` drops customers who have no orders; `LEFT JOIN LATERAL (...) ON true` keeps them. MySQL 8.0.14+ also supports `LATERAL`, and SQL Server's equivalent is `CROSS APPLY` / `OUTER APPLY`. SQLite has no `LATERAL`, so in the playground get the same result with `ROW_NUMBER()`:

```sql
WITH ranked AS (
    SELECT o.customer_id, o.order_id, o.total_amount,
           ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.total_amount DESC) AS rn
    FROM orders o
    WHERE o.status <> 'CANCELLED'
)
SELECT c.first_name, c.last_name, r.order_id, r.total_amount
FROM customers c
JOIN ranked r ON r.customer_id = c.customer_id
WHERE r.rn <= 2
ORDER BY c.last_name, r.total_amount DESC;
```

With an index on `orders(customer_id, total_amount)`, the `LATERAL` version reads just 2 index entries per customer, while `ROW_NUMBER()` ranks every order first. With many orders per customer and a small N, `LATERAL` usually wins.

---

<!-- practice-pack -->

## 🏢 Real-World Scenarios

<div class="callout-scenario">

**Scenario**: A marketing export of "customers who have never ordered from category X" returns **zero** rows after a data migration, and the campaign is cancelled. **Decision**: The query used `WHERE customer_id NOT IN (SELECT customer_id FROM orders ...)`, and the migration introduced a few orders with `customer_id IS NULL`. `NOT IN` against a list containing NULL evaluates to unknown for every row, so nothing is returned. Use `NOT EXISTS` (NULL-safe), and add a NOT NULL constraint on `orders.customer_id`.

</div>

<div class="callout-scenario">

**Scenario**: A product catalog stores categories as `(id, parent_id)`, exactly like the playground's `categories` table. The website needs breadcrumbs ("Electronics > Audio > Headphones") and the list of all subcategories under "Electronics" for filters; the application loops with one query per level (N+1 queries, slow pages). **Decision**: A **recursive CTE** fetches the whole subtree or ancestor path in one query. Add a depth limit and cycle protection, since bad data can create loops.

</div>

## 🏋️ Practice Assignments

Run these in the **SQL Playground** above.

### 🟢 Low — Build the reflexes

**L1.** Find orders (not cancelled) whose total is above the average order total.

<details>
<summary>Show answer</summary>

```sql
SELECT order_id, order_date, total_amount
FROM orders
WHERE status <> 'CANCELLED'
  AND total_amount > (SELECT AVG(total_amount) FROM orders WHERE status <> 'CANCELLED')
ORDER BY total_amount DESC;
```

A **non-correlated** scalar subquery: evaluated once. 38 orders beat the ₹4,186.90 average. Note that the subquery needs the same `status` filter as the outer query; otherwise you're comparing against a different population.

</details>

**L2.** List customers who have paid by card at least once, using `EXISTS`.

<details>
<summary>Show answer</summary>

```sql
SELECT c.first_name, c.last_name
FROM customers c
WHERE EXISTS (
  SELECT 1 FROM orders o
  WHERE o.customer_id = c.customer_id AND o.payment_method = 'CARD'
)
ORDER BY c.last_name;
```

15 customers. Each customer appears once, however many card orders they have: no `DISTINCT` needed, unlike the `JOIN` version.

</details>

**L3.** Rewrite L1 using a CTE.

<details>
<summary>Show answer</summary>

```sql
WITH avg_order AS (
  SELECT AVG(total_amount) AS value FROM orders WHERE status <> 'CANCELLED'
)
SELECT o.order_id, o.order_date, o.total_amount
FROM orders o, avg_order
WHERE o.status <> 'CANCELLED'
  AND o.total_amount > avg_order.value
ORDER BY o.total_amount DESC;
```

The comma join with a one-row CTE is a common idiom: it makes `avg_order.value` available on every row.

</details>

### 🟡 Medium — Apply it

**M1.** For each product, show how its price compares with the average price **of its own category** (a correlated subquery), then rewrite it with a window function.

<details>
<summary>Show answer</summary>

```sql
-- Correlated subquery: re-evaluated per row
SELECT p.name, p.category_id, p.price,
       ROUND(p.price - (SELECT AVG(p2.price) FROM products p2
                        WHERE p2.category_id = p.category_id)) AS diff_from_category_avg
FROM products p
ORDER BY p.category_id, p.price DESC;

-- Window function: one pass, usually faster
SELECT name, category_id, price,
       ROUND(price - AVG(price) OVER (PARTITION BY category_id)) AS diff_from_category_avg
FROM products
ORDER BY category_id, price DESC;
```

Both return the same 28 rows; the Pressure Cooker is exactly at its category average (difference 0).

</details>

**M2.** Using CTEs, compute each brand's share of line revenue (quantity × unit price, cancelled orders excluded). Which brand leads?

<details>
<summary>Show answer</summary>

```sql
WITH brand_revenue AS (
  SELECT b.name, SUM(oi.quantity * oi.unit_price) AS revenue
  FROM order_items oi
  JOIN orders   o ON o.order_id   = oi.order_id
  JOIN products p ON p.product_id = oi.product_id
  JOIN brands   b ON b.brand_id   = p.brand_id
  WHERE o.status <> 'CANCELLED'
  GROUP BY b.brand_id, b.name
),
total AS (SELECT SUM(revenue) AS value FROM brand_revenue)
SELECT br.name, br.revenue, ROUND(100.0 * br.revenue / t.value, 1) AS share_pct
FROM brand_revenue br, total t
ORDER BY br.revenue DESC;
```

Aurora Audio leads with 40.6%. The brands add up to ₹4,76,680, more than the ₹4,68,932.90 of order totals: line revenue is before order-level coupon discounts. Always state which one a report uses.

</details>

**M3.** Generate the numbers 1-10 with a recursive CTE, then use the same technique to list the 7 days from 1 to 7 November 2026.

<details>
<summary>Show answer</summary>

```sql
WITH RECURSIVE n(i) AS (
  SELECT 1
  UNION ALL
  SELECT i + 1 FROM n WHERE i < 10
)
SELECT i FROM n;
```

```sql
WITH RECURSIVE d(day) AS (
  SELECT date('2026-11-01')
  UNION ALL
  SELECT date(day, '+1 day') FROM d WHERE day < '2026-11-07'
)
SELECT day FROM d;          -- SQLite date functions; in PostgreSQL use generate_series
```

</details>

### 🔴 High — Think like a senior

**H1.** Write a recursive CTE that returns every category under Electronics with its depth and full path, and that still terminates if bad data contains a cycle. Prove it by simulating a cycle: pretend Electronics' parent is Headphones.

<details>
<summary>Show answer</summary>

```sql
WITH RECURSIVE
cats AS (   -- simulated bad data: Electronics (1) now has Headphones (3) as its parent
    SELECT category_id, name,
           CASE WHEN category_id = 1 THEN 3 ELSE parent_id END AS parent_id
    FROM categories
),
tree AS (
    SELECT category_id, name, 0 AS depth,
           '/' || category_id || '/' AS id_path,
           name AS path
    FROM cats
    WHERE category_id = 1

    UNION ALL

    SELECT c.category_id, c.name, t.depth + 1,
           t.id_path || c.category_id || '/',
           t.path || ' > ' || c.name
    FROM cats c
    JOIN tree t ON c.parent_id = t.category_id
    WHERE instr(t.id_path, '/' || c.category_id || '/') = 0   -- cycle guard: never revisit a node
      AND t.depth < 20                                         -- depth guard
)
SELECT depth, path, id_path FROM tree ORDER BY path;
```

The walk reaches Headphones, whose "child" is Electronics again; `/1/` is already in the path, so the guard stops it and the query returns the normal 7 rows. Wrapping the ids in slashes matters: without them, `instr` would find id `1` inside `/12/`.

In PostgreSQL, keep the path as an array:

```sql
-- postgres
WITH RECURSIVE tree AS (
  SELECT category_id, name, 0 AS depth, ARRAY[category_id] AS id_path
  FROM categories WHERE category_id = 1
  UNION ALL
  SELECT c.category_id, c.name, t.depth + 1, t.id_path || c.category_id
  FROM categories c
  JOIN tree t ON c.parent_id = t.category_id
  WHERE c.category_id <> ALL(t.id_path)   -- cycle guard
    AND t.depth < 20                      -- depth guard
)
SELECT depth, name, id_path FROM tree ORDER BY id_path;
```

PostgreSQL 14+ also supports the standard `CYCLE category_id SET is_cycle USING path` clause. Add an index on `categories(parent_id)` so each recursion step is an index lookup.

</details>

**H2.** A report query nests 5 levels of subqueries and nobody can maintain it. How do you refactor and verify it?

<details>
<summary>Show answer</summary>

Refactor into named CTEs, one per logical step (filter base data → aggregate at a clear grain → join dimensions → rank/filter → format), each with a comment stating its grain and purpose. Replace correlated subqueries with joins or window functions where they cause repeated scans. Verify equivalence by running old and new queries on the same data and comparing results with `EXCEPT` in both directions (both must return zero rows), then compare `EXPLAIN ANALYZE` timings. In PostgreSQL 12+, CTEs are inlined by default unless referenced multiple times or marked `MATERIALIZED`, so readability usually costs nothing.

</details>

## 🛠️ Mini Project — Category Tree & Customer Segments

**Goal**: Use subqueries and CTEs to solve two classic production problems. 1-2 evenings (PostgreSQL in Docker). Prototype the queries on the playground's 12-category tree first, then scale up.

**Build**

1. Create `categories(id, name, parent_id)` with a 4-level tree of ~200 categories and `products(id, name, category_id)` with 5,000 products.
2. Write recursive CTEs for: breadcrumbs for a product; all products under a top-level category (including all descendants); the depth of the tree. Add cycle and depth guards, then insert a deliberate cycle and show the guard working.
3. Segment customers with CTEs: "new" (first order in the last 30 days), "loyal" (≥ 5 orders in 6 months), "at risk" (ordered before but not in 90 days) — each customer in exactly one segment (priority order).
4. Replace one `NOT IN` with `NOT EXISTS`, insert a NULL to show the difference in results.
5. Verify segment counts sum to the number of customers.

**Acceptance criteria**: queries documented with their grain; `EXPLAIN ANALYZE` shows index usage on `parent_id` and `category_id`.

---

## 🎯 Interview Corner

<div class="callout-interview">

**Q: "What is the difference between a correlated and non-correlated subquery?"**

A non-correlated subquery executes once and its result is used by the outer query — it's independent and can be run on its own. For example, WHERE total_amount > (SELECT AVG(total_amount) FROM orders): the inner query runs once, produces a scalar value, and the outer query uses that value. A correlated subquery references a column from the outer query, so logically it re-executes for every row the outer query processes. For example, WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.customer_id): the inner query uses c.customer_id from the outer row. Correlated subqueries can be significantly slower at scale — O(n × scan) instead of O(n + scan). They're often replaceable with a JOIN or window function, which the query planner can optimise much better; PostgreSQL already rewrites EXISTS and IN into semi-joins.

</div>

<div class="callout-interview">

**Q: "Why is NOT EXISTS safer than NOT IN when the subquery might return NULLs?"**

NOT IN with a subquery evaluates to unknown (NULL) if any value in the subquery result is NULL. Here's why: NOT IN (1, 2, NULL) translates to col != 1 AND col != 2 AND col != NULL. Since col != NULL is always NULL (unknown in three-valued logic), the entire expression is NULL. A NULL condition in WHERE is treated the same as FALSE — the row is excluded. Result: if the subquery returns any NULL, NOT IN returns zero rows — every row is silently excluded. In ShopNorth's playground, customers whose id is NOT IN (SELECT referred_by FROM customers) returns nothing, because most customers have no referrer. NOT EXISTS doesn't have this problem: the correlated reference compares against an actual outer-row value, and NULLs in the inner table simply never match, so they don't affect the result. For this reason, NOT EXISTS is always preferred over NOT IN when the subquery column might be nullable, and it's often faster too, since the planner can run it as an anti-join.

</div>

<div class="callout-interview">

**Q: "What are CTEs and when would you use them over subqueries?"**

A CTE (Common Table Expression), written with the WITH clause, defines a named temporary result set that you can reference in the main query. I prefer CTEs over subqueries when: the same intermediate result is needed more than once (PostgreSQL computes a CTE referenced twice only once); when the logic has multiple sequential steps and naming each step makes it readable — you can describe what each step does rather than nesting cryptic parentheses; and when working with recursive logic, which requires WITH RECURSIVE and can't be done with plain subqueries. Subqueries are fine for simple, one-off conditions in WHERE. The key point in PostgreSQL 12+: a CTE referenced once is inlined (same performance as a subquery), so the choice is mostly about readability and maintainability, not performance. AS MATERIALIZED and AS NOT MATERIALIZED override the default when the planner needs a hint.

</div>

<div class="callout-interview">

**Q: "Write a query to find the top customer by spend in each city."**

```sql
-- Model answer:
WITH customer_spend AS (
    SELECT c.customer_id,
           c.first_name || ' ' || c.last_name AS customer,
           c.city,
           c.tier,
           SUM(o.total_amount) AS total_spent
    FROM customers c
    JOIN orders o ON o.customer_id = c.customer_id
    WHERE o.status <> 'CANCELLED'
      AND c.city IS NOT NULL
    GROUP BY c.customer_id, c.first_name, c.last_name, c.city, c.tier
),
ranked AS (
    SELECT *,
           ROW_NUMBER() OVER (PARTITION BY city ORDER BY total_spent DESC) AS rn
    FROM customer_spend
)
SELECT city, customer, tier, total_spent
FROM ranked
WHERE rn = 1
ORDER BY total_spent DESC;
```

> *"I'd use two CTEs: the first aggregates spend per customer, excluding cancelled orders. The second applies ROW_NUMBER() with PARTITION BY city so each city gets its own ranking. The outer query keeps rn = 1. This pattern — aggregate, rank, filter — is the template for 'top N per group' problems. I'd also ask about ties: ROW_NUMBER picks one winner arbitrarily, RANK keeps all tied customers. In this data the answer is also a good reminder that tier isn't spend: Mumbai's top spender is a silver customer, not the platinum one."*

</div>

<div class="callout-interview">

**Q: "How do recursive CTEs work?"**

A recursive CTE has two parts separated by UNION ALL. The anchor member is a regular query that defines the starting rows — the base case. The recursive member references the CTE itself and adds rows based on the previous iteration's result. The database repeats the recursive member until it produces no new rows, building up the full result set. The termination condition is usually a WHERE clause that limits depth or checks for cycles. The classic use cases are: category hierarchies (breadcrumbs, everything under a department), org charts, referral chains, graph traversal, and generating date or number sequences. A critical safety measure: always include a depth counter or cycle detection. PostgreSQL has no recursion limit, so a cycle in the data runs until the query times out or temp space runs out; SQL Server stops at 100 levels by default.

</div>

---

## Your Practice Checklist

- [ ] Write a scalar subquery that compares each product's price with the catalog average
- [ ] Use a derived table in FROM to find the top 5 customers by spend
- [ ] Write a correlated subquery to find each customer's biggest order
- [ ] Rewrite the correlated subquery as a JOIN + GROUP BY and compare the two approaches
- [ ] Run the NOT IN query on `referred_by`, see zero rows, then fix it with NOT EXISTS
- [ ] Write a CTE with 3 named steps to produce a complex report
- [ ] Use a recursive CTE to print the breadcrumb for any product
- [ ] Use the "CTE + ROW_NUMBER() + WHERE rn = 1" pattern to get top per group

## Related Topics

- `sql-window-functions` — ROW_NUMBER, RANK, running totals (used heavily in CTEs)
- `sql-aggregates` — GROUP BY, HAVING — feeds into CTEs
- `sql-joins` — The JOIN patterns used inside subqueries
- `sql-indexing` — Subqueries are often slow without the right indexes

---

<!-- journey-link:start -->

<div class="callout-journey">

🛒 **ShopNorth Journey** — ShopNorth uses a recursive CTE for its category tree and a data-modifying CTE to release expired stock holds.

**Continue the story:** [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql) · **New here?** [Start the journey](/tutorials/journey-start)

</div>

<!-- journey-link:end -->
