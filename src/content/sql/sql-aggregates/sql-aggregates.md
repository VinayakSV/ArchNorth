# SQL Aggregates — GROUP BY, HAVING, COUNT, SUM, AVG

<!-- sdlc-stage:start -->
<div class="sdlc-stage">

📍 **SDLC stage: Design — data model** · ShopNorth uses this in [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql)

</div>
<!-- sdlc-stage:end -->

> **Use the SQL Playground above** — all queries run live against ShopNorth's database. Aggregation is where SQL goes from "retrieve data" to "answer business questions."

---

## Table of Contents

1. [What Aggregation Is](#1-what-aggregation-is)
2. [The Five Core Aggregate Functions](#2-aggregate-functions)
3. [GROUP BY — Grouping Rows](#3-group-by)
4. [HAVING — Filtering Groups](#4-having)
5. [NULL Handling in Aggregates](#5-null-handling)
6. [FILTER Clause — Conditional Aggregation](#6-filter-clause)
7. [STRING_AGG and ARRAY_AGG](#7-string-agg)
8. [ROLLUP, CUBE, GROUPING SETS](#8-rollup-cube)
9. [Aggregate + JOIN Patterns](#9-aggregate-join-patterns)
10. [Performance Considerations](#10-performance)
11. [Common Mistakes](#11-common-mistakes)

---

## 1. What Aggregation Is

Aggregation collapses many rows into one summary row. Instead of seeing each order line individually, you see "revenue per category" — one row per category.

```
Individual order lines (173 rows):          Aggregated (one row per category):
order_item_id  category        amount        category              lines  revenue
─────────────  ────────        ──────        ────────              ─────  ───────
1              Headphones       7999         Headphones              N      X
2              Lighting          599         Computer Accessories    N      X
3              Cookware         1899         Speakers                N      X
...                                          ...
```

The execution order matters:

```
FROM → JOIN → WHERE (filter rows) → GROUP BY → HAVING (filter groups) → SELECT → ORDER BY
```

**WHERE filters individual rows. HAVING filters aggregated groups.** Aggregation only happens after WHERE.

---

## 2. The Five Core Aggregate Functions

```sql
SELECT
    COUNT(*)                              AS orders,               -- count all rows: 112
    COUNT(coupon_code)                    AS orders_with_coupon,   -- count non-NULLs: 21
    COUNT(DISTINCT customer_id)           AS customers,            -- 25
    SUM(total_amount)                     AS revenue,
    AVG(total_amount)                     AS average_order_value,
    MIN(total_amount)                     AS smallest_order,
    MAX(total_amount)                     AS largest_order,
    ROUND(SUM(total_amount) / COUNT(*), 2) AS custom_avg          -- same as AVG
FROM orders
WHERE status <> 'CANCELLED';
```

**Try this in the playground.** One row back, summarising all orders that weren't cancelled — revenue of ₹4,68,932.90 and an average order value of about ₹4,187.

### COUNT variants

```sql
-- COUNT(*): count all rows, including rows with NULLs
SELECT COUNT(*) FROM orders;                         -- 117

-- COUNT(column): count non-NULL values only
SELECT COUNT(coupon_code) FROM orders;               -- 22: most orders have no coupon

-- COUNT(DISTINCT column): count unique values
SELECT COUNT(DISTINCT customer_id) FROM orders;      -- 25 customers have ordered

-- COUNT(*) vs COUNT(column) — the difference matters
SELECT COUNT(*), COUNT(launched_on) FROM products;   -- 28 vs 26: two launch dates are unknown
```

### SUM, AVG, MIN, MAX

```sql
-- postgres
SELECT
    SUM(total_amount)                    AS revenue,
    AVG(total_amount)                    AS mean_order,
    PERCENTILE_CONT(0.5)                 -- median: PostgreSQL only
      WITHIN GROUP (ORDER BY total_amount) AS median_order,
    MIN(total_amount)                    AS smallest,
    MAX(total_amount)                    AS largest,
    MAX(total_amount) - MIN(total_amount) AS spread
FROM orders
WHERE status <> 'CANCELLED';
```

```sql
-- In the playground, use ROUND for cleaner display:
SELECT
    ROUND(SUM(total_amount), 0)   AS revenue,
    ROUND(AVG(total_amount), 0)   AS avg_order,
    MIN(total_amount)             AS smallest,
    MAX(total_amount)             AS largest
FROM orders
WHERE status <> 'CANCELLED';
```

<div class="callout-tip">

**Mean vs median:** a few large orders (a ₹17,999 monitor) pull the average up. When someone asks for the "typical" order, show the median too — PostgreSQL's `PERCENTILE_CONT(0.5)` — or the distribution, not just `AVG`.

</div>

---

## 3. GROUP BY — Grouping Rows

`GROUP BY` partitions rows into groups. One aggregate row is returned per group.

### Orders and revenue by payment method

```sql
SELECT
    payment_method,
    COUNT(*)                     AS orders,
    ROUND(SUM(total_amount), 0)  AS revenue,
    ROUND(AVG(total_amount), 0)  AS avg_order,
    MIN(total_amount)            AS smallest,
    MAX(total_amount)            AS largest
FROM orders
WHERE status <> 'CANCELLED'
GROUP BY payment_method
ORDER BY revenue DESC;
-- UPI dominates: 67 of 112 orders
```

### Revenue by category (requires JOIN + GROUP BY)

```sql
SELECT
    cat.name                         AS category,
    COUNT(*)                         AS order_lines,
    SUM(i.quantity)                  AS units,
    SUM(i.quantity * i.unit_price)   AS revenue
FROM order_items i
JOIN orders     o   ON o.order_id      = i.order_id
JOIN products   p   ON p.product_id    = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
WHERE o.status NOT IN ('CANCELLED', 'REFUNDED')
GROUP BY cat.category_id, cat.name
ORDER BY revenue DESC;
```

### Orders per customer, with tier

```sql
SELECT
    c.first_name || ' ' || c.last_name   AS customer,
    c.tier,
    COUNT(o.order_id)                    AS orders,
    COALESCE(SUM(o.total_amount), 0)     AS total_spent,
    ROUND(AVG(o.total_amount), 0)        AS avg_order
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
                  AND o.status <> 'CANCELLED'
GROUP BY c.customer_id, c.first_name, c.last_name, c.tier
ORDER BY total_spent DESC;
-- LEFT JOIN keeps the 5 customers with no orders (orders = 0, total_spent = 0)
```

### GROUP BY rule — every non-aggregate column must be in GROUP BY

```sql
-- BUG: 'name' is neither grouped nor aggregated — which product's name should a category row show?
SELECT category_id, name, COUNT(*) AS products
FROM products
GROUP BY category_id;
-- PostgreSQL: ERROR — column "products.name" must appear in the GROUP BY clause or be used in an aggregate
-- SQLite: runs, and quietly shows the name of one arbitrary product per category
```

```sql
-- CORRECT: group only by what defines the group; aggregate everything else deliberately
SELECT category_id, COUNT(*) AS products, MIN(name) AS first_name_alphabetically
FROM products
GROUP BY category_id;
```

(Grouping by a table's primary key is the exception: PostgreSQL then accepts the table's other columns, because they depend on the key.)

<div class="callout-tip">

**PostgreSQL vs SQLite on GROUP BY**: SQLite is lenient — non-aggregated columns that aren't in GROUP BY are allowed, and it picks a value from some row of the group. PostgreSQL is strict — every non-aggregated column in SELECT must appear in GROUP BY (or be functionally dependent on a grouped primary key). In interviews, describe the strict rule: it prevents subtle, wrong-but-plausible results.

</div>

### Group by multiple columns

```sql
-- Revenue by category AND payment method (2D grouping)
SELECT
    cat.name                         AS category,
    o.payment_method,
    COUNT(*)                         AS order_lines,
    SUM(i.quantity * i.unit_price)   AS revenue
FROM order_items i
JOIN orders     o   ON o.order_id      = i.order_id
JOIN products   p   ON p.product_id    = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
WHERE o.status <> 'CANCELLED'
GROUP BY cat.category_id, cat.name, o.payment_method
ORDER BY category, o.payment_method;
```

### Group by expression

```sql
-- Orders by hour of day
SELECT
    STRFTIME('%H', order_date) AS order_hour,
    COUNT(*)                   AS orders
FROM orders
GROUP BY STRFTIME('%H', order_date)
ORDER BY order_hour;
-- Hour 20 stands out: 32 orders, almost all from the 8 PM sale start
```

```sql
-- postgres
-- PostgreSQL equivalent:
SELECT EXTRACT(hour FROM order_date) AS order_hour, COUNT(*)
FROM orders
GROUP BY 1
ORDER BY 1;
```

---

## 4. HAVING — Filtering Groups

`WHERE` filters rows before aggregation. `HAVING` filters groups after aggregation.

```sql
-- Categories with more than ₹50,000 of sales
SELECT
    cat.name                         AS category,
    COUNT(*)                         AS order_lines,
    SUM(i.quantity * i.unit_price)   AS revenue
FROM order_items i
JOIN orders     o   ON o.order_id      = i.order_id
JOIN products   p   ON p.product_id    = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
WHERE o.status NOT IN ('CANCELLED', 'REFUNDED')   -- filter rows first (before aggregation)
GROUP BY cat.category_id, cat.name
HAVING SUM(i.quantity * i.unit_price) > 50000      -- filter groups after aggregation
ORDER BY revenue DESC;
-- Headphones, Computer Accessories, Speakers
```

### Customers with more than 6 orders

```sql
SELECT
    c.first_name || ' ' || c.last_name AS customer,
    c.tier,
    COUNT(o.order_id)                  AS orders,
    ROUND(SUM(o.total_amount), 0)      AS total_spent
FROM customers c
JOIN orders o ON o.customer_id = c.customer_id
WHERE o.status <> 'CANCELLED'
GROUP BY c.customer_id, c.first_name, c.last_name, c.tier
HAVING COUNT(o.order_id) > 6
ORDER BY orders DESC;
```

### HAVING with multiple conditions

```sql
SELECT
    payment_method,
    COUNT(*)                     AS orders,
    ROUND(AVG(total_amount), 0)  AS avg_order
FROM orders
WHERE status <> 'CANCELLED'
GROUP BY payment_method
HAVING COUNT(*) > 10               -- at least 10 orders
   AND AVG(total_amount) > 4000;   -- and an average above ₹4,000
```

<div class="callout-warn">

**Don't use HAVING instead of WHERE for non-aggregate conditions.** `HAVING payment_method = 'UPI'` works but aggregates every group first, then throws most away. `WHERE payment_method = 'UPI'` filters rows before aggregation — always cheaper. Use WHERE for row-level conditions, HAVING only for conditions on aggregate results.

</div>

---

## 5. NULL Handling in Aggregates

```sql
SELECT
    COUNT(*)                   AS products,                -- 28
    COUNT(launched_on)         AS with_launch_date,        -- 26
    MIN(launched_on)           AS oldest_launch,           -- NULLs are ignored, not "smallest"
    COUNT(*) - COUNT(launched_on) AS missing_launch_date   -- 2
FROM products;

SELECT
    COUNT(*)                              AS orders,
    COUNT(coupon_code)                    AS with_coupon,
    AVG(discount)                         AS avg_discount_all_orders,
    AVG(CASE WHEN coupon_code IS NOT NULL THEN discount END) AS avg_discount_when_coupon_used
FROM orders;
-- The CASE without ELSE returns NULL for orders without a coupon, so AVG skips them
```

**Key rule**: `COUNT(column)` skips NULLs. `SUM`, `AVG`, `MIN`, `MAX` all skip NULLs. Only `COUNT(*)` counts every row.

```sql
-- An aggregate over zero non-NULL values is NULL, not 0:
SELECT COUNT(*), COUNT(coupon_code), SUM(discount), MAX(coupon_code)
FROM orders
WHERE order_id = -1;          -- no such order
-- COUNT(*) = 0, COUNT(coupon_code) = 0, SUM(discount) = NULL, MAX(coupon_code) = NULL

SELECT COALESCE(SUM(discount), 0) AS total_discount   -- wrap SUM when 0 is the right answer
FROM orders
WHERE order_id = -1;
```

---

## 6. FILTER Clause — Conditional Aggregation

`FILTER (WHERE ...)` applies a condition to one aggregate, so one query can compute many breakdowns. It's standard SQL, supported by PostgreSQL and by SQLite (3.30+), so it runs in the playground.

```sql
-- Order counts broken down by status — in ONE query, not six
SELECT
    COUNT(*)                                          AS orders,
    COUNT(*) FILTER (WHERE status = 'DELIVERED')      AS delivered,
    COUNT(*) FILTER (WHERE status = 'SHIPPED')        AS shipped,
    COUNT(*) FILTER (WHERE status = 'CANCELLED')      AS cancelled,
    COUNT(*) FILTER (WHERE status = 'REFUNDED')       AS refunded,
    COUNT(*) FILTER (WHERE coupon_code = 'DIWALI10')  AS diwali_coupon,
    ROUND(SUM(total_amount) FILTER (WHERE status = 'DELIVERED'), 0) AS delivered_revenue
FROM orders;
```

**Databases without FILTER (MySQL)** — use CASE inside the aggregate:

```sql
SELECT
    COUNT(*)                                                    AS orders,
    SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END)       AS delivered,
    SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END)       AS cancelled,
    ROUND(SUM(CASE WHEN status = 'DELIVERED' THEN total_amount ELSE 0 END), 0) AS delivered_revenue
FROM orders;
```

### Revenue pivot: payment methods as columns, one row per category

```sql
SELECT
    cat.name AS category,
    SUM(i.quantity * i.unit_price) FILTER (WHERE o.payment_method = 'UPI')        AS upi,
    SUM(i.quantity * i.unit_price) FILTER (WHERE o.payment_method = 'CARD')       AS card,
    SUM(i.quantity * i.unit_price) FILTER (WHERE o.payment_method = 'NETBANKING') AS netbanking,
    SUM(i.quantity * i.unit_price) FILTER (WHERE o.payment_method = 'COD')        AS cod
FROM order_items i
JOIN orders     o   ON o.order_id      = i.order_id
JOIN products   p   ON p.product_id    = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
WHERE o.status <> 'CANCELLED'
GROUP BY cat.category_id, cat.name
ORDER BY cat.name;
-- Empty cells are NULL: no matching rows. Wrap each in COALESCE(…, 0) to show zeros.
```

---

## 7. STRING_AGG and ARRAY_AGG

These functions combine many row values into a single value.

### STRING_AGG — concatenate row values into a string

```sql
-- postgres
SELECT
    c.first_name || ' ' || c.last_name                       AS customer,
    STRING_AGG(DISTINCT cat.name, ', ' ORDER BY cat.name)    AS categories_bought
FROM orders o
JOIN customers  c   ON c.customer_id   = o.customer_id
JOIN order_items i  ON i.order_id      = o.order_id
JOIN products   p   ON p.product_id    = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
GROUP BY c.customer_id, c.first_name, c.last_name
ORDER BY customer;
```

```sql
-- SQLite (playground): string_agg exists (3.44+), but DISTINCT aggregates take one argument,
-- so use group_concat(DISTINCT …), whose separator is a comma
SELECT
    c.first_name || ' ' || c.last_name   AS customer,
    GROUP_CONCAT(DISTINCT cat.name)      AS categories_bought
FROM orders o
JOIN customers  c   ON c.customer_id   = o.customer_id
JOIN order_items i  ON i.order_id      = o.order_id
JOIN products   p   ON p.product_id    = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
GROUP BY c.customer_id, c.first_name, c.last_name
ORDER BY customer;

-- Ordered lists work with string_agg: each customer's payment methods, oldest order first
SELECT c.first_name,
       STRING_AGG(o.payment_method, ' > ' ORDER BY o.order_date) AS payment_history
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
GROUP BY c.customer_id, c.first_name;
```

### ARRAY_AGG — collect values into a PostgreSQL array

```sql
-- postgres
SELECT
    c.first_name || ' ' || c.last_name                AS customer,
    ARRAY_AGG(o.order_id ORDER BY o.order_date)       AS order_ids,
    ARRAY_AGG(o.total_amount ORDER BY o.order_date)   AS totals_in_order
FROM customers c
JOIN orders o ON o.customer_id = c.customer_id
WHERE o.status <> 'CANCELLED'
GROUP BY c.customer_id, c.first_name, c.last_name
HAVING COUNT(o.order_id) > 1
ORDER BY c.last_name;
```

---

## 8. ROLLUP, CUBE, GROUPING SETS

These extensions produce several levels of aggregation in one query — useful for reports. They're PostgreSQL features (SQLite doesn't have them).

### ROLLUP — hierarchical subtotals

```sql
-- postgres
-- The department is the top of each category's tree: grandparent, else parent, else itself
SELECT
    COALESCE(gp.name, par.name, cat.name) AS department,   -- Electronics / Home & Kitchen
    cat.name                              AS category,
    SUM(i.quantity * i.unit_price)        AS revenue
FROM order_items i
JOIN orders     o   ON o.order_id      = i.order_id
JOIN products   p   ON p.product_id    = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
LEFT JOIN categories par ON par.category_id = cat.parent_id
LEFT JOIN categories gp  ON gp.category_id  = par.parent_id
WHERE o.status <> 'CANCELLED'
GROUP BY ROLLUP (COALESCE(gp.name, par.name, cat.name), cat.name)
ORDER BY 1 NULLS LAST, 2 NULLS LAST;

-- Output includes:
--   Individual rows:      (Electronics, Headphones), (Electronics, Speakers), …
--   Department subtotal:  (Electronics, NULL) ← all Electronics categories
--   Grand total:          (NULL, NULL)        ← everything
```

### CUBE — all possible combinations

```sql
-- postgres
SELECT
    c.tier,
    o.payment_method,
    COUNT(*)                     AS orders,
    ROUND(SUM(o.total_amount), 0) AS revenue
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
WHERE o.status <> 'CANCELLED'
GROUP BY CUBE (c.tier, o.payment_method)
ORDER BY c.tier NULLS LAST, o.payment_method NULLS LAST;
-- Subtotals for every combination: (tier, method), (tier), (method), and ()
```

### GROUPING SETS — specific combinations

```sql
-- postgres
SELECT
    c.tier,
    o.payment_method,
    COUNT(*) AS orders,
    GROUPING(c.tier, o.payment_method) AS level   -- tells subtotal rows apart from real NULLs
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
GROUP BY GROUPING SETS (
    (c.tier, o.payment_method),   -- both dimensions
    (c.tier),                     -- tier subtotals
    ()                            -- grand total
)
ORDER BY c.tier NULLS LAST;
```

---

## 9. Aggregate + JOIN Patterns

### Best-selling product in each category

```sql
WITH product_units AS (
    SELECT p.category_id, p.name, SUM(i.quantity) AS units
    FROM order_items i
    JOIN products p ON p.product_id = i.product_id
    GROUP BY p.product_id, p.category_id, p.name
)
SELECT cat.name AS category, pu.name AS best_seller, pu.units
FROM product_units pu
JOIN categories cat ON cat.category_id = pu.category_id
WHERE pu.units = (SELECT MAX(units) FROM product_units x WHERE x.category_id = pu.category_id)
ORDER BY pu.units DESC;
-- Ties return several rows per category; window functions (RANK) handle this more flexibly
```

### Average orders per customer by loyalty tier

```sql
SELECT
    c.tier,
    COUNT(DISTINCT c.customer_id)                    AS customers,
    COUNT(o.order_id)                                AS orders,
    ROUND(COUNT(o.order_id) * 1.0
          / COUNT(DISTINCT c.customer_id), 2)        AS orders_per_customer
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
                  AND o.status <> 'CANCELLED'
GROUP BY c.tier
ORDER BY CASE c.tier
    WHEN 'platinum' THEN 1
    WHEN 'gold'     THEN 2
    WHEN 'silver'   THEN 3
    WHEN 'bronze'   THEN 4
END;
-- Platinum customers average 8.33 orders each; bronze 1.36
```

### Products with an above-average discount

```sql
SELECT name, price, mrp,
       ROUND((mrp - price) * 100.0 / mrp, 1) AS discount_pct
FROM products
WHERE (mrp - price) * 1.0 / mrp >
      (SELECT AVG((mrp - price) * 1.0 / mrp) FROM products)
ORDER BY discount_pct DESC;
```

---

## 10. Performance Considerations

```sql
-- postgres
-- 1. Filter before aggregating with WHERE (not HAVING)
-- BAD: aggregates ALL orders, then filters
SELECT status, SUM(total_amount) FROM orders GROUP BY status
HAVING status = 'DELIVERED';

-- GOOD: filters first, then aggregates fewer rows
SELECT SUM(total_amount) FROM orders WHERE status = 'DELIVERED';

-- 2. Index the columns you filter and group on most often
CREATE INDEX idx_orders_customer ON orders (customer_id);
CREATE INDEX idx_orders_date     ON orders (order_date);

-- 3. Partial indexes for filtered aggregates
-- If dashboards only ever look at delivered orders:
CREATE INDEX idx_orders_delivered ON orders (customer_id, total_amount)
WHERE status = 'DELIVERED';

-- 4. For very large aggregations, precompute: a materialized view
CREATE MATERIALIZED VIEW mv_daily_revenue AS
SELECT order_date::date AS day, payment_method,
       COUNT(*) AS orders, SUM(total_amount) AS revenue
FROM orders
WHERE status <> 'CANCELLED'
GROUP BY 1, 2;

-- Refresh when data changes (CONCURRENTLY needs a unique index on the view):
REFRESH MATERIALIZED VIEW mv_daily_revenue;
```

---

## 11. Common Mistakes

### Mistake 1: Using HAVING instead of WHERE for non-aggregate conditions

```sql
-- SLOW: aggregates every group, then throws most away
SELECT payment_method, COUNT(*) FROM orders
GROUP BY payment_method HAVING payment_method = 'COD';

-- FAST: filters before aggregation
SELECT payment_method, COUNT(*) FROM orders
WHERE payment_method = 'COD' GROUP BY payment_method;
```

### Mistake 2: Counting NULLs unexpectedly

```sql
-- These give different results:
SELECT COUNT(*) FROM orders;              -- 117 (all rows)
SELECT COUNT(coupon_code) FROM orders;    -- 22 (NULLs excluded)

-- Say exactly what you're counting:
SELECT COUNT(*) FILTER (WHERE coupon_code IS NULL) AS without_coupon FROM orders;
```

### Mistake 3: Aggregating without GROUP BY when you need groups

```sql
-- One row comes back in SQLite — with ONE arbitrary customer_id beside the grand total.
-- PostgreSQL rejects it (customer_id is not aggregated and not grouped).
SELECT customer_id, SUM(total_amount) FROM orders WHERE status <> 'CANCELLED';

-- Add GROUP BY to get one row per customer:
SELECT customer_id, SUM(total_amount) FROM orders
WHERE status <> 'CANCELLED' GROUP BY customer_id;
```

---

<!-- practice-pack -->

## 🏢 Real-World Scenarios

<div class="callout-scenario">

**Scenario**: An "average rating per product" dashboard shows higher averages than the review page, because reviews without a star rating (NULL) are silently ignored by `AVG`, while the review page counts them. The product team thinks quality improved. **Decision**: Aggregates skip NULLs: `AVG(rating)` averages only non-NULL ratings, and `COUNT(rating)` ≠ `COUNT(*)`. Decide explicitly what NULL means — "no rating" (exclude, and show the number of rated reviews next to the average) or "zero" (`AVG(COALESCE(rating, 0))`) — and label the metric accordingly.

</div>

<div class="callout-scenario">

**Scenario**: ShopNorth's daily revenue chart has a gap: no bar for a day with zero sales during a payment-provider outage, and the line chart interpolates over it, hiding the outage. **Decision**: `GROUP BY day` only returns days that have rows. Generate the full calendar (`generate_series` in PostgreSQL, a recursive CTE in SQLite, or a calendar table) and `LEFT JOIN` the aggregates onto it with `COALESCE(revenue, 0)`, so missing periods show up as zeros.

</div>

## 🏋️ Practice Assignments

Run these in the **SQL Playground** above.

### 🟢 Low — Build the reflexes

**L1.** Count orders and total revenue by payment method.

<details>
<summary>Show answer</summary>

```sql
SELECT payment_method, COUNT(*) AS orders, SUM(total_amount) AS revenue
FROM orders
GROUP BY payment_method
ORDER BY revenue DESC;
```

</details>

**L2.** Which customer tiers have more than 5 customers?

<details>
<summary>Show answer</summary>

```sql
SELECT tier, COUNT(*) AS customers
FROM customers
GROUP BY tier
HAVING COUNT(*) > 5;
```

Bronze (14), silver (7), and gold (6). `HAVING` filters groups after aggregation; `WHERE` can't reference `COUNT(*)`.

</details>

**L3.** Average order value per payment method, rounded to 2 decimals, only for delivered orders.

<details>
<summary>Show answer</summary>

```sql
SELECT payment_method, ROUND(AVG(total_amount), 2) AS avg_order
FROM orders
WHERE status = 'DELIVERED'
GROUP BY payment_method;
```

</details>

### 🟡 Medium — Apply it

**M1.** In one query, per payment method: total orders, delivered orders, cancelled-or-refunded orders, and the cancelled-or-refunded rate (%).

<details>
<summary>Show answer</summary>

```sql
SELECT payment_method,
       COUNT(*)                                                     AS orders,
       COUNT(*) FILTER (WHERE status = 'DELIVERED')                 AS delivered,
       COUNT(*) FILTER (WHERE status IN ('CANCELLED', 'REFUNDED'))  AS cancelled_or_refunded,
       ROUND(100.0 * COUNT(*) FILTER (WHERE status IN ('CANCELLED', 'REFUNDED')) / COUNT(*), 1)
                                                                    AS problem_rate_pct
FROM orders
GROUP BY payment_method
ORDER BY problem_rate_pct DESC;
```

`FILTER (WHERE ...)` works in PostgreSQL and SQLite; elsewhere use `SUM(CASE WHEN ... THEN 1 ELSE 0 END)`. Note `100.0`: without it, integer division rounds every rate down to 0.

</details>

**M2.** Find the categories whose average selling price (`unit_price` on order lines) is above the overall average selling price.

<details>
<summary>Show answer</summary>

```sql
SELECT cat.name                  AS category,
       ROUND(AVG(i.unit_price), 0) AS avg_selling_price,
       COUNT(*)                    AS order_lines
FROM order_items i
JOIN products   p   ON p.product_id    = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
GROUP BY cat.category_id, cat.name
HAVING AVG(i.unit_price) > (SELECT AVG(unit_price) FROM order_items)
ORDER BY avg_selling_price DESC;
```

Speakers, Headphones, and Wearables. The scalar subquery in `HAVING` computes the overall average once.

</details>

**M3.** Orders per month (from `order_date`) with each month's revenue, excluding cancelled orders.

<details>
<summary>Show answer</summary>

```sql
-- SQLite (playground):
SELECT strftime('%Y-%m', order_date) AS month,
       COUNT(*)                      AS orders,
       ROUND(SUM(total_amount), 2)   AS revenue
FROM orders
WHERE status <> 'CANCELLED'
GROUP BY month
ORDER BY month;
-- PostgreSQL: SELECT date_trunc('month', order_date) AS month, ... GROUP BY 1 ORDER BY 1;
```

November is the biggest month even though only 9 days are in the data — the Diwali sale.

</details>

### 🔴 High — Think like a senior

**H1.** Finance needs daily revenue for August-November 2026 with **zero** for days without sales, plus a 7-day moving average. Write it for the playground (SQLite) and for PostgreSQL.

<details>
<summary>Show answer</summary>

```sql
-- SQLite (playground): a recursive CTE builds the calendar
WITH RECURSIVE days (day) AS (
  SELECT '2026-08-01'
  UNION ALL
  SELECT date(day, '+1 day') FROM days WHERE day < '2026-11-09'
),
daily AS (
  SELECT date(order_date) AS day, SUM(total_amount) AS revenue
  FROM orders
  WHERE status <> 'CANCELLED'
  GROUP BY date(order_date)
)
SELECT d.day,
       COALESCE(daily.revenue, 0) AS revenue,
       ROUND(AVG(COALESCE(daily.revenue, 0)) OVER (
             ORDER BY d.day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW), 2) AS moving_avg_7d
FROM days d
LEFT JOIN daily ON daily.day = d.day
ORDER BY d.day;
```

```sql
-- postgres
WITH days AS (
  SELECT generate_series(date '2026-08-01', date '2026-11-09', interval '1 day')::date AS day
),
daily AS (
  SELECT order_date::date AS day, SUM(total_amount) AS revenue
  FROM orders
  WHERE status <> 'CANCELLED'
  GROUP BY 1
)
SELECT d.day,
       COALESCE(daily.revenue, 0) AS revenue,
       ROUND(AVG(COALESCE(daily.revenue, 0)) OVER (ORDER BY d.day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW), 2)
         AS moving_avg_7d
FROM days d
LEFT JOIN daily ON daily.day = d.day
ORDER BY d.day;
```

The calendar guarantees every day appears; the window function computes the moving average over the zero-filled series (see `sql-window-functions`). Averaging only days *with* sales would overstate the trend.

</details>

**H2.** A `GROUP BY` dashboard over 500 million order lines takes 2 minutes and runs every 5 minutes. Redesign it.

<details>
<summary>Show answer</summary>

Don't recompute history on every refresh. Options: (1) a **summary table** (e.g., revenue per category per day) maintained incrementally — a job aggregates only new or changed rows (by `updated_at` or CDC) and upserts; (2) a **materialized view** with `REFRESH MATERIALIZED VIEW CONCURRENTLY` on a schedule if a full refresh is acceptable; (3) partition the fact table by date so queries prune old partitions; (4) indexes supporting the filter and group columns (or BRIN indexes on append-only timestamp columns); (5) move analytics to a columnar store (ClickHouse, BigQuery, Redshift) fed by CDC if the workload keeps growing. Agree on the freshness requirement with the business — "5-minute-old data" usually allows cheap incremental aggregation.

</details>

## 🛠️ Mini Project — ShopNorth Revenue & Operations Dashboard

**Goal**: Build the SQL behind a real dashboard, correctly handling NULLs, gaps, and grain. 1-2 evenings.

**Build**

1. In the playground: KPIs per payment method (orders, revenue, average order value, cancelled/refunded rate via `FILTER`), top 5 products by revenue, revenue by category with a total row (`UNION ALL` in SQLite, `ROLLUP` in PostgreSQL), orders per customer tier, and coupon usage on sale night.
2. In PostgreSQL with generated data (1M orders via `generate_series`): the zero-filled daily revenue series with a 7-day moving average (H1).
3. Create a `daily_category_revenue` summary table and an incremental refresh query that only processes the last 2 days; compare query times against the raw aggregation.
4. Verify totals: the summary table's totals equal the raw totals for the same period.

**Acceptance criteria**: every metric documents its NULL handling and grain; the verification query returns zero differences.

---

## 🎯 Interview Corner

<div class="callout-interview">

**Q: "What is the difference between WHERE and HAVING?"**

WHERE filters individual rows before aggregation — it reduces the dataset before GROUP BY runs. HAVING filters groups after aggregation. You cannot use aggregate functions in WHERE (they haven't been computed yet at that stage), but you can in HAVING. In practice: always put non-aggregate conditions in WHERE to filter early and reduce the work the aggregation has to do. Only put conditions in HAVING when they reference aggregate results, like HAVING COUNT(*) > 5 or HAVING SUM(total_amount) > 10000. A useful mnemonic: WHERE for rows, HAVING for groups.

</div>

<div class="callout-interview">

**Q: "How does NULL behave inside aggregate functions?"**

All aggregate functions except COUNT(*) ignore NULLs silently. SUM(column) with only NULLs returns NULL, not zero. AVG(column) divides by the count of non-NULL values, not total rows — so AVG over a column with 8 values and 2 NULLs divides by 8, not 10. COUNT(column) counts non-NULLs; COUNT(*) counts all rows. This causes subtle bugs: if you write AVG(some_column) intending the average over all rows, NULLs skew the result. The fix: decide what NULL means, and use COALESCE when it should count as zero — AVG(COALESCE(some_column, 0)) — and COALESCE(SUM(x), 0) when an empty set should report 0.

</div>

<div class="callout-interview">

**Q: "Write a query to find the second highest order total."**

Several approaches. The simplest: SELECT DISTINCT total_amount FROM orders ORDER BY total_amount DESC LIMIT 1 OFFSET 1. With a window function: SELECT total_amount FROM (SELECT total_amount, DENSE_RANK() OVER (ORDER BY total_amount DESC) AS rk FROM orders) t WHERE rk = 2 LIMIT 1. Or with a subquery: SELECT MAX(total_amount) FROM orders WHERE total_amount < (SELECT MAX(total_amount) FROM orders). The window function approach is the most general — it works for the Nth highest for any N and handles ties correctly, and with PARTITION BY it gives the second highest per customer or per month.

</div>

<div class="callout-interview">

**Q: "How do ROLLUP and CUBE differ from regular GROUP BY?"**

Regular GROUP BY produces one row per distinct combination of the grouping columns. ROLLUP produces subtotals — it generates rows for each prefix of the column list plus a grand total. GROUP BY ROLLUP(a, b) gives rows for (a, b), (a), and () — three levels. CUBE generates subtotals for all possible subsets: GROUP BY CUBE(a, b) gives (a, b), (a), (b), and () — 2^n grouping sets. GROUPING SETS lets you specify exactly which groupings you want. All three are used for reports that need several aggregation levels in a single pass. A NULL in the output marks a rolled-up dimension, which you tell apart from real NULL data with the GROUPING() function.

</div>

<div class="callout-interview">

**Q: "How do you calculate a running total in SQL?"**

Use window functions — SUM with an OVER clause and an ORDER BY: SELECT day, revenue, SUM(revenue) OVER (ORDER BY day ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total. The ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW frame means: sum everything from the first row up to and including the current row. Without an explicit frame, the default with ORDER BY is RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW, which treats ties differently — all rows with the same ORDER BY value are included in the current sum. For running totals, ROWS is usually what you want. This is covered in detail in the Window Functions tutorial.

</div>

---

## Your Practice Checklist

- [ ] Calculate total, average, smallest, and largest order for non-cancelled orders
- [ ] Group by category to get revenue per category — join order_items + orders + products + categories
- [ ] Use HAVING to find customers with more than 6 orders
- [ ] Use FILTER (or CASE inside an aggregate) to pivot order counts by status into one row
- [ ] Find the payment method with the highest average order value
- [ ] Combine GROUP BY with ORDER BY CASE for custom tier ordering
- [ ] Use GROUP_CONCAT or STRING_AGG to list the categories each customer bought
- [ ] Explain to someone what happens to NULLs inside COUNT vs SUM

## Related Topics

- `sql-joins` — JOINs that feed data into GROUP BY
- `sql-window-functions` — Running totals, ranking without GROUP BY collapsing rows
- `sql-subqueries-cte` — Using aggregated results as subqueries
- `sql-indexing` — Speeding up GROUP BY with the right indexes

---

<!-- journey-link:start -->

<div class="callout-journey">

🛒 **ShopNorth Journey** — ShopNorth's morning dashboard — revenue per day, average order value, cancellations per payment method — is built with GROUP BY and FILTER on exactly these tables.

**Continue the story:** [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql) · **New here?** [Start the journey](/tutorials/journey-start)

</div>

<!-- journey-link:end -->
