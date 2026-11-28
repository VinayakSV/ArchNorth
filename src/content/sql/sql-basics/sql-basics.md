# SQL Basics — SELECT, WHERE, ORDER BY

<!-- sdlc-stage:start -->
<div class="sdlc-stage">

📍 **SDLC stage: Design — data model** · ShopNorth uses this in [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql)

</div>
<!-- sdlc-stage:end -->

> **Use the SQL Playground above** to run every query in this tutorial against a small copy of **ShopNorth's database** — 28 products, 30 customers, 117 orders (including the Diwali sale night), 173 order items, and 58 reviews.

---

## Table of Contents

1. [Why PostgreSQL Specifically](#1-why-postgresql)
2. [The ShopNorth Database — Schema](#2-the-shopnorth-schema)
3. [SELECT — Reading Data](#3-select)
4. [WHERE — Filtering Rows](#4-where)
5. [ORDER BY — Sorting Results](#5-order-by)
6. [LIMIT and OFFSET — Pagination](#6-limit-offset)
7. [Column Expressions — Arithmetic and Aliases](#7-expressions-aliases)
8. [String Functions](#8-string-functions)
9. [Date and Time Functions](#9-date-time)
10. [CASE — Conditional Logic](#10-case)
11. [NULL — The Three-Valued Logic](#11-null)
12. [PostgreSQL Data Types — Reference](#12-data-types)
13. [Best Practices and Gotchas](#13-best-practices)

---

## 1. Why PostgreSQL Specifically

SQL is a standard but every database implements it with different extensions and behaviour. PostgreSQL is the industry choice for serious backend work — and it's what ShopNorth runs in production (Chapter 4) — because:

| Feature | PostgreSQL | MySQL | SQLite |
|---------|-----------|-------|--------|
| Full ACID compliance | ✅ | Partial (MyISAM) | ✅ |
| Window functions | ✅ Full | ✅ (8.0+) | ✅ (3.25+) |
| JSON / JSONB support | ✅ Native, indexed | ✅ Basic | ⚠️ Limited |
| Advanced indexing (GIN, GiST, BRIN) | ✅ | ❌ | ❌ |
| Full-text search | ✅ Built-in | Partial | ❌ |
| Row-level security | ✅ | ❌ | ❌ |
| Concurrent writes (MVCC) | ✅ Excellent | ✅ | ⚠️ WAL only |
| Extensions (PostGIS, pgvector) | ✅ Rich | Limited | ❌ |
| Cost-based query planner | ✅ Very sophisticated | ✅ | Basic |

The SQL Playground runs SQLite in your browser, which supports almost all of standard SQL (including window functions, `FILTER`, `RIGHT`/`FULL JOIN`, and `IS DISTINCT FROM`). PostgreSQL-only examples start with a `-- postgres` comment.

---

## 2. The ShopNorth Database — Schema

All SQL tutorials use the same schema — a small copy of the store from the [ShopNorth Journey](/tutorials/journey-start). Get to know it; every query builds on it.

```
categories            brands               products
──────────────        ──────────           ────────────────
category_id  PK       brand_id  PK         product_id   PK
name                  name                 sku          (unique)
parent_id    FK→self  country              name
                      founded              category_id  FK→categories
                                           brand_id     FK→brands
stock                                      price        (selling price, ₹)
──────────────                             mrp          (list price, ₹)
product_id   PK, FK→products               launched_on  (may be NULL)
on_hand
reserved

customers             orders               order_items          reviews
──────────────        ──────────────       ──────────────       ──────────────
customer_id  PK       order_id     PK      order_item_id PK     review_id    PK
first_name            customer_id  FK      order_id      FK     product_id   FK
last_name             order_date           product_id    FK     customer_id  FK
email (unique)        status               quantity             rating (1-5)
city (may be NULL)    payment_method       unit_price           reviewed_on
tier                  coupon_code (NULL)
loyalty_points        discount
joined_on             total_amount
referred_by  FK→self
```

**Relationships:**
- A category can have a parent category (Electronics → Audio → Headphones)
- One brand → many products; one category → many products
- One product → one stock row (`on_hand`, `reserved` — the same idea as Chapter 4's `stock` table)
- One customer → many orders; a customer may have been referred by another customer
- One order → many order items; each item is one product at the price paid
- Customers review products they bought

Order statuses are `PENDING_PAYMENT`, `PAID`, `SHIPPED`, `DELIVERED`, `CANCELLED`, and `REFUNDED` (the order states from Chapter 3); payment methods are `UPI`, `CARD`, `NETBANKING`, and `COD`. Prices are in rupees here (the production schema stores paise as integers).

---

## 3. SELECT — Reading Data

`SELECT` retrieves data from one or more tables. The logical order of clause execution is:

```sql
-- postgres
FROM → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT
```

This is NOT the written order — understanding execution order explains why you can reference an alias in ORDER BY but not in WHERE.

### Select specific columns

```sql
SELECT name, country, founded
FROM brands;
```

You get 8 rows — one per brand, only the 3 requested columns.

### Select all columns

```sql
SELECT *
FROM products;
```

`*` returns every column. **Avoid `SELECT *` in production** — it transmits unused data, breaks when columns change, and prevents covering index optimisations.

### Column order is your choice

```sql
SELECT founded, country, name
FROM brands;
```

Columns appear in the order you list them, regardless of table definition.

### DISTINCT — deduplicate results

```sql
SELECT DISTINCT country
FROM brands;
-- Returns: India, Taiwan, China, Netherlands

SELECT DISTINCT status
FROM orders;
-- Returns: DELIVERED, CANCELLED, REFUNDED, PAID, SHIPPED, PENDING_PAYMENT

SELECT DISTINCT city, tier
FROM customers
ORDER BY city, tier;
-- DISTINCT on multiple columns treats each combination as unique
```

<div class="callout-tip">

**Performance**: `DISTINCT` requires sorting or hashing the full result set. Use it only when you genuinely need deduplication. If duplicates appear because of a bad JOIN, fix the JOIN — don't mask it with DISTINCT.

</div>

---

## 4. WHERE — Filtering Rows

`WHERE` filters which rows are processed. A row is included only if the condition evaluates to `TRUE`. NULL evaluates to UNKNOWN, so NULL rows are excluded just like FALSE rows.

### Comparison operators

```sql
-- Exact match
SELECT * FROM orders WHERE status = 'DELIVERED';

-- Not equal (both forms work)
SELECT * FROM orders WHERE status != 'CANCELLED';
SELECT * FROM orders WHERE status <> 'CANCELLED';

-- Numeric comparisons
SELECT first_name, last_name, loyalty_points
FROM customers
WHERE loyalty_points > 5000;

SELECT * FROM products WHERE price >= 10000;
SELECT * FROM stock WHERE on_hand - reserved < 20;
```

### BETWEEN — inclusive range

```sql
SELECT name, price
FROM products
WHERE price BETWEEN 1000 AND 3000;
-- Exactly equivalent to: price >= 1000 AND price <= 3000
-- Both bounds are INCLUSIVE

-- Works on strings too (alphabetical)
SELECT first_name, last_name FROM customers
WHERE last_name BETWEEN 'J' AND 'R';
```

### IN — match a list of values

```sql
SELECT first_name, last_name, tier
FROM customers
WHERE tier IN ('gold', 'platinum');
-- Cleaner than: tier = 'gold' OR tier = 'platinum'

SELECT * FROM orders
WHERE status IN ('CANCELLED', 'REFUNDED');

-- NOT IN — exclude values
SELECT order_id, status FROM orders
WHERE status NOT IN ('DELIVERED', 'CANCELLED');
```

<div class="callout-warn">

**`NOT IN` with NULLs — a famous trap**: If the list contains any NULL value, `NOT IN` returns zero rows. `col NOT IN (1, NULL)` becomes `col <> 1 AND col <> NULL`. Since `col <> NULL` is always NULL/UNKNOWN, the whole condition becomes UNKNOWN, and no rows pass. ShopNorth's `customers.referred_by` is NULL for most customers — so `WHERE customer_id NOT IN (SELECT referred_by FROM customers)` returns nothing. When your subquery might return NULLs, use `NOT EXISTS` instead.

</div>

### LIKE — wildcard pattern matching

```sql
-- % matches zero or more characters
SELECT sku FROM products WHERE sku LIKE 'HEADPHONE%';
-- HEADPHONE-NC-01, HEADPHONE-WIRED-03

SELECT sku FROM products WHERE sku LIKE '%-01';
-- FAN-CEILING-01, HEADPHONE-NC-01, KEYBOARD-MECH-01, ... (11 SKUs)

-- _ matches exactly one character
SELECT DISTINCT city FROM customers WHERE city LIKE 'P___';
-- Pune (P followed by exactly 3 characters)

-- Both wildcards together
SELECT name FROM products WHERE name LIKE '%Steel%';
```

**Case sensitivity differs between databases:**

```sql
-- postgres
-- PostgreSQL's LIKE is case-sensitive; ILIKE ignores case:
SELECT name FROM products WHERE name ILIKE '%led%';
-- Returns: LED Bulb 9 W (Pack of 6), LED Desk Lamp
```

```sql
-- SQLite (the playground): LIKE already ignores case for ASCII letters
SELECT name FROM products WHERE name LIKE '%led%';

-- Portable everywhere:
SELECT name FROM products WHERE LOWER(name) LIKE '%led%';
```

### Combining conditions

```sql
-- AND: both conditions must be true
SELECT * FROM customers
WHERE city = 'Mumbai' AND tier = 'platinum';

-- OR: either condition true
SELECT * FROM customers
WHERE tier = 'platinum' OR loyalty_points > 5000;

-- NOT: invert the condition
SELECT * FROM customers
WHERE NOT (tier = 'bronze');
```

**Operator precedence — AND binds tighter than OR.** Always use parentheses when mixing:

```sql
-- BUG: finds (Mumbai AND gold) OR (any silver customer anywhere) — not what you want
SELECT * FROM customers
WHERE city = 'Mumbai' AND tier = 'gold'
   OR tier = 'silver';

-- CORRECT: finds Mumbai customers who are gold OR silver
SELECT * FROM customers
WHERE city = 'Mumbai'
  AND (tier = 'gold' OR tier = 'silver');
```

---

## 5. ORDER BY — Sorting Results

Without `ORDER BY`, row order from PostgreSQL is **undefined** — never rely on it in production.

```sql
-- Ascending (default — you can write ASC explicitly)
SELECT name, country, founded FROM brands ORDER BY founded ASC;

-- Descending
SELECT name, country, founded FROM brands ORDER BY founded DESC;

-- Multiple columns: primary sort, then tiebreaker
SELECT last_name, first_name, tier, loyalty_points
FROM customers
ORDER BY tier DESC, last_name ASC;
-- Sorts by tier name (z → a: silver, platinum, gold, bronze), then alphabetically within each tier
```

### Sort by expression

```sql
SELECT name, price, mrp,
       ROUND((mrp - price) * 100.0 / mrp, 1) AS discount_pct
FROM products
ORDER BY discount_pct DESC;
-- Biggest discounts first: Wireless Earbuds at 50% off
```

### Column aliases in ORDER BY

```sql
-- You CAN reference a SELECT alias in ORDER BY
SELECT first_name || ' ' || last_name AS full_name, loyalty_points
FROM customers
ORDER BY full_name;  -- works!
```

```sql
-- postgres
-- You CANNOT reference aliases in WHERE (WHERE executes before SELECT)
-- This fails in PostgreSQL: WHERE full_name LIKE 'A%'
-- Use the expression directly:
SELECT first_name || ' ' || last_name AS full_name
FROM customers
WHERE first_name || ' ' || last_name LIKE 'A%';
```

### NULL ordering

Two products have no recorded launch date (`launched_on IS NULL`). Where do they go when you sort?

```sql
-- SQLite (the playground) and MySQL put NULLs FIRST in ascending order;
-- PostgreSQL puts them LAST. Say what you mean:
SELECT name, launched_on
FROM products
ORDER BY launched_on NULLS LAST;

-- Older databases without NULLS LAST: sort on an IS NULL flag first
SELECT name, launched_on
FROM products
ORDER BY launched_on IS NULL, launched_on;
```

---

## 6. LIMIT and OFFSET — Pagination

```sql
-- Top 5 customers by loyalty points
SELECT first_name, last_name, tier, loyalty_points
FROM customers
ORDER BY loyalty_points DESC
LIMIT 5;

-- Skip first 5, get next 5 (page 2)
SELECT first_name, last_name, tier, loyalty_points
FROM customers
ORDER BY loyalty_points DESC
LIMIT 5 OFFSET 5;

-- Page 3 (zero-indexed pages, page size 10)
SELECT * FROM orders ORDER BY order_id LIMIT 10 OFFSET 20;
```

### Keyset / cursor pagination (production pattern)

```sql
-- Naive OFFSET is slow at scale: OFFSET 50000 scans 50,000 rows to throw them away
-- Keyset pagination uses the last seen value instead:

-- Page 1 of "my orders" for customer 8, newest first
SELECT order_id, order_date, status, total_amount
FROM orders
WHERE customer_id = 8
ORDER BY order_date DESC, order_id DESC
LIMIT 5;
-- Remember the last row's (order_date, order_id)

-- Page 2: continue strictly after the last row seen
SELECT order_id, order_date, status, total_amount
FROM orders
WHERE customer_id = 8
  AND (order_date, order_id) < ('2026-09-20 18:30', 40)   -- row-value comparison
ORDER BY order_date DESC, order_id DESC
LIMIT 5;
-- With an index on (customer_id, order_date, order_id), cost stays constant at any page depth
```

<div class="callout-tip">

**Rule**: Use OFFSET only for small tables or when jumping to a specific page (like admin UIs). Use keyset pagination for any high-traffic, large-table scenario — ShopNorth's "my orders" API is keyset-paginated (Chapter 5).

</div>

---

## 7. Column Expressions — Arithmetic and Aliases

```sql
SELECT product_id,
       on_hand,
       reserved,
       on_hand - reserved                               AS available,
       ROUND(reserved * 100.0 / NULLIF(on_hand, 0), 1)  AS reserved_pct
FROM stock
ORDER BY available;
```

### String concatenation

```sql
SELECT first_name || ' ' || last_name    AS full_name,
       '(' || COALESCE(city, 'city not given') || ')' AS city_display,
       loyalty_points
FROM customers
ORDER BY loyalty_points DESC LIMIT 10;
```

```sql
-- postgres
-- PostgreSQL also has CONCAT(), which treats NULL as an empty string:
SELECT CONCAT(first_name, ' ', last_name) AS full_name FROM customers;
```

### Arithmetic with mixed types

```sql
-- Always make at least one operand non-integer before dividing
SELECT 5 / 2;                 -- Returns: 2  (integer division!)
SELECT 5.0 / 2;               -- Returns: 2.5
SELECT CAST(5 AS REAL) / 2;   -- Returns: 2.5
SELECT 5 * 1.0 / 2;           -- Returns: 2.5

-- price and mrp are INTEGER columns, so this silently truncates:
SELECT name, (mrp - price) * 100 / mrp   AS discount_pct_wrong,   -- Smartwatch: 44
             (mrp - price) * 100.0 / mrp AS discount_pct          -- Smartwatch: 44.44…
FROM products;
```

### Table aliases (critical for JOINs)

```sql
SELECT c.first_name, c.last_name, c.tier, c.loyalty_points
FROM customers c          -- c is the table alias
WHERE c.loyalty_points > 4000
ORDER BY c.loyalty_points DESC;
```

---

## 8. String Functions

```sql
-- Case conversion
SELECT UPPER(name), LOWER(sku) FROM products LIMIT 5;

-- Length
SELECT first_name, LENGTH(first_name) AS name_length
FROM customers
ORDER BY name_length DESC, first_name LIMIT 5;
-- Reyansh and Shaurya (7 letters) come first

-- Substring extraction: the product family is the part of the SKU before the first dash
SELECT sku,
       SUBSTR(sku, 1, INSTR(sku, '-') - 1) AS family,
       SUBSTR(sku, INSTR(sku, '-') + 1)    AS variant
FROM products LIMIT 10;

-- Trim whitespace
SELECT TRIM('  Bengaluru  ');          -- 'Bengaluru'
SELECT LTRIM('   Delhi');              -- 'Delhi'
SELECT RTRIM('Mumbai   ');             -- 'Mumbai'

-- Replace
SELECT REPLACE(name, 'Pack of', 'x') AS short_name
FROM products
WHERE name LIKE '%Pack of%';

-- Build a label
SELECT sku || ' — ' || name || ' (₹' || price || ')' AS product_label
FROM products
ORDER BY price DESC;
```

**PostgreSQL-specific (not available in the SQLite playground):**

```sql
-- postgres
-- LPAD / RPAD — pad to fixed width
SELECT LPAD(order_id::text, 8, '0') FROM orders;    -- '00000042'

-- FORMAT (printf-style)
SELECT FORMAT('Order %s: %s, ₹%s', order_id, status, total_amount)
FROM orders LIMIT 5;

-- REGEXP_REPLACE — regex-based replacement
SELECT REGEXP_REPLACE(sku, '-[0-9]+$', '') AS sku_without_version
FROM products;   -- 'HEADPHONE-NC', 'EARBUDS-TWS', ...

-- SPLIT_PART — split by delimiter
SELECT SPLIT_PART(email, '@', 2) AS email_domain
FROM customers;  -- 'example.com'
```

---

## 9. Date and Time Functions

### SQLite (playground)

```sql
SELECT order_id,
       order_date,
       STRFTIME('%Y', order_date)    AS year,
       STRFTIME('%m', order_date)    AS month,
       STRFTIME('%d', order_date)    AS day,
       STRFTIME('%H:%M', order_date) AS time_hhmm
FROM orders
WHERE order_date LIKE '2026-11-07%'     -- the Diwali sale night
LIMIT 10;

-- Days between joining and today's reporting date
SELECT first_name, joined_on,
       CAST(JULIANDAY('2026-11-10') - JULIANDAY(joined_on) AS INTEGER) AS days_as_customer
FROM customers
ORDER BY days_as_customer DESC;
```

### PostgreSQL equivalents

```sql
-- postgres
-- Extract components
SELECT order_id,
       EXTRACT(year  FROM order_date) AS year,
       EXTRACT(month FROM order_date) AS month,
       EXTRACT(hour  FROM order_date) AS hour,
       TO_CHAR(order_date, 'HH24:MI') AS time_display
FROM orders;

-- Date truncation
SELECT DATE_TRUNC('month', NOW())  AS month_start,
       DATE_TRUNC('week',  NOW())  AS week_start,
       DATE_TRUNC('hour',  NOW())  AS hour_start;

-- Interval arithmetic: the 15-minute payment window from Chapter 3
SELECT order_id, order_date + INTERVAL '15 minutes' AS payment_deadline
FROM orders WHERE status = 'PENDING_PAYMENT';

-- Age / difference
SELECT AGE(NOW(), joined_on::date) AS tenure
FROM customers LIMIT 5;

-- Current time
SELECT NOW(), CURRENT_DATE, CURRENT_TIMESTAMP;

-- Timezone conversion (critical for global apps)
SELECT order_date AT TIME ZONE 'Asia/Kolkata' AS local_time,
       order_date AT TIME ZONE 'UTC'          AS utc_time
FROM orders LIMIT 5;
```

<div class="callout-tip">

**Always store timestamps in UTC** in PostgreSQL using `TIMESTAMPTZ`. Convert to local timezone only at display time in the application layer. This avoids DST bugs and makes global deployments consistent. "Orders on sale day" for ShopNorth means IST boundaries — convert explicitly when the business day matters.

</div>

---

## 10. CASE — Conditional Logic

`CASE` is SQL's if-else. It appears inside SELECT, WHERE, ORDER BY, and even GROUP BY.

### Simple CASE (equality comparison)

```sql
SELECT order_id, status,
       CASE status
           WHEN 'PENDING_PAYMENT' THEN 'Waiting for payment'
           WHEN 'PAID'            THEN 'Being packed'
           WHEN 'SHIPPED'         THEN 'On the way'
           WHEN 'DELIVERED'       THEN 'Delivered'
           WHEN 'CANCELLED'       THEN 'Cancelled'
           WHEN 'REFUNDED'        THEN 'Refunded'
           ELSE 'Unknown status'
       END AS status_label
FROM orders
ORDER BY order_date DESC;
```

### Searched CASE (arbitrary conditions)

```sql
SELECT first_name, last_name, loyalty_points,
       CASE
           WHEN loyalty_points >= 8000 THEN 'platinum'
           WHEN loyalty_points >= 4000 THEN 'gold'
           WHEN loyalty_points >= 1000 THEN 'silver'
           ELSE 'bronze'
       END AS computed_tier,
       tier AS stored_tier
FROM customers
ORDER BY loyalty_points DESC;
-- Compare computed_tier vs stored_tier — are they consistent?
```

### CASE in ORDER BY — custom sort priority

```sql
SELECT order_id, status, order_date
FROM orders
ORDER BY
    CASE status
        WHEN 'PENDING_PAYMENT' THEN 1   -- needs attention first
        WHEN 'PAID'            THEN 2
        WHEN 'SHIPPED'         THEN 3
        WHEN 'REFUNDED'        THEN 4
        WHEN 'DELIVERED'       THEN 5
        WHEN 'CANCELLED'       THEN 6
    END,
    order_date;
```

### IIF, NULLIF, COALESCE (shorthand CASE variants)

```sql
-- IIF(condition, true_val, false_val) — available in SQLite (and SQL Server)
SELECT order_id,
       IIF(coupon_code IS NULL, 'full price', 'coupon ' || coupon_code) AS pricing
FROM orders;

-- NULLIF(a, b) — returns NULL if a = b, otherwise a
SELECT product_id,
       reserved * 1.0 / NULLIF(on_hand, 0) AS reserved_share
FROM stock;
-- Product 22 (the Non-Stick Tawa) has on_hand = 0: NULLIF turns the division by zero into NULL

-- COALESCE(a, b, c, ...) — return the first non-NULL
SELECT first_name, COALESCE(city, 'Not provided') AS city
FROM customers;
```

---

## 11. NULL — The Three-Valued Logic

NULL means "unknown" or "missing". It is NOT zero, NOT empty string, NOT false. It participates in **three-valued logic**: TRUE, FALSE, and UNKNOWN (NULL).

### The golden rule: NULL comparisons return NULL

```sql
-- These all return NULL (unknown), never TRUE:
SELECT NULL = NULL;      -- NULL
SELECT NULL <> NULL;     -- NULL
SELECT NULL = 0;         -- NULL
SELECT NULL > 5;         -- NULL
SELECT 1 + NULL;         -- NULL (any arithmetic with NULL = NULL)
SELECT 'text' || NULL;   -- NULL (concatenation with NULL = NULL)
```

### The only correct way to check for NULL

```sql
-- Correct: 3 customers didn't give a city
SELECT first_name, last_name FROM customers WHERE city IS NULL;
SELECT first_name, last_name FROM customers WHERE city IS NOT NULL;

-- Wrong — returns no rows because NULL = NULL is not TRUE:
SELECT first_name, last_name FROM customers WHERE city = NULL;
```

### COALESCE — handle NULLs with defaults

```sql
SELECT order_id,
       COALESCE(coupon_code, 'none') AS coupon,
       discount
FROM orders;

-- First non-NULL wins:
SELECT COALESCE(NULL, NULL, 'third', 'fourth');  -- Returns: 'third'
```

### NULLIF — turn a specific value into NULL

```sql
-- Returns NULL if the value equals the second argument, else the value
-- Classic use: safe division
SELECT product_id,
       ROUND(reserved * 100.0 / NULLIF(on_hand, 0), 1) AS reserved_pct
FROM stock;
-- When on_hand = 0, returns NULL instead of a division-by-zero error
```

### NULLs in aggregate functions

```sql
-- COUNT(*) counts all rows; COUNT(column) counts only non-NULL values
-- SUM, AVG, MIN, MAX all ignore NULLs
SELECT
    COUNT(*)                     AS total_orders,         -- 117
    COUNT(coupon_code)           AS orders_with_coupon,   -- 22
    COUNT(DISTINCT coupon_code)  AS different_coupons,    -- 2
    AVG(discount)                AS avg_discount_all_orders,
    SUM(CASE WHEN coupon_code IS NULL THEN 1 ELSE 0 END) AS orders_without_coupon
FROM orders;
```

### IS DISTINCT FROM — NULL-safe comparison

```sql
-- True when values differ, OR when exactly one side is NULL
-- (works in PostgreSQL, and in the playground's SQLite too)
SELECT order_id, coupon_code
FROM orders
WHERE coupon_code IS DISTINCT FROM 'DIWALI10';
-- Includes orders with no coupon at all — "coupon_code <> 'DIWALI10'" would silently drop them

-- Opposite: IS NOT DISTINCT FROM (NULL-safe equals)
SELECT order_id FROM orders WHERE coupon_code IS NOT DISTINCT FROM NULL;
```

---

## 12. PostgreSQL Data Types — Reference

### Numeric types

| Type | Storage | Range | Use case |
|------|---------|-------|----------|
| `SMALLINT` | 2 bytes | ±32,767 | Small enumerations |
| `INTEGER` | 4 bytes | ±2.1 billion | IDs, counts, quantities |
| `BIGINT` | 8 bytes | ±9.2 quintillion | Large IDs, **money in paise** (Chapter 4) |
| `NUMERIC(p,s)` | Variable | Exact | **Money in rupees** — never use FLOAT for currency |
| `REAL` | 4 bytes | ~6 sig digits | Measurements, statistics (approximate) |
| `DOUBLE PRECISION` | 8 bytes | ~15 sig digits | High-precision floats |

```sql
-- postgres
-- Numeric precision matters for money:
SELECT 0.1::float8 + 0.2::float8;   -- 0.30000000000000004 (binary floating point!)
SELECT 0.1::NUMERIC + 0.2;          -- 0.3 (exact)

-- ShopNorth's production choice: integer paise in BIGINT columns (subtotal_paise, total_paise),
-- so all money arithmetic is exact integer math. NUMERIC(12,2) for rupees is the other safe option.
```

### Text types

| Type | Description | Recommendation |
|------|-------------|---------------|
| `TEXT` | Unlimited variable length | **Use this for most strings** |
| `VARCHAR(n)` | Variable, max n chars | When you need a length constraint |
| `CHAR(n)` | Fixed, padded with spaces | Almost never — causes surprising bugs |

### Date / Time types

| Type | Example | Use |
|------|---------|-----|
| `DATE` | `2026-11-07` | Date only (no time) |
| `TIME` | `20:00:00` | Time only (no date) |
| `TIMESTAMP` | `2026-11-07 20:00:00` | Without timezone |
| `TIMESTAMPTZ` | `2026-11-07 20:00:00+05:30` | **With timezone — use this** |
| `INTERVAL` | `15 minutes` | Duration between two times |

### Boolean (PostgreSQL)

```sql
-- postgres
-- PostgreSQL has a real BOOLEAN type: TRUE, FALSE, NULL
SELECT * FROM customers WHERE is_verified = TRUE;
SELECT * FROM customers WHERE is_verified;       -- same as = TRUE

-- SQLite (the playground) has no BOOLEAN type: comparisons return 1 or 0
```

### JSONB — PostgreSQL's superpower

```sql
-- postgres
-- PostgreSQL JSONB: binary JSON, indexed, queryable — perfect for product specifications
-- that differ by category (a fan has blade count, a kettle has capacity)
CREATE TABLE product_specs (
    product_id INTEGER PRIMARY KEY,
    specs      JSONB NOT NULL
);

INSERT INTO product_specs VALUES
    (16, '{"wattage": 750, "jars": 3, "colour": "white"}'),
    (18, '{"wattage": 1500, "capacity_l": 1.5, "auto_off": true}');

-- Query JSON fields
SELECT product_id,
       specs->>'wattage' AS wattage,
       specs->>'colour'  AS colour
FROM product_specs;

-- GIN index for fast JSONB search
CREATE INDEX idx_specs ON product_specs USING GIN (specs);

-- Contains operator @>
SELECT product_id FROM product_specs WHERE specs @> '{"auto_off": true}';
```

---

## 13. Best Practices and Gotchas

### 1. Use explicit column lists, never `SELECT *` in production

```sql
-- BAD: fragile, wasteful
SELECT * FROM customers WHERE tier = 'gold';

-- GOOD: explicit, self-documenting
SELECT customer_id, first_name, last_name, email, tier, loyalty_points
FROM customers WHERE tier = 'gold';
```

### 2. Integer division is silent in SQL

```sql
SELECT 7 / 2;          -- Returns 3, not 3.5 (integer division!)
SELECT 7.0 / 2;        -- Returns 3.5
SELECT 7 * 1.0 / 2;    -- Returns 3.5
```

### 3. String comparison is case-sensitive in PostgreSQL

```sql
-- postgres
-- 'Mumbai' != 'mumbai' != 'MUMBAI' in PostgreSQL
-- Use LOWER() or ILIKE for case-insensitive search:
SELECT * FROM customers WHERE LOWER(city) = 'mumbai';
SELECT * FROM customers WHERE city ILIKE 'mumbai';
```

### 4. OFFSET is slow at scale — use keyset pagination

```sql
-- BAD: scans 10,000 rows to discard them
SELECT * FROM orders ORDER BY order_id LIMIT 10 OFFSET 10000;

-- GOOD: uses the primary key index, constant time
SELECT * FROM orders
WHERE order_id > 10000   -- last seen ID
ORDER BY order_id LIMIT 10;
```

### 5. Use EXPLAIN ANALYZE to understand what PostgreSQL actually does

```sql
-- postgres
EXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = 5;
-- Shows: Seq Scan vs Index Scan, actual rows, execution time
-- Every important query should have an EXPLAIN ANALYZE story (see Indexing & Query Optimization)
```

### 6. Quote identifiers in double quotes if they clash with keywords

```sql
-- postgres
-- Avoid reserved words as table or column names ("order", "group", "user").
-- ShopNorth's table is "orders" for exactly this reason. If you must:
SELECT "order", "group", "user" FROM some_table;   -- double quotes
-- NOT single quotes — those are for string literals
```

---

<!-- practice-pack -->

## 🏢 Real-World Scenarios

<div class="callout-scenario">

**Scenario**: A support dashboard shows "customers without a phone number" using `WHERE phone = NULL`, and it always returns zero rows — so the team believes all customers have phone numbers. **Decision**: In SQL, `NULL = NULL` is not true (it's unknown), so the filter never matches. Use `WHERE phone IS NULL`. Always test filters on nullable columns with known NULL rows, and remember that `NOT IN (...)` against a list containing NULL also returns nothing.

</div>

<div class="callout-scenario">

**Scenario**: An API endpoint runs `SELECT * FROM orders WHERE customer_id = ?` and serializes every column. After a migration adds a `payment_token` column, the token starts appearing in API responses. **Decision**: `SELECT *` couples your code to the table's current shape: new columns leak into responses, extra data is transferred, and covering indexes can't be used. Select explicit columns (or map to a DTO projection) so schema changes are deliberate.

</div>

## 🏋️ Practice Assignments

Run these in the **SQL Playground** at the top of this page.

### 🟢 Low — Build the reflexes

**L1.** List all orders with status `'SHIPPED'`, showing the order ID, order date, and payment method, earliest first.

<details>
<summary>Show answer</summary>

```sql
SELECT order_id, order_date, payment_method
FROM orders
WHERE status = 'SHIPPED'
ORDER BY order_date;
```

13 orders — almost all from the sale night of 7 November.

</details>

**L2.** Find customers in the `gold` or `platinum` tier with more than 4,000 loyalty points, highest points first.

<details>
<summary>Show answer</summary>

```sql
SELECT first_name || ' ' || last_name AS customer, tier, loyalty_points
FROM customers
WHERE tier IN ('gold', 'platinum')
  AND loyalty_points > 4000
ORDER BY loyalty_points DESC;
```

Seven customers, led by Myra Joshi (12,500 points).

</details>

**L3.** Show the 5 most expensive products with their price and MRP.

<details>
<summary>Show answer</summary>

```sql
SELECT name, price, mrp
FROM products
ORDER BY price DESC
LIMIT 5;
```

In PostgreSQL you may also see `FETCH FIRST 5 ROWS ONLY` (standard SQL).

</details>

### 🟡 Medium — Apply it

**M1.** Label each product's stock as `'OUT OF STOCK'` (nothing available), `'LOW'` (fewer than 20 available), or `'OK'`, where available = `on_hand − reserved`. Show the product ID, the available units, and the label, lowest stock first.

<details>
<summary>Show answer</summary>

```sql
SELECT product_id,
       on_hand - reserved AS available,
       CASE
         WHEN on_hand - reserved = 0  THEN 'OUT OF STOCK'
         WHEN on_hand - reserved < 20 THEN 'LOW'
         ELSE 'OK'
       END AS stock_label
FROM stock
ORDER BY available;
```

Product 22 (the Non-Stick Tawa) is out of stock; products 15, 20, and 11 (robot vacuum, water purifier, monitor) are low. The CASE branches are checked top to bottom, so the order of the `WHEN`s matters. (Joining `products` to show names comes in `sql-joins`.)

</details>

**M2.** Find customers whose email is on the `example.com` domain and who joined in the first quarter of 2026, sorted by last name.

<details>
<summary>Show answer</summary>

```sql
SELECT first_name, last_name, email, joined_on
FROM customers
WHERE email LIKE '%@example.com'
  AND joined_on >= '2026-01-01' AND joined_on < '2026-04-01'
ORDER BY last_name;
```

The date range (instead of a function on the column) keeps the filter index-friendly — see `sql-indexing`.

</details>

**M3.** Show every order that isn't `'DELIVERED'` with a reason: `'CANCELLED'` → "Cancelled", `'REFUNDED'` → "Refunded", `'PENDING_PAYMENT'` → "Awaiting payment", anything else → "In progress".

<details>
<summary>Show answer</summary>

```sql
SELECT order_id, status,
       CASE status
         WHEN 'CANCELLED'       THEN 'Cancelled'
         WHEN 'REFUNDED'        THEN 'Refunded'
         WHEN 'PENDING_PAYMENT' THEN 'Awaiting payment'
         ELSE 'In progress'
       END AS reason
FROM orders
WHERE status <> 'DELIVERED'
ORDER BY order_id;
```

Note: `status <> 'DELIVERED'` excludes rows where `status IS NULL`; add `OR status IS NULL` if NULL statuses were possible (here the column is `NOT NULL`).

</details>

### 🔴 High — Think like a senior

**H1.** Ananya asks for "all orders from last month" (it's November 2026). Write a query that's correct regardless of the time-of-day values, explain the pitfalls, and make it index-friendly.

<details>
<summary>Show answer</summary>

```sql
-- Playground (SQLite) version for a fixed month — a half-open range on the raw column:
SELECT order_id, order_date, total_amount
FROM orders
WHERE order_date >= '2026-10-01'
  AND order_date <  '2026-11-01'
ORDER BY order_date;
-- PostgreSQL version:
--   WHERE order_date >= date_trunc('month', now()) - interval '1 month'
--     AND order_date <  date_trunc('month', now())
```

24 orders. Pitfalls: `BETWEEN '2026-10-01' AND '2026-10-31'` misses orders on 31 October after midnight (timestamps); `EXTRACT(MONTH FROM order_date) = 10` is non-sargable (no index use) and ignores the year; time zones — "last month" for an Indian store means IST boundaries, so convert explicitly if timestamps are stored in UTC. Always use a half-open range `[start, next_start)`.

</details>

**H2.** A query `SELECT * FROM customers WHERE LOWER(email) = LOWER(?)` is slow on 20 million rows, and duplicate accounts exist whose emails differ only by case. Propose a complete fix.

<details>
<summary>Show answer</summary>

Data: normalize emails at write time (store lowercase, trimmed) and deduplicate existing accounts — merging their orders carefully. Constraint: a unique index on the normalized value — in PostgreSQL `CREATE UNIQUE INDEX ON customers (LOWER(email));` (an expression index) or the `citext` type — which also makes `WHERE LOWER(email) = LOWER(?)` fast. Query: select only the needed columns. Application: normalize input before querying. This turns a slow query and a data-quality bug into one enforced rule.

</details>

## 🛠️ Mini Project — ShopNorth Daily Report Pack

**Goal**: Write a set of production-style SQL reports against the playground schema, then port them to PostgreSQL. 1 evening.

**Build**

1. In the playground, write 8 reports: today's orders board (from the latest date in the data); orders waiting for payment; platinum customers who haven't ordered in 60 days; cancelled and refunded orders with labels; products that are low or out of stock; orders by payment method; customers missing a city; products priced above their category's average (a preview of subqueries).
2. Load the same schema and data into PostgreSQL (Docker) and run them there; note any syntax differences (date functions, `LIMIT` vs `FETCH`, `ILIKE`, `NULLS LAST` defaults).
3. Save them as versioned `.sql` files with a header comment: purpose, owner, expected runtime, and the indexes they rely on.
4. For two reports, run `EXPLAIN` in PostgreSQL and add an index that improves them.

**Acceptance criteria**: every report has explicit columns (no `SELECT *`), NULL-safe filters, half-open date ranges, and a note of the business question it answers.

---

## 🎯 Interview Corner

<div class="callout-interview">

**Q: "What is the difference between WHERE and HAVING?"**

WHERE filters individual rows before any aggregation happens. HAVING filters groups after GROUP BY has been applied. The practical consequence: you cannot use aggregate functions (COUNT, SUM, AVG) in WHERE — they don't exist yet at that stage of execution. HAVING runs after aggregation, so you can filter on aggregate results. In practice: use WHERE to reduce the row set early (cheaper, uses indexes), then HAVING to filter the aggregated groups. For non-aggregate conditions, always put them in WHERE not HAVING — the planner may still handle it, but it's conceptually wrong and can hurt performance.

</div>

<div class="callout-interview">

**Q: "Why should you avoid `SELECT *`?"**

Three reasons. First, network waste — you transmit every column even if the application uses two. At scale this is significant. Second, fragility — if someone adds a column, renames a column, or reorders them, code relying on SELECT * may break silently or return unexpected data, including sensitive new columns. Third, it prevents covering indexes — a query like SELECT id, email FROM customers can be answered entirely from an index on (id, email) without touching the main table. SELECT * forces a table lookup for every row. In interviews, I'd also mention it hides intent — explicit column lists document what the query actually needs.

</div>

<div class="callout-interview">

**Q: "Explain NULL behaviour in SQL. Why is NULL != NULL?"**

NULL in SQL means 'unknown' or 'missing' — it's not a value, it's the absence of a value. Because it's unknown, any comparison involving NULL returns UNKNOWN, not TRUE or FALSE. NULL = NULL asks 'is unknown equal to unknown?' — since you don't know what either is, you can't say yes. SQL uses three-valued logic: TRUE, FALSE, and UNKNOWN. A WHERE clause only passes rows where the condition is TRUE — UNKNOWN fails just like FALSE. The correct operators for NULL are IS NULL and IS NOT NULL, and IS DISTINCT FROM gives NULL-safe comparison. The most dangerous consequence: NOT IN with a subquery that returns NULLs makes NOT IN return zero rows, because the expression evaluates to UNKNOWN.

</div>

<div class="callout-interview">

**Q: "What is the difference between TRUNCATE, DELETE, and DROP?"**

DELETE is DML — it removes specific rows matching a WHERE condition (or all rows if no WHERE), is logged per-row, fires row-level triggers, and is fully transactional (rollback-able). TRUNCATE is DDL — it removes all rows at once by resetting the table storage, is much faster for large tables, doesn't fire row-level triggers, but in PostgreSQL it IS transactional (unlike MySQL). DROP removes the entire table structure — schema, data, indexes, constraints — completely. As a rule: DELETE for selective removal or when triggers matter, TRUNCATE to empty a table quickly (bulk reset, test data), DROP to eliminate the table itself.

</div>

<div class="callout-interview">

**Q: "How does BETWEEN behave with NULL values?"**

BETWEEN a AND b is exactly equivalent to val >= a AND val <= b. If val is NULL, both comparisons return NULL, the AND of two NULLs is NULL, and the row is excluded. If one of the bounds (a or b) is NULL, the corresponding comparison returns NULL and the overall condition becomes NULL. So any row where the tested column is NULL, or where you're comparing against NULL bounds, will be silently excluded — the same as any other NULL comparison. For columns that may be NULL, combine BETWEEN with an explicit IS NOT NULL check if needed.

</div>

---

## Your Practice Checklist

- [ ] Run `SELECT * FROM products` and understand every column
- [ ] Query all orders NOT in `'DELIVERED'` or `'CANCELLED'` status
- [ ] Use CASE to label orders as "Waiting", "On the way", or "Done"
- [ ] Find customers whose last name starts with 'S' — using LIKE
- [ ] Use COALESCE to show "Not provided" for customers without a city
- [ ] Write ORDER BY that sorts by two columns in different directions
- [ ] Use BETWEEN for a price range
- [ ] Combine AND + OR with parentheses and verify operator precedence
- [ ] Calculate each product's discount from MRP as a percentage
- [ ] Use IS NULL to find products without a launch date

## Related Topics

- `sql-joins` — Combining multiple tables
- `sql-aggregates` — GROUP BY, COUNT, SUM, AVG
- `sql-window-functions` — Ranking and running totals
- `sql-indexing` — Making these queries fast at scale

---

<!-- journey-link:start -->

<div class="callout-journey">

🛒 **ShopNorth Journey** — The playground on this page is a small copy of ShopNorth's database. ShopNorth's "my orders" page and daily reports start with exactly these queries.

**Continue the story:** [Chapter 4 · Data Model & SQL](/tutorials/journey-04-data-sql) · **New here?** [Start the journey](/tutorials/journey-start)

</div>

<!-- journey-link:end -->
