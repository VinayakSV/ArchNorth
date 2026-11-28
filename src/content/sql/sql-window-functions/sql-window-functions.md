# SQL Window Functions — ROW_NUMBER, RANK, LAG, Running Totals

<!-- sdlc-stage:start -->
<div class="sdlc-stage">

📍 **SDLC stage: Design — data model** · ShopNorth uses this in [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql)

</div>
<!-- sdlc-stage:end -->

> **Use the SQL Playground above** — window functions run live against ShopNorth's database (products, customers, orders, order items, reviews). These are the queries that separate junior from senior SQL developers. Master them here.

---

## Table of Contents

1. [What Window Functions Are](#1-what-window-functions-are)
2. [The OVER() Clause — Defining the Window](#2-over-clause)
3. [PARTITION BY — Per-Group Windows](#3-partition-by)
4. [Ranking Functions — ROW_NUMBER, RANK, DENSE_RANK](#4-ranking-functions)
5. [Value Functions — LAG, LEAD, FIRST_VALUE, LAST_VALUE](#5-value-functions)
6. [Aggregate Window Functions — Running Totals, Moving Averages](#6-aggregate-window-functions)
7. [Frame Specification — ROWS vs RANGE](#7-frame-specification)
8. [NTILE — Percentile Buckets](#8-ntile)
9. [Real Interview Problems Solved](#9-real-problems)
10. [Performance Considerations](#10-performance)
11. [Interview Questions](#11-interview-questions)

---

## 1. What Window Functions Are

Window functions compute a value across a set of related rows — the "window" — **without collapsing them into one row**. This is the crucial difference from GROUP BY. Here are ShopNorth's loyalty points both ways:

```
GROUP BY collapses rows:       Window functions keep every row:
┌─────────────────────────┐    ┌─────────────────────────────────────────────┐
│ tier     | total_points │    │ customer | tier     | points | rank_in_tier │
│ platinum | 31,000       │    │ Myra     | platinum | 12,500 | 1            │
│ gold     | 25,200       │    │ Diya     | platinum | 9,800  | 2            │
│ silver   | 12,500       │    │ Dhruv    | platinum | 8,700  | 3            │
│ bronze   | 2,240        │    │ Saanvi   | gold     | 5,100  | 1            │
└─────────────────────────┘    │ Navya    | gold     | 4,600  | 2            │
                               │ ...      | ...      | ...    | ...          │
                               └─────────────────────────────────────────────┘
```

Window functions are evaluated AFTER WHERE, GROUP BY, and HAVING — but BEFORE ORDER BY and LIMIT.

---

## 2. The OVER() Clause — Defining the Window

Every window function requires an `OVER()` clause. Without it, you'd get a regular aggregate.

```sql
-- Regular aggregate (collapses rows)
SELECT AVG(total_amount) FROM orders WHERE status <> 'CANCELLED';   -- one row

-- Window aggregate (keeps all rows)
SELECT
    order_id,
    total_amount,
    ROUND(AVG(total_amount) OVER (), 2)                AS overall_avg,
    ROUND(total_amount - AVG(total_amount) OVER (), 2) AS vs_avg
FROM orders
WHERE status <> 'CANCELLED'
ORDER BY total_amount DESC;
-- Every row gets the same overall_avg (₹4,186.90); original rows preserved
```

`OVER ()` with empty parentheses = the entire result set is the window.

```sql
-- More examples of OVER (): each order's share of all revenue
SELECT
    order_id,
    order_date,
    total_amount,
    ROUND(SUM(total_amount) OVER (), 2)                         AS total_revenue,
    COUNT(*) OVER ()                                            AS total_orders,
    ROUND(100.0 * total_amount / SUM(total_amount) OVER (), 2) AS pct_of_revenue
FROM orders
WHERE status <> 'CANCELLED'
ORDER BY total_amount DESC
LIMIT 15;
-- The biggest order (₹18,396) is 3.92% of all revenue
```

---

## 3. PARTITION BY — Per-Group Windows

`PARTITION BY` divides rows into groups (partitions). The window function resets for each partition.

```sql
-- Each product's price next to its category's average, all rows kept
SELECT
    cat.name AS category,
    p.name,
    p.price,
    ROUND(AVG(p.price) OVER (PARTITION BY p.category_id))           AS category_avg,
    ROUND(p.price - AVG(p.price) OVER (PARTITION BY p.category_id)) AS vs_category_avg
FROM products p
JOIN categories cat ON cat.category_id = p.category_id
ORDER BY category, p.price DESC;
```

```sql
-- Count customers per tier, with every customer row still visible
SELECT
    first_name || ' ' || last_name AS customer,
    tier,
    loyalty_points,
    COUNT(*)            OVER (PARTITION BY tier) AS customers_in_tier,
    SUM(loyalty_points) OVER (PARTITION BY tier) AS tier_points,
    ROUND(100.0 * loyalty_points / SUM(loyalty_points) OVER (PARTITION BY tier), 1) AS pct_of_tier_points
FROM customers
ORDER BY tier, loyalty_points DESC;
-- Myra Joshi holds 40.3% of all platinum points
```

---

## 4. Ranking Functions — ROW_NUMBER, RANK, DENSE_RANK

The three ranking functions behave differently when values tie:

```
Values to rank: 100, 100, 80, 70, 70, 50

ROW_NUMBER:  1, 2, 3, 4, 5, 6   ← always unique, arbitrary tiebreaking
RANK:        1, 1, 3, 4, 4, 6   ← ties get same rank, skips numbers
DENSE_RANK:  1, 1, 2, 3, 3, 4   ← ties get same rank, no gaps
```

### ROW_NUMBER — unique sequential number

```sql
-- Number every order in the sequence it was placed
SELECT
    ROW_NUMBER() OVER (ORDER BY order_date, order_id) AS seq,
    order_id,
    order_date,
    status,
    total_amount
FROM orders
WHERE status <> 'CANCELLED'
ORDER BY order_date, order_id;
```

### RANK vs DENSE_RANK — handle ties differently

```sql
SELECT
    name,
    price,
    RANK()       OVER (ORDER BY price DESC) AS rank_with_gaps,
    DENSE_RANK() OVER (ORDER BY price DESC) AS rank_no_gaps,
    ROW_NUMBER() OVER (ORDER BY price DESC) AS row_num
FROM products
ORDER BY price DESC
LIMIT 12;
-- Smartwatch and Wi-Fi 6 Router tie at ₹4,999: both get RANK 7 and DENSE_RANK 7.
-- The next product gets RANK 9 (a gap) but DENSE_RANK 8 (no gap).
-- ROW_NUMBER gives the tied pair 7 and 8, in no guaranteed order.
```

### RANK per partition — the "top N per group" pattern

```sql
-- Rank customers within each tier by loyalty points
SELECT
    first_name || ' ' || last_name AS customer,
    tier,
    loyalty_points,
    RANK() OVER (
        PARTITION BY tier
        ORDER BY loyalty_points DESC
    ) AS rank_in_tier
FROM customers
ORDER BY tier, rank_in_tier;
-- Four bronze customers have 0 points; they all share rank 11
```

### Get top 1 per group using ROW_NUMBER

```sql
-- Each customer's first order: how did new customers start?
SELECT customer, order_date, payment_method, coupon_code, total_amount
FROM (
    SELECT
        c.first_name || ' ' || c.last_name AS customer,
        o.order_date,
        o.payment_method,
        o.coupon_code,
        o.total_amount,
        ROW_NUMBER() OVER (
            PARTITION BY o.customer_id
            ORDER BY o.order_date, o.order_id
        ) AS rn
    FROM orders o
    JOIN customers c ON c.customer_id = o.customer_id
) t
WHERE rn = 1
ORDER BY order_date;
-- 25 first orders; 7 of them used the WELCOME100 coupon
```

<div class="callout-tip">

**ROW_NUMBER vs RANK for top-N**: Use `ROW_NUMBER()` when you want exactly N rows per group, and make the `ORDER BY` unique (add `order_id`) so the result is the same on every run. Use `RANK()` or `DENSE_RANK()` when you want all tied rows included. The pattern `WHERE rn = 1` on a ROW_NUMBER subquery is the most common window function pattern in SQL interviews.

</div>

---

## 5. Value Functions — LAG, LEAD, FIRST_VALUE, LAST_VALUE

These functions access row values from different positions in the window.

### LAG — access the previous row's value

```sql
-- How many days did each customer wait between orders?
SELECT
    c.first_name AS customer,
    o.order_id,
    o.order_date,
    LAG(o.order_date) OVER (
        PARTITION BY o.customer_id
        ORDER BY o.order_date
    ) AS previous_order,
    ROUND(julianday(o.order_date) - julianday(LAG(o.order_date) OVER (
        PARTITION BY o.customer_id
        ORDER BY o.order_date
    )), 1) AS days_since_previous
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
WHERE o.status <> 'CANCELLED'
ORDER BY o.customer_id, o.order_date;
-- Averaged over all repeat orders: customers come back after 16.9 days
```

`julianday()` is SQLite's way to subtract dates; in PostgreSQL, subtracting two timestamps gives an interval directly.

LAG default offset = 1 (previous row). The second argument changes the offset, and the third is a default for when there's no such row:

```sql
SELECT
    customer_id,
    order_id,
    total_amount,
    LAG(total_amount, 2)    OVER (PARTITION BY customer_id ORDER BY order_date) AS two_orders_back,
    LAG(total_amount, 1, 0) OVER (PARTITION BY customer_id ORDER BY order_date) AS previous_or_zero
FROM orders
ORDER BY customer_id, order_date;
-- previous_or_zero is 0 instead of NULL on each customer's first order
```

### LEAD — access the next row's value

```sql
-- Sale night, 7 November 2026: how quickly did the next order arrive?
SELECT
    order_id,
    substr(order_date, 12)                                     AS placed_at,
    LEAD(substr(order_date, 12)) OVER (ORDER BY order_date, order_id) AS next_order_at,
    ROUND((julianday(LEAD(order_date) OVER (ORDER BY order_date, order_id))
           - julianday(order_date)) * 24 * 60)                AS minutes_to_next
FROM orders
WHERE date(order_date) = '2026-11-07'
ORDER BY order_date, order_id;
-- 22 orders between 20:00 and 20:54, one every 2-3 minutes; the last row has no next order (NULL)
```

### FIRST_VALUE and LAST_VALUE

```sql
-- For each product, name the cheapest and the priciest product in its category
SELECT
    cat.name AS category,
    p.name,
    p.price,
    FIRST_VALUE(p.name) OVER (
        PARTITION BY p.category_id
        ORDER BY p.price
        ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
    ) AS cheapest_in_category,
    LAST_VALUE(p.name) OVER (
        PARTITION BY p.category_id
        ORDER BY p.price
        ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
    ) AS priciest_in_category
FROM products p
JOIN categories cat ON cat.category_id = p.category_id
ORDER BY category, p.price;
```

`MIN`/`MAX OVER` would give the cheapest and highest *prices*; `FIRST_VALUE`/`LAST_VALUE` return another column (here the name) from the first or last row.

<div class="callout-warn">

**LAST_VALUE frame trap**: with an `ORDER BY` and no frame, the default frame is `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`, so `LAST_VALUE` only looks up to the current row (and its ties). To get the actual last value in the partition, you MUST specify `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`. This is one of the most common window function bugs.

</div>

See the bug for yourself:

```sql
-- BUG: no frame, so "priciest" is just each row's own name
SELECT p.name, p.price,
       LAST_VALUE(p.name) OVER (PARTITION BY p.category_id ORDER BY p.price) AS buggy_priciest
FROM products p
JOIN categories cat ON cat.category_id = p.category_id
WHERE cat.name = 'Kitchen Appliances'
ORDER BY p.price;
-- Expected "RO Water Purifier" on every row; got the kettle on the kettle row, the cooktop on the cooktop row, ...
```

---

## 6. Aggregate Window Functions — Running Totals, Moving Averages

Any aggregate function (SUM, AVG, COUNT, MIN, MAX) can be used as a window function with OVER().

### Running total (cumulative sum)

```sql
-- Cumulative revenue as orders come in
SELECT
    order_id,
    order_date,
    total_amount,
    ROUND(SUM(total_amount) OVER (
        ORDER BY order_date, order_id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ), 2) AS cumulative_revenue,
    COUNT(*) OVER (
        ORDER BY order_date, order_id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS cumulative_orders
FROM orders
WHERE status <> 'CANCELLED'
ORDER BY order_date, order_id
LIMIT 20;
```

### Running total per partition

```sql
-- Each customer's lifetime spend so far, order by order
SELECT
    c.first_name || ' ' || c.last_name AS customer,
    o.order_date,
    o.total_amount,
    ROUND(SUM(o.total_amount) OVER (
        PARTITION BY o.customer_id
        ORDER BY o.order_date, o.order_id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ), 2) AS lifetime_spend_so_far
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
WHERE o.status <> 'CANCELLED'
ORDER BY c.last_name, o.order_date;
```

Combine it with `ROW_NUMBER` to answer a real marketing question: *when did each customer cross ₹10,000 in lifetime spend?*

```sql
WITH running AS (
    SELECT customer_id, order_id, order_date,
           SUM(total_amount) OVER (
               PARTITION BY customer_id
               ORDER BY order_date, order_id
               ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
           ) AS spend_so_far
    FROM orders
    WHERE status <> 'CANCELLED'
),
crossed AS (
    SELECT *,
           ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date, order_id) AS rn
    FROM running
    WHERE spend_so_far >= 10000           -- only the orders at or past the milestone...
)
SELECT c.first_name || ' ' || c.last_name AS customer,
       c.tier,
       cr.order_date                      AS crossed_10k_on
FROM crossed cr
JOIN customers c ON c.customer_id = cr.customer_id
WHERE cr.rn = 1                           -- ...and the first of them
ORDER BY cr.order_date;
-- 19 customers; sale night pushed six of them past the milestone
```

### Moving average (rolling N-row window)

```sql
-- Daily revenue with a 3-day moving average
WITH daily AS (
    SELECT date(order_date)            AS day,
           ROUND(SUM(total_amount), 2) AS revenue
    FROM orders
    WHERE status <> 'CANCELLED'
    GROUP BY date(order_date)
)
SELECT
    day,
    revenue,
    ROUND(AVG(revenue) OVER (
        ORDER BY day
        ROWS BETWEEN 2 PRECEDING AND CURRENT ROW   -- ← 3-row window
    )) AS moving_avg_3
FROM daily
ORDER BY day;
-- Sale night's ₹1,00,211.90 lifts the average for three rows: 7, 8 and 9 November
```

`ROWS BETWEEN 2 PRECEDING` means "this row and the 2 rows before it". Here a row is a day *that had orders*: days with no orders don't exist in `daily`, so the window can stretch over more than 3 calendar days. Section 7 shows the calendar-day version.

---

## 7. Frame Specification — ROWS vs RANGE

The frame defines which rows within the partition are included in the window calculation for each row.

```
Default (when ORDER BY present): RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
Common override:                  ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
Moving window:                    ROWS BETWEEN 2 PRECEDING AND CURRENT ROW
Entire partition:                 ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
Centered window:                  ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING
```

### ROWS vs RANGE — the tie-handling difference

```sql
-- Running total by DAY from 6 November. Sale night has 21 orders on the same day,
-- so ORDER BY date(order_date) has lots of ties:
SELECT
    order_id,
    date(order_date) AS day,
    total_amount,
    ROUND(SUM(total_amount) OVER (
        ORDER BY date(order_date)
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ), 2) AS running_sum_rows,
    ROUND(SUM(total_amount) OVER (
        ORDER BY date(order_date)
        RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ), 2) AS running_sum_range
FROM orders
WHERE status <> 'CANCELLED'
  AND date(order_date) BETWEEN '2026-11-06' AND '2026-11-08'
ORDER BY order_date, order_id;
-- ROWS: grows order by order (12,797.20, 15,044.50, ...)
-- RANGE: every sale-night row shows the same 1,02,210.90, the total up to the END of that day,
--        because rows with the same ORDER BY value are "peers" and enter the frame together
```

### RANGE with an offset — a true calendar window

`RANGE` with a number measures distance in the `ORDER BY` value instead of counting rows. Order by the date as a number and `RANGE BETWEEN 6 PRECEDING AND CURRENT ROW` means "the last 7 calendar days", whether or not every day had orders:

```sql
WITH daily AS (
    SELECT date(order_date)            AS day,
           ROUND(SUM(total_amount), 2) AS revenue
    FROM orders
    WHERE status <> 'CANCELLED'
    GROUP BY date(order_date)
)
SELECT
    day,
    revenue,
    ROUND(AVG(revenue) OVER (
        ORDER BY day
        ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
    )) AS avg_last_7_order_days,
    ROUND(SUM(revenue) OVER (
        ORDER BY julianday(day)
        RANGE BETWEEN 6 PRECEDING AND CURRENT ROW
    ) / 7.0) AS avg_last_7_calendar_days
FROM daily
ORDER BY day DESC
LIMIT 10;
-- On 5 November the two disagree: ₹4,355 (7 order-days back to 27 October)
-- vs ₹2,513 (30 October-5 November, with the quiet days counted as zero)
```

Divide by 7.0 rather than using `AVG`: `AVG` would divide by the number of days that had orders. In PostgreSQL, write the frame with a date interval: `ORDER BY day RANGE BETWEEN INTERVAL '6 days' PRECEDING AND CURRENT ROW`.

---

## 8. NTILE — Percentile Buckets

`NTILE(n)` divides rows into n approximately equal buckets.

```sql
-- Divide the 25 buyers into quartiles by lifetime spend
WITH spend AS (
    SELECT c.customer_id,
           c.first_name || ' ' || c.last_name AS customer,
           c.tier,
           SUM(o.total_amount) AS lifetime_spend
    FROM customers c
    JOIN orders o ON o.customer_id = c.customer_id
    WHERE o.status <> 'CANCELLED'
    GROUP BY c.customer_id, c.first_name, c.last_name, c.tier
)
SELECT
    customer,
    tier,
    lifetime_spend,
    NTILE(4) OVER (ORDER BY lifetime_spend) AS quartile,
    CASE NTILE(4) OVER (ORDER BY lifetime_spend)
        WHEN 1 THEN 'Bottom 25%'
        WHEN 2 THEN '25-50%'
        WHEN 3 THEN '50-75%'
        WHEN 4 THEN 'Top 25%'
    END AS quartile_label
FROM spend
ORDER BY lifetime_spend DESC;
-- 25 rows don't split evenly: the first bucket gets 7, the others 6
```

```sql
-- Split the catalog into 3 price bands
SELECT
    name,
    price,
    CASE NTILE(3) OVER (ORDER BY price)
        WHEN 1 THEN 'Budget'
        WHEN 2 THEN 'Mid-range'
        WHEN 3 THEN 'Premium'
    END AS price_band
FROM products
ORDER BY price DESC;
-- Look at ₹3,999: the Mechanical Keyboard is Mid-range, the BLDC Ceiling Fan is Premium
```

<div class="callout-warn">

**NTILE splits by row count, not by value.** Equal values can land in different buckets, as the two ₹3,999 products do above, and which one goes where can change between runs. When equal values must share a bucket, use fixed thresholds in a `CASE`, or `PERCENT_RANK()` / `CUME_DIST()`, which give tied rows the same value.

</div>

---

## 9. Real Interview Problems Solved

### Problem 1: "Find the top 3 best-selling products in each category, ties included"

```sql
WITH product_units AS (
    SELECT p.product_id,
           p.name,
           cat.name         AS category,
           SUM(oi.quantity) AS units
    FROM order_items oi
    JOIN orders     o   ON o.order_id      = oi.order_id
    JOIN products   p   ON p.product_id    = oi.product_id
    JOIN categories cat ON cat.category_id = p.category_id
    WHERE o.status <> 'CANCELLED'
    GROUP BY p.product_id, p.name, cat.name
)
SELECT category, name, units, rnk
FROM (
    SELECT *,
           RANK() OVER (PARTITION BY category ORDER BY units DESC) AS rnk
    FROM product_units
) ranked
WHERE rnk <= 3
ORDER BY category, rnk, name;
-- Computer Accessories: USB-C Cable and Wireless Mouse tie at 21 units, both rank 1.
-- ROW_NUMBER would have silently dropped one of them from first place.
```

### Problem 2: "Show month-over-month revenue change"

```sql
WITH monthly_revenue AS (
    SELECT
        strftime('%Y-%m', order_date) AS month,
        ROUND(SUM(total_amount), 2)   AS revenue
    FROM orders
    WHERE status <> 'CANCELLED'
    GROUP BY strftime('%Y-%m', order_date)
)
SELECT
    month,
    revenue,
    LAG(revenue) OVER (ORDER BY month)                     AS prev_month_revenue,
    ROUND(revenue - LAG(revenue) OVER (ORDER BY month), 2) AS absolute_change,
    ROUND((revenue - LAG(revenue) OVER (ORDER BY month))
          * 100.0 / LAG(revenue) OVER (ORDER BY month), 1) AS pct_change
FROM monthly_revenue
ORDER BY month;
-- November: +30.0%, but only 9 days of November exist in the data, and sale night alone
-- is ₹1,00,211.90 of it. Say so before anyone reads it as a trend.
```

No `CASE` is needed for the first month: `LAG` returns NULL there, and any arithmetic with NULL is NULL.

### Problem 3: "Rank products by sell-through and show each one's percentile"

Sell-through = units sold ÷ (units sold + units still on hand). It tells the buying team what to restock first.

```sql
WITH sold AS (
    SELECT oi.product_id, SUM(oi.quantity) AS units_sold
    FROM order_items oi
    JOIN orders o ON o.order_id = oi.order_id
    WHERE o.status <> 'CANCELLED'
    GROUP BY oi.product_id
),
rates AS (
    SELECT p.sku,
           COALESCE(sd.units_sold, 0) AS units_sold,
           s.on_hand,
           1.0 * COALESCE(sd.units_sold, 0) / (COALESCE(sd.units_sold, 0) + s.on_hand) AS sell_through
    FROM products p
    JOIN stock s     ON s.product_id  = p.product_id
    LEFT JOIN sold sd ON sd.product_id = p.product_id
)
SELECT sku,
       units_sold,
       on_hand,
       ROUND(100 * sell_through, 1)                           AS sell_through_pct,
       RANK()         OVER (ORDER BY sell_through DESC)       AS rank_by_sell_through,
       ROUND(PERCENT_RANK() OVER (ORDER BY sell_through), 2) AS percentile
FROM rates
ORDER BY sell_through DESC;
-- The non-stick tawa sold out (100%): restock it first
```

### Problem 4: "For each order, show its position in the customer's history"

```sql
SELECT
    c.first_name || ' ' || c.last_name AS customer,
    o.order_date,
    o.total_amount,
    ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.order_date, o.order_id) AS order_seq,
    FIRST_VALUE(o.total_amount) OVER (
        PARTITION BY o.customer_id
        ORDER BY o.order_date, o.order_id
        ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
    ) AS first_order_value,
    MAX(o.total_amount) OVER (PARTITION BY o.customer_id) AS biggest_order,
    ROUND(o.total_amount * 100.0 / SUM(o.total_amount) OVER (PARTITION BY o.customer_id), 1) AS pct_of_lifetime_spend
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
WHERE o.status <> 'CANCELLED'
ORDER BY o.customer_id, o.order_date
LIMIT 20;
```

---

## 10. Performance Considerations

**1. `WHERE` runs before the window, so a filter in the same query changes the result.** That's what you want when the filter defines the population (only non-cancelled orders). It's a bug when you only meant to *display* fewer rows:

```sql
-- BUG: the moving average for 1 November only sees 1 November
WITH daily AS (
    SELECT date(order_date) AS day, ROUND(SUM(total_amount), 2) AS revenue
    FROM orders
    WHERE status <> 'CANCELLED'
    GROUP BY date(order_date)
)
SELECT day, revenue,
       ROUND(AVG(revenue) OVER (ORDER BY day ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)) AS moving_avg_3
FROM daily
WHERE day >= '2026-11-01'           -- removes the October rows the window needed
ORDER BY day;
-- 1 November shows 5,497 (itself only); the correct value is 3,898
```

```sql
-- FIX: compute the window over everything, then filter the output
WITH daily AS (
    SELECT date(order_date) AS day, ROUND(SUM(total_amount), 2) AS revenue
    FROM orders
    WHERE status <> 'CANCELLED'
    GROUP BY date(order_date)
),
smoothed AS (
    SELECT day, revenue,
           ROUND(AVG(revenue) OVER (ORDER BY day ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)) AS moving_avg_3
    FROM daily
)
SELECT * FROM smoothed
WHERE day >= '2026-11-01'
ORDER BY day;
```

For speed, the same rule works in reverse: in PostgreSQL, a filter on the outer query can only be pushed below the window when it's on a `PARTITION BY` column (dropping whole partitions doesn't change the others). Any other outer filter runs after the window has processed every row.

**2. Windows with the same definition are computed together.** PostgreSQL sorts once for all window functions that share the same `PARTITION BY` / `ORDER BY`, so listing `SUM(...) OVER (...)` and `AVG(...) OVER (...)` with identical clauses doesn't double the work. Different window definitions can each need their own sort.

**3. Named windows avoid repetition** (PostgreSQL, MySQL 8, SQLite 3.28+):

```sql
SELECT
    order_id,
    customer_id,
    total_amount,
    SUM(total_amount)          OVER w AS running_sum,
    ROUND(AVG(total_amount) OVER w, 2) AS running_avg,
    COUNT(*)                   OVER w AS running_count
FROM orders
WHERE status <> 'CANCELLED'
WINDOW w AS (PARTITION BY customer_id ORDER BY order_date, order_id
             ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
ORDER BY customer_id, order_date;
```

**4. An index on the `PARTITION BY` + `ORDER BY` columns removes the sort.** You can watch it happen in the playground:

```sql
-- Before: SQLite plans a sort ("USE TEMP B-TREE FOR ORDER BY")
EXPLAIN QUERY PLAN
SELECT order_id,
       ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date) AS order_seq
FROM orders;
```

```sql
-- After: the index already holds rows in (customer_id, order_date) order, so the sort is gone
CREATE INDEX IF NOT EXISTS idx_orders_customer_date ON orders(customer_id, order_date);

EXPLAIN QUERY PLAN
SELECT order_id,
       ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date) AS order_seq
FROM orders;
```

In PostgreSQL, compare `EXPLAIN ANALYZE` output: the `Sort` node under `WindowAgg` disappears.

---

<!-- practice-pack -->

## 🏢 Real-World Scenarios

<div class="callout-scenario">

**Scenario**: A sales leaderboard uses `ROW_NUMBER()` to award prizes to the "top 3 agents". Two agents tie for third place, and one is excluded arbitrarily — and differently each time the query runs. **Decision**: `ROW_NUMBER()` breaks ties arbitrarily (non-deterministic unless the `ORDER BY` is unique). Use `RANK()` or `DENSE_RANK()` when ties must share a position, or add a deterministic tie-breaker (earliest achievement time, then agent ID) when exactly N winners are required — and document the rule.

</div>

<div class="callout-scenario">

**Scenario**: A "latest status per order" query uses a correlated subquery `WHERE updated_at = (SELECT MAX(updated_at) ...)` over a 200M-row events table and takes minutes; it also returns duplicates when two events share a timestamp. **Decision**: Use `ROW_NUMBER() OVER (PARTITION BY order_id ORDER BY updated_at DESC, event_id DESC)` and keep `rn = 1` — one pass, deterministic ties — backed by an index on `(order_id, updated_at DESC)`. In PostgreSQL, `DISTINCT ON (order_id)` is an equally good idiom.

</div>

## 🏋️ Practice Assignments

Run these in the **SQL Playground** above.

### 🟢 Low — Build the reflexes

**L1.** Rank all products by price (highest first), showing ROW_NUMBER, RANK, and DENSE_RANK side by side. Which prices tie?

<details>
<summary>Show answer</summary>

```sql
SELECT name, price,
       ROW_NUMBER() OVER (ORDER BY price DESC) AS row_num,
       RANK()       OVER (ORDER BY price DESC) AS rnk,
       DENSE_RANK() OVER (ORDER BY price DESC) AS dense_rnk
FROM products
ORDER BY price DESC;
```

Six prices tie: ₹4,999, ₹3,999, ₹3,499, ₹2,499, ₹1,499 and ₹899 (two products each). After each tie, `RANK` skips a number and `DENSE_RANK` doesn't, so by the bottom of the list `RANK` reaches 28 but `DENSE_RANK` only 22.

</details>

**L2.** For each customer, show each order with the date of their previous order.

<details>
<summary>Show answer</summary>

```sql
SELECT customer_id, order_id, order_date,
       LAG(order_date) OVER (PARTITION BY customer_id ORDER BY order_date) AS previous_order
FROM orders
ORDER BY customer_id, order_date;
```

</details>

**L3.** Show each order's total and the customer's lifetime total (all their non-cancelled orders) on every row.

<details>
<summary>Show answer</summary>

```sql
SELECT order_id, customer_id, total_amount,
       SUM(total_amount) OVER (PARTITION BY customer_id) AS customer_lifetime_total
FROM orders
WHERE status <> 'CANCELLED';
```

Unlike `GROUP BY`, the window keeps every row.

</details>

### 🟡 Medium — Apply it

**M1.** Top 2 orders by value for each payment method (ties broken by order ID).

<details>
<summary>Show answer</summary>

```sql
WITH ranked AS (
  SELECT payment_method, order_id, total_amount,
         ROW_NUMBER() OVER (PARTITION BY payment_method
                            ORDER BY total_amount DESC, order_id) AS rn
  FROM orders
  WHERE status <> 'CANCELLED'
)
SELECT payment_method, order_id, total_amount
FROM ranked
WHERE rn <= 2
ORDER BY payment_method, rn;
```

Window functions can't be used in `WHERE` directly — compute them in a CTE/subquery first. The two biggest orders overall were both paid by UPI.

</details>

**M2.** Running total of revenue in the order the orders were placed, plus each order's percentage of its day's revenue.

<details>
<summary>Show answer</summary>

```sql
SELECT order_id, order_date, total_amount,
       ROUND(SUM(total_amount) OVER (ORDER BY order_date, order_id
                                     ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW), 2) AS running_total,
       ROUND(100.0 * total_amount / SUM(total_amount) OVER (PARTITION BY date(order_date)), 1) AS pct_of_day
FROM orders
WHERE status <> 'CANCELLED'
ORDER BY order_date, order_id;
```

The explicit `ROWS` frame (and a unique ordering) avoids `RANGE` treating tied timestamps as one peer group. On a day with a single order, `pct_of_day` is 100.

</details>

**M3.** Split the customers who have ordered into 4 quartiles by lifetime spend, and show the min/max spend of each quartile.

<details>
<summary>Show answer</summary>

```sql
WITH spend AS (
  SELECT customer_id, SUM(total_amount) AS lifetime_spend
  FROM orders
  WHERE status <> 'CANCELLED'
  GROUP BY customer_id
),
q AS (
  SELECT customer_id, lifetime_spend,
         NTILE(4) OVER (ORDER BY lifetime_spend) AS quartile
  FROM spend
)
SELECT quartile, COUNT(*) AS customers,
       MIN(lifetime_spend) AS min_spend, MAX(lifetime_spend) AS max_spend
FROM q
GROUP BY quartile
ORDER BY quartile;
```

The top quartile starts at ₹26,686.10. With 25 buyers the buckets hold 7, 6, 6 and 6.

</details>

### 🔴 High — Think like a senior

**H1.** Find "streaks": for each customer, the longest run of consecutive **months** in which they placed at least one (non-cancelled) order.

<details>
<summary>Show answer</summary>

The gaps-and-islands technique: consecutive months minus a row number produce the same "group key".

```sql
WITH months AS (
  SELECT DISTINCT customer_id,
         CAST(strftime('%Y', order_date) AS INTEGER) * 12
           + CAST(strftime('%m', order_date) AS INTEGER) AS month_idx
  FROM orders
  WHERE status <> 'CANCELLED'
),
grouped AS (
  SELECT customer_id, month_idx,
         month_idx - ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY month_idx) AS island
  FROM months
),
streaks AS (
  SELECT customer_id, island, COUNT(*) AS streak_len
  FROM grouped
  GROUP BY customer_id, island
)
SELECT c.first_name || ' ' || c.last_name AS customer,
       MAX(s.streak_len) AS longest_streak_months
FROM streaks s
JOIN customers c ON c.customer_id = s.customer_id
GROUP BY s.customer_id, c.first_name, c.last_name
ORDER BY longest_streak_months DESC, customer;
```

The data covers August to November 2026, so 4 is the maximum, and five customers ordered in every month. A customer who ordered in August, September and November gets 2, not 3: the gap in October starts a new island. In PostgreSQL, compute `month_idx` with `EXTRACT(YEAR ...) * 12 + EXTRACT(MONTH ...)`. The same pattern finds login streaks, consecutive failed payments, or outage windows.

</details>

**H2.** A query computes `ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at DESC)` over 300M rows to get each customer's latest order, and it spills to disk. Optimize it.

<details>
<summary>Show answer</summary>

(1) Add a composite index on `(customer_id, created_at DESC)` so PostgreSQL can read rows pre-sorted per partition (no big sort). (2) Filter first: if only active customers or a date range matter, apply that before the window. (3) Alternatives: `DISTINCT ON (customer_id) ... ORDER BY customer_id, created_at DESC` using the same index; or a `LATERAL` subquery per customer with `LIMIT 1` (fast when the customer list is small and indexed). (4) If this is a frequent need, maintain a `customer_latest_order` table updated on insert (trigger or application logic) instead of recomputing. (5) Check `work_mem` for the sort if a sort remains unavoidable. Confirm each change with `EXPLAIN (ANALYZE, BUFFERS)`.

</details>

## 🛠️ Mini Project — Analytics Queries an Interviewer Would Ask

**Goal**: A portfolio of window-function solutions to classic analytics problems. 1-2 evenings.

**Build** (playground first, then PostgreSQL with 1M generated rows):

1. Top N per group (top 3 customers by spend in each city) with deterministic ties.
2. Month-over-month revenue growth with `LAG`, including the percentage change.
3. 7-day moving average of daily orders (with a zero-filled calendar in PostgreSQL).
4. First and last order per customer with `FIRST_VALUE`/`LAST_VALUE` (fix the default frame pitfall).
5. Gaps-and-islands: longest monthly ordering streak (H1).
6. Percentile buckets with `NTILE` and a median with `PERCENTILE_CONT` (PostgreSQL).
7. Deduplication: keep the latest record per key with `ROW_NUMBER` and delete the rest (in a transaction, verifying counts first).

**Acceptance criteria**: each query has a comment stating the business question, the partition/order/frame used, and an index that supports it; `EXPLAIN` output saved for the three heaviest.

---

## 🎯 Interview Corner

<div class="callout-interview">

**Q: "What is the difference between ROW_NUMBER, RANK, and DENSE_RANK?"**

All three assign numbers to rows within a window, but they handle ties differently. ROW_NUMBER assigns a unique sequential integer to every row — no ties are possible. For two rows with the same value, the order between them is arbitrary and can change between runs, so add a unique tie-breaker column to the ORDER BY. RANK assigns the same number to tied rows but then skips ranks: if positions 1 and 2 tie, both get rank 1 and the next row gets rank 3 — there's no rank 2. DENSE_RANK also assigns the same number to tied rows but doesn't skip: both tied rows get rank 1, and the next row gets rank 2. In interviews: use ROW_NUMBER when you need exactly one row per partition (top-1 queries). Use RANK or DENSE_RANK when ties should be visible and 'top N' means 'all rows with value in top N range.'

</div>

<div class="callout-interview">

**Q: "How do you calculate a running total in PostgreSQL?"**

Use SUM as a window function with an ORDER BY and a frame specification: SUM(total_amount) OVER (ORDER BY order_date, order_id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW). The OVER clause defines the window, ORDER BY determines the accumulation order, and the frame ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW means 'sum from the first row up to and including the current row.' For running totals per group — say, each customer's lifetime spend so far — add PARTITION BY customer_id before ORDER BY. I'd emphasise the difference between ROWS and RANGE: with duplicate values in the ORDER BY column, RANGE adds all tied rows at once (order by day, and every order on the same day shows the end-of-day total), while ROWS accumulates one row at a time. For running totals, ROWS with a unique ordering is usually what you want.

</div>

<div class="callout-interview">

**Q: "How would you find the employee with the highest salary in each department?"**

The standard pattern uses ROW_NUMBER in a subquery or CTE: assign ROW_NUMBER() OVER (PARTITION BY department_id ORDER BY salary DESC) AS rn to each row, then filter WHERE rn = 1 in the outer query. This returns exactly one row per department — arbitrary tiebreaking if two employees share the top salary. If you want all tied employees at the top, use RANK() instead and filter WHERE rn = 1 — RANK gives both tied employees rank 1. In production code I'd write it as a CTE for readability: WITH ranked AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY dept ORDER BY salary DESC) AS rn FROM employees), then SELECT * FROM ranked WHERE rn = 1.

</div>

<div class="callout-interview">

**Q: "Explain the LAST_VALUE pitfall and how to fix it."**

LAST_VALUE with a default frame returns not what most people expect. The default frame is RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW — which means 'from the start of the partition up to and including the current row.' For the first row, the last value in that frame is the first row itself. For the second row, the last value is the second row itself. You never see the actual last value in the partition unless you're on the last row. The fix is to specify the frame explicitly as ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING — this makes the window the entire partition, so LAST_VALUE always returns the actual last row's value. This is one of those SQL gotchas that trips up even experienced developers.

</div>

<div class="callout-interview">

**Q: "What is the difference between GROUP BY and window functions?"**

GROUP BY collapses multiple rows into one summary row per group — you lose the individual row data. Window functions compute values across related rows but return one result row for every input row — the original rows are preserved. So: GROUP BY for 'give me one revenue figure per category', window functions for 'show each order line with its category's total revenue alongside it'. Window functions also enable things that GROUP BY can't: comparing each row to the group average, assigning sequential numbers within groups, accessing adjacent rows (LAG/LEAD), and computing running totals. They're evaluated after WHERE and GROUP BY but before LIMIT — you can't reference a window function alias in WHERE, but you can in a wrapping subquery.

</div>

---

## Your Practice Checklist

- [ ] Write ROW_NUMBER, RANK, and DENSE_RANK on the same query — observe the difference on tied prices
- [ ] Use PARTITION BY tier to rank customers within their tier by loyalty points
- [ ] Use LAG to show how many days each customer waited between orders
- [ ] Compute a running total of revenue ordered by order_date
- [ ] Build the "top 1 per group" query: each customer's first order
- [ ] Use NTILE(4) to divide buyers into quartiles by lifetime spend
- [ ] Reproduce the LAST_VALUE bug, then fix it with the correct ROWS BETWEEN frame
- [ ] Use WINDOW w AS (...) syntax to define a named window reused in multiple functions

## Related Topics

- `sql-subqueries-cte` — CTEs are the natural wrapper for window function results
- `sql-aggregates` — GROUP BY for when you DO want to collapse rows
- `sql-indexing` — PARTITION BY and ORDER BY columns should be indexed

---

<!-- journey-link:start -->

<div class="callout-journey">

🛒 **ShopNorth Journey** — ShopNorth ranks its best-selling products per category with RANK and ROW_NUMBER.

**Continue the story:** [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql) · **New here?** [Start the journey](/tutorials/journey-start)

</div>

<!-- journey-link:end -->
