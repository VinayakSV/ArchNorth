import { useState, useEffect, useRef, useCallback, memo } from 'react';
import {
  Box, Button, Typography, Chip, CircularProgress, Alert,
  IconButton, Tooltip, Select, MenuItem, FormControl, InputLabel,
  Collapse, useTheme, Paper,
} from '@mui/material';
import {
  PlayArrow, Refresh, ContentCopy, ExpandMore, ExpandLess,
  TableChart, CheckCircle, ErrorOutline,
} from '@mui/icons-material';
import sqlWasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import AppLoader from './AppLoader';
import { FONT_MONO } from '../../theme/theme';

// ── Sample queries shown in the quick-pick dropdown ──────────────────────────
const SAMPLE_QUERIES = [
  { label: '— Quick queries —', sql: '' },
  { label: 'All products', sql: 'SELECT sku, name, price, mrp FROM products ORDER BY price DESC;' },
  { label: 'Customers in Mumbai', sql: "SELECT first_name || ' ' || last_name AS customer, tier, loyalty_points FROM customers WHERE city = 'Mumbai' ORDER BY loyalty_points DESC;" },
  { label: 'Latest orders', sql: 'SELECT order_id, order_date, status, payment_method, total_amount FROM orders ORDER BY order_date DESC LIMIT 20;' },
  { label: 'Gold & platinum customers', sql: "SELECT first_name || ' ' || last_name AS customer, city, tier, loyalty_points FROM customers WHERE tier IN ('gold','platinum') ORDER BY loyalty_points DESC;" },
  { label: 'Stock available to sell', sql: `SELECT p.sku, p.name, s.on_hand, s.reserved,
       s.on_hand - s.reserved AS available
FROM stock s
JOIN products p ON p.product_id = s.product_id
ORDER BY available;` },
  { label: 'Order lines with customer and product (JOIN)', sql: `SELECT o.order_id, o.order_date, c.first_name AS customer,
       p.name AS product, i.quantity, i.unit_price
FROM orders o
JOIN customers c   ON c.customer_id = o.customer_id
JOIN order_items i ON i.order_id = o.order_id
JOIN products p    ON p.product_id = i.product_id
ORDER BY o.order_date DESC LIMIT 15;` },
  { label: 'Revenue by category (GROUP BY)', sql: `SELECT cat.name AS category,
       COUNT(DISTINCT o.order_id) AS orders,
       ROUND(SUM(i.quantity * i.unit_price), 2) AS revenue
FROM order_items i
JOIN orders o       ON o.order_id = i.order_id
JOIN products p     ON p.product_id = i.product_id
JOIN categories cat ON cat.category_id = p.category_id
WHERE o.status NOT IN ('CANCELLED', 'REFUNDED')
GROUP BY cat.category_id, cat.name
ORDER BY revenue DESC;` },
  { label: 'Customer spend (subqueries)', sql: `SELECT c.first_name || ' ' || c.last_name AS customer, c.tier,
       (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.customer_id) AS orders,
       (SELECT COALESCE(SUM(o.total_amount), 0) FROM orders o
         WHERE o.customer_id = c.customer_id AND o.status <> 'CANCELLED') AS total_spent
FROM customers c
ORDER BY total_spent DESC LIMIT 10;` },
  { label: 'Best sellers per category (Window)', sql: `WITH product_revenue AS (
  SELECT p.product_id, p.category_id, p.name, SUM(i.quantity * i.unit_price) AS revenue
  FROM order_items i
  JOIN products p ON p.product_id = i.product_id
  GROUP BY p.product_id, p.category_id, p.name
)
SELECT cat.name AS category, pr.name AS product, pr.revenue,
       RANK() OVER (PARTITION BY pr.category_id ORDER BY pr.revenue DESC) AS rank_in_category
FROM product_revenue pr
JOIN categories cat ON cat.category_id = pr.category_id
ORDER BY category, rank_in_category;` },
  { label: 'Daily revenue + running total (Window)', sql: `SELECT date(order_date) AS day,
       ROUND(SUM(total_amount), 2) AS revenue,
       ROUND(SUM(SUM(total_amount)) OVER (ORDER BY date(order_date)), 2) AS running_total
FROM orders
WHERE status <> 'CANCELLED'
GROUP BY date(order_date)
ORDER BY day;` },
  { label: 'Category tree (recursive CTE)', sql: `WITH RECURSIVE tree (category_id, name, depth, path) AS (
  SELECT category_id, name, 0, name FROM categories WHERE parent_id IS NULL
  UNION ALL
  SELECT c.category_id, c.name, t.depth + 1, t.path || ' > ' || c.name
  FROM categories c
  JOIN tree t ON c.parent_id = t.category_id
)
SELECT depth, path FROM tree ORDER BY path;` },
];

// ── Database schema and seed data (SQLite compatible) ─────────────────────────
export const INIT_SQL = `
PRAGMA foreign_keys = ON;

-- ShopNorth practice database: a small copy of the store from the ShopNorth Journey.
-- Prices are in rupees (the production schema in Chapter 4 stores paise as integers).

CREATE TABLE categories (
  category_id INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  parent_id   INTEGER REFERENCES categories(category_id)   -- NULL for a top-level category
);

CREATE TABLE brands (
  brand_id INTEGER PRIMARY KEY,
  name     TEXT NOT NULL UNIQUE,
  country  TEXT,
  founded  INTEGER
);

CREATE TABLE products (
  product_id  INTEGER PRIMARY KEY,
  sku         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(category_id),
  brand_id    INTEGER NOT NULL REFERENCES brands(brand_id),
  price       INTEGER NOT NULL,    -- current selling price (whole rupees)
  mrp         INTEGER NOT NULL,    -- maximum retail price (list price)
  launched_on TEXT                 -- NULL when the launch date wasn't recorded
);

CREATE TABLE stock (
  product_id INTEGER PRIMARY KEY REFERENCES products(product_id),
  on_hand    INTEGER NOT NULL,
  reserved   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE customers (
  customer_id    INTEGER PRIMARY KEY,
  first_name     TEXT NOT NULL,
  last_name      TEXT NOT NULL,
  email          TEXT NOT NULL UNIQUE,
  city           TEXT,             -- NULL when not provided
  tier           TEXT NOT NULL DEFAULT 'bronze',   -- bronze, silver, gold, platinum
  loyalty_points INTEGER NOT NULL DEFAULT 0,
  joined_on      TEXT NOT NULL,
  referred_by    INTEGER REFERENCES customers(customer_id)   -- NULL when not referred
);

CREATE TABLE orders (
  order_id       INTEGER PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(customer_id),
  order_date     TEXT NOT NULL,    -- 'YYYY-MM-DD HH:MM'
  status         TEXT NOT NULL,    -- PENDING_PAYMENT, PAID, SHIPPED, DELIVERED, CANCELLED, REFUNDED (Chapter 3 states)
  payment_method TEXT NOT NULL,    -- UPI, CARD, NETBANKING, COD
  coupon_code    TEXT,             -- NULL when no coupon was used
  discount       REAL NOT NULL DEFAULT 0,
  total_amount   REAL NOT NULL     -- sum of the items minus the discount
);

CREATE TABLE order_items (
  order_item_id INTEGER PRIMARY KEY,
  order_id      INTEGER NOT NULL REFERENCES orders(order_id),
  product_id    INTEGER NOT NULL REFERENCES products(product_id),
  quantity      INTEGER NOT NULL,
  unit_price    INTEGER NOT NULL   -- the price paid, which can differ from today's price
);

CREATE TABLE reviews (
  review_id   INTEGER PRIMARY KEY,
  product_id  INTEGER NOT NULL REFERENCES products(product_id),
  customer_id INTEGER NOT NULL REFERENCES customers(customer_id),
  rating      INTEGER NOT NULL,    -- 1 to 5
  reviewed_on TEXT NOT NULL
);

-- ── CATEGORIES ───────────────────────────────────────────────────────────────
INSERT INTO categories VALUES
  (1,'Electronics',NULL), (2,'Audio',1), (3,'Headphones',2), (4,'Speakers',2),
  (5,'Wearables',1), (6,'Computer Accessories',1), (7,'Smart Home',1), (8,'Home & Kitchen',NULL),
  (9,'Kitchen Appliances',8), (10,'Cookware',8), (11,'Home Decor',8), (12,'Lighting',11);

-- ── BRANDS ───────────────────────────────────────────────────────────────────
INSERT INTO brands VALUES
  (1,'Northline','India',2019), (2,'Aurora Audio','India',2012),
  (3,'Pixelcraft','Taiwan',2008), (4,'Voltara','China',2015),
  (5,'Kaveri Kitchen','India',1996), (6,'Monsoon Home','India',2011),
  (7,'Saffron Steel','India',1988), (8,'Lumio','Netherlands',2005);

-- ── PRODUCTS ─────────────────────────────────────────────────────────────────
INSERT INTO products VALUES
  (1,'HEADPHONE-NC-01','Noise-Cancelling Headphones',3,2,7999,12999,'2025-09-15'),
  (2,'EARBUDS-TWS-02','Wireless Earbuds',3,2,2499,4999,'2026-01-20'),
  (3,'HEADPHONE-WIRED-03','Studio Wired Headphones',3,1,1499,1999,'2024-11-01'),
  (4,'SPEAKER-BT-01','Bluetooth Speaker',4,2,3499,5999,'2025-06-10'),
  (5,'SOUNDBAR-02','Compact Soundbar',4,4,6999,10999,'2025-12-05'),
  (6,'WATCH-SMART-01','Smartwatch',5,4,4999,8999,'2026-03-01'),
  (7,'BAND-FIT-02','Fitness Band',5,4,1999,3499,NULL),
  (8,'USB-C-CABLE-2M','USB-C Cable 2 m',6,1,399,699,'2024-05-01'),
  (9,'MOUSE-WL-01','Wireless Mouse',6,3,899,1499,'2025-02-14'),
  (10,'KEYBOARD-MECH-01','Mechanical Keyboard',6,3,3999,5999,'2025-08-20'),
  (11,'MONITOR-27-01','27-inch Monitor',6,3,17999,24999,'2025-10-01'),
  (12,'POWERBANK-20K','Power Bank 20000 mAh',6,4,1799,2999,'2025-04-11'),
  (13,'ROUTER-WIFI6','Wi-Fi 6 Router',6,3,4999,7999,NULL),
  (14,'PLUG-SMART-01','Smart Plug',7,4,899,1499,'2025-07-07'),
  (15,'VACUUM-ROBOT-01','Robot Vacuum Cleaner',7,4,24999,34999,'2026-06-15'),
  (16,'MIXER-750W','Mixer Grinder 750 W',9,5,3499,5499,'2023-09-01'),
  (17,'AIRFRYER-4L','Air Fryer 4 L',9,5,5999,8999,'2025-03-15'),
  (18,'KETTLE-ELEC-1L5','Electric Kettle 1.5 L',9,1,999,1599,'2024-08-01'),
  (19,'INDUCTION-2KW','Induction Cooktop',9,5,2499,3999,'2024-10-10'),
  (20,'PURIFIER-RO-01','RO Water Purifier',9,5,12999,18999,'2025-05-20'),
  (21,'COOKER-5L','Pressure Cooker 5 L',10,7,1899,2599,'2022-01-15'),
  (22,'TAWA-NS-28','Non-Stick Tawa 28 cm',10,7,799,1299,'2023-06-01'),
  (23,'DINNERSET-18','Dinner Set (18 pieces)',10,6,2999,4999,'2024-12-01'),
  (24,'BEDSHEET-KING','King Bedsheet Set',11,6,1499,2499,'2025-01-10'),
  (25,'CUSHION-SET-5','Cushion Covers (Set of 5)',11,6,699,1199,'2025-09-01'),
  (26,'LED-BULB-6PK','LED Bulb 9 W (Pack of 6)',12,8,599,899,'2024-03-01'),
  (27,'LAMP-DESK-01','LED Desk Lamp',12,8,1299,1999,'2025-11-11'),
  (28,'FAN-CEILING-01','BLDC Ceiling Fan',12,8,3999,5499,'2026-07-01');

-- ── STOCK ────────────────────────────────────────────────────────────────────
INSERT INTO stock VALUES
  (1,120,18), (2,340,12), (3,95,3), (4,150,9), (5,40,2), (6,75,6), (7,210,4),
  (8,900,25), (9,260,7), (10,60,5), (11,18,3), (12,180,10), (13,45,0), (14,300,8),
  (15,6,0), (16,110,4), (17,70,9), (18,240,6), (19,85,2), (20,12,1), (21,160,5),
  (22,0,0), (23,30,1), (24,140,2), (25,400,0), (26,520,12), (27,55,3), (28,25,0);

-- ── CUSTOMERS ────────────────────────────────────────────────────────────────
INSERT INTO customers VALUES
  (1,'Aarav','Mehta','aarav.mehta@example.com','Mumbai','gold',4200,'2025-11-02',NULL),
  (2,'Diya','Iyer','diya.iyer@example.com','Bengaluru','platinum',9800,'2025-08-14',NULL),
  (3,'Ishaan','Rao','ishaan.rao@example.com','Hyderabad','silver',1500,'2026-01-09',1),
  (4,'Saanvi','Gupta','saanvi.gupta@example.com','Delhi','gold',5100,'2025-12-20',NULL),
  (5,'Vihaan','Nair','vihaan.nair@example.com','Kochi','bronze',300,'2026-03-11',1),
  (6,'Anika','Sharma','anika.sharma@example.com','Pune','silver',2100,'2026-02-02',2),
  (7,'Reyansh','Das','reyansh.das@example.com','Kolkata','bronze',150,'2026-05-23',NULL),
  (8,'Myra','Joshi','myra.joshi@example.com','Mumbai','platinum',12500,'2025-07-30',NULL),
  (9,'Advait','Kulkarni','advait.kulkarni@example.com','Pune','gold',3900,'2025-10-05',8),
  (10,'Kiara','Banerjee','kiara.banerjee@example.com','Kolkata','silver',1800,'2026-01-27',NULL),
  (11,'Arnav','Reddy','arnav.reddy@example.com','Hyderabad','bronze',600,'2026-04-18',3),
  (12,'Navya','Pillai','navya.pillai@example.com','Chennai','gold',4600,'2025-09-09',NULL),
  (13,'Shaurya','Singh','shaurya.singh@example.com','Jaipur','bronze',220,'2026-06-30',5),
  (14,'Aadhya','Menon','aadhya.menon@example.com','Bengaluru','silver',2600,'2026-02-25',2),
  (15,'Krish','Agarwal','krish.agarwal@example.com','Delhi','bronze',250,'2026-07-04',NULL),
  (16,'Ira','Chatterjee','ira.chatterjee@example.com',NULL,'bronze',90,'2026-08-01',NULL),
  (17,'Atharv','Patil','atharv.patil@example.com','Mumbai','silver',1200,'2026-03-30',8),
  (18,'Pari','Saxena','pari.saxena@example.com','Lucknow','gold',3300,'2025-11-21',NULL),
  (19,'Dhruv','Malhotra','dhruv.malhotra@example.com','Delhi','platinum',8700,'2025-06-12',NULL),
  (20,'Riya','Kapoor','riya.kapoor@example.com','Ahmedabad','bronze',400,'2026-05-05',13),
  (21,'Yash','Thakur','yash.thakur@example.com','Jaipur','silver',1900,'2026-01-15',NULL),
  (22,'Tara','Bhat','tara.bhat@example.com','Bengaluru','bronze',120,'2026-09-02',14),
  (23,'Om','Prakash','om.prakash@example.com',NULL,'bronze',60,'2026-09-18',NULL),
  (24,'Zara','Khan','zara.khan@example.com','Mumbai','gold',4100,'2025-10-28',19),
  (25,'Neel','Desai','neel.desai@example.com','Ahmedabad','silver',1400,'2026-04-02',NULL),
  (26,'Meher','Sethi','meher.sethi@example.com','Chandigarh','bronze',0,'2026-10-01',NULL),
  (27,'Rudra','Mishra','rudra.mishra@example.com','Bhopal','bronze',0,'2026-10-12',24),
  (28,'Siya','Verma','siya.verma@example.com','Pune','bronze',0,'2026-10-20',NULL),
  (29,'Laksh','Chawla','laksh.chawla@example.com','Delhi','bronze',50,'2026-10-26',4),
  (30,'Avni','Hegde','avni.hegde@example.com',NULL,'bronze',0,'2026-11-03',NULL);

-- ── ORDERS ───────────────────────────────────────────────────────────────────
INSERT INTO orders VALUES
  (1,25,'2026-08-01 10:52','DELIVERED','UPI','WELCOME100',100,2897),
  (2,16,'2026-08-02 18:17','CANCELLED','UPI','WELCOME100',100,1799),
  (3,18,'2026-08-02 19:12','DELIVERED','UPI',NULL,0,1498),
  (4,14,'2026-08-03 09:48','DELIVERED','UPI',NULL,0,999),
  (5,4,'2026-08-04 20:15','DELIVERED','UPI',NULL,0,1899),
  (6,12,'2026-08-05 11:27','DELIVERED','COD',NULL,0,1798),
  (7,14,'2026-08-06 11:34','DELIVERED','UPI',NULL,0,1499),
  (8,9,'2026-08-07 20:42','DELIVERED','UPI','WELCOME100',100,699),
  (9,24,'2026-08-09 19:26','REFUNDED','UPI',NULL,0,3499),
  (10,9,'2026-08-10 13:56','DELIVERED','UPI',NULL,0,3499),
  (11,13,'2026-08-11 17:44','CANCELLED','COD',NULL,0,798),
  (12,18,'2026-08-11 21:01','DELIVERED','NETBANKING',NULL,0,4999),
  (13,8,'2026-08-13 12:10','DELIVERED','UPI','WELCOME100',100,2399),
  (14,8,'2026-08-14 18:50','DELIVERED','UPI',NULL,0,17999),
  (15,8,'2026-08-14 21:39','DELIVERED','UPI',NULL,0,3499),
  (16,12,'2026-08-16 16:27','DELIVERED','UPI',NULL,0,2499),
  (17,1,'2026-08-17 21:16','DELIVERED','UPI',NULL,0,2097),
  (18,12,'2026-08-20 15:46','DELIVERED','UPI',NULL,0,4999),
  (19,19,'2026-08-20 21:09','REFUNDED','UPI','WELCOME100',100,3399),
  (20,4,'2026-08-21 20:45','DELIVERED','UPI',NULL,0,18396),
  (21,19,'2026-08-21 21:14','DELIVERED','CARD',NULL,0,1899),
  (22,8,'2026-08-22 16:07','DELIVERED','CARD',NULL,0,1899),
  (23,3,'2026-08-22 19:41','DELIVERED','UPI',NULL,0,7995),
  (24,9,'2026-08-24 10:27','DELIVERED','UPI',NULL,0,798),
  (25,19,'2026-08-25 14:19','DELIVERED','NETBANKING',NULL,0,4098),
  (26,10,'2026-08-25 20:20','DELIVERED','CARD',NULL,0,10797),
  (27,17,'2026-08-26 14:13','DELIVERED','COD',NULL,0,17796),
  (28,24,'2026-08-27 14:07','DELIVERED','COD',NULL,0,3499),
  (29,2,'2026-08-28 13:15','DELIVERED','UPI','WELCOME100',100,3797),
  (30,2,'2026-09-01 16:45','DELIVERED','UPI',NULL,0,1499),
  (31,6,'2026-09-01 19:48','DELIVERED','CARD',NULL,0,699),
  (32,17,'2026-09-02 08:12','DELIVERED','CARD',NULL,0,799),
  (33,25,'2026-09-03 15:06','DELIVERED','CARD',NULL,0,7998),
  (34,9,'2026-09-03 20:47','DELIVERED','UPI',NULL,0,8397),
  (35,16,'2026-09-04 17:22','DELIVERED','UPI',NULL,0,3098),
  (36,14,'2026-09-05 21:43','DELIVERED','UPI',NULL,0,2898),
  (37,25,'2026-09-07 09:11','DELIVERED','CARD',NULL,0,1798),
  (38,15,'2026-09-08 17:51','DELIVERED','UPI',NULL,0,4998),
  (39,8,'2026-09-09 17:02','DELIVERED','NETBANKING',NULL,0,899),
  (40,3,'2026-09-10 20:49','DELIVERED','UPI',NULL,0,5597),
  (41,5,'2026-09-11 15:38','DELIVERED','CARD','WELCOME100',100,899),
  (42,13,'2026-09-12 17:54','DELIVERED','UPI',NULL,0,4998),
  (43,9,'2026-09-13 12:01','DELIVERED','UPI',NULL,0,3998),
  (44,4,'2026-09-15 13:30','DELIVERED','NETBANKING',NULL,0,5398),
  (45,3,'2026-09-16 20:49','DELIVERED','UPI',NULL,0,1798),
  (46,24,'2026-09-17 18:31','DELIVERED','UPI',NULL,0,3197),
  (47,22,'2026-09-19 16:25','DELIVERED','CARD',NULL,0,7999),
  (48,1,'2026-09-21 11:30','DELIVERED','UPI',NULL,0,1998),
  (49,14,'2026-09-23 10:51','DELIVERED','UPI',NULL,0,999),
  (50,21,'2026-09-23 14:26','DELIVERED','UPI',NULL,0,2499),
  (51,23,'2026-09-24 18:21','DELIVERED','CARD',NULL,0,1598),
  (52,2,'2026-09-25 15:38','DELIVERED','CARD',NULL,0,3997),
  (53,7,'2026-09-26 16:26','DELIVERED','UPI',NULL,0,2797),
  (54,18,'2026-09-26 20:02','DELIVERED','UPI',NULL,0,1598),
  (55,12,'2026-09-27 17:09','DELIVERED','UPI',NULL,0,3597),
  (56,21,'2026-09-28 17:57','DELIVERED','UPI',NULL,0,7999),
  (57,14,'2026-09-30 10:51','DELIVERED','NETBANKING',NULL,0,1197),
  (58,20,'2026-09-30 16:08','DELIVERED','CARD',NULL,0,8997),
  (59,4,'2026-10-01 19:15','DELIVERED','UPI',NULL,0,3196),
  (60,18,'2026-10-01 22:02','DELIVERED','UPI',NULL,0,3895),
  (61,4,'2026-10-02 12:36','DELIVERED','UPI',NULL,0,1799),
  (62,4,'2026-10-04 10:35','DELIVERED','COD',NULL,0,4296),
  (63,19,'2026-10-05 16:45','DELIVERED','UPI',NULL,0,11498),
  (64,21,'2026-10-06 12:12','DELIVERED','CARD',NULL,0,2297),
  (65,21,'2026-10-09 15:57','CANCELLED','UPI',NULL,0,798),
  (66,10,'2026-10-09 16:15','DELIVERED','UPI',NULL,0,12999),
  (67,17,'2026-10-11 16:45','DELIVERED','CARD',NULL,0,6795),
  (68,19,'2026-10-13 22:17','DELIVERED','UPI',NULL,0,2499),
  (69,10,'2026-10-14 09:57','DELIVERED','COD',NULL,0,1899),
  (70,18,'2026-10-15 12:08','DELIVERED','UPI',NULL,0,599),
  (71,12,'2026-10-15 16:55','DELIVERED','NETBANKING',NULL,0,6999),
  (72,12,'2026-10-17 08:03','DELIVERED','CARD',NULL,0,1598),
  (73,11,'2026-10-18 18:23','DELIVERED','UPI',NULL,0,3598),
  (74,17,'2026-10-22 22:48','DELIVERED','NETBANKING',NULL,0,11997),
  (75,8,'2026-10-23 12:24','DELIVERED','CARD',NULL,0,899),
  (76,4,'2026-10-25 14:17','DELIVERED','UPI',NULL,0,4999),
  (77,14,'2026-10-26 18:50','DELIVERED','UPI',NULL,0,599),
  (78,19,'2026-10-27 17:09','DELIVERED','COD',NULL,0,1899),
  (79,18,'2026-10-28 20:18','DELIVERED','UPI',NULL,0,10997),
  (80,11,'2026-10-30 13:48','DELIVERED','UPI',NULL,0,599),
  (81,17,'2026-10-30 19:34','DELIVERED','UPI',NULL,0,599),
  (82,1,'2026-10-31 17:03','DELIVERED','UPI',NULL,0,4999),
  (83,13,'2026-11-01 19:15','DELIVERED','UPI',NULL,0,3499),
  (84,8,'2026-11-01 20:04','DELIVERED','CARD',NULL,0,1998),
  (85,13,'2026-11-03 10:42','DELIVERED','UPI',NULL,0,1499),
  (86,15,'2026-11-05 16:54','DELIVERED','UPI',NULL,0,4398),
  (87,22,'2026-11-06 08:30','DELIVERED','UPI',NULL,0,1999),
  (88,17,'2026-11-06 11:41','CANCELLED','CARD',NULL,0,5999),
  (89,6,'2026-11-07 20:00','PAID','CARD','DIWALI10',1199.8,10798.2),
  (90,19,'2026-11-07 20:02','SHIPPED','COD','DIWALI10',249.7,2247.3),
  (91,19,'2026-11-07 20:05','SHIPPED','UPI','DIWALI10',119.7,1077.3),
  (92,19,'2026-11-07 20:07','CANCELLED','UPI',NULL,0,6797),
  (93,19,'2026-11-07 20:10','PAID','UPI','DIWALI10',599.9,5399.1),
  (94,9,'2026-11-07 20:13','SHIPPED','CARD','DIWALI10',129.9,1169.1),
  (95,10,'2026-11-07 20:15','PAID','COD','DIWALI10',599.9,5399.1),
  (96,1,'2026-11-07 20:18','PAID','COD','DIWALI10',399.9,3599.1),
  (97,2,'2026-11-07 20:20','PAID','UPI',NULL,0,9297),
  (98,24,'2026-11-07 20:23','PAID','UPI','DIWALI10',519.6,4676.4),
  (99,4,'2026-11-07 20:26','PAID','COD','DIWALI10',149.8,1348.2),
  (100,19,'2026-11-07 20:28','PAID','NETBANKING','DIWALI10',779.8,7018.2),
  (101,2,'2026-11-07 20:31','PAID','COD','DIWALI10',599.9,5399.1),
  (102,1,'2026-11-07 20:33','SHIPPED','UPI',NULL,0,2097),
  (103,23,'2026-11-07 20:36','PAID','UPI',NULL,0,9498),
  (104,10,'2026-11-07 20:39','SHIPPED','CARD','DIWALI10',599.9,5399.1),
  (105,23,'2026-11-07 20:41','SHIPPED','NETBANKING','DIWALI10',219.7,1977.3),
  (106,1,'2026-11-07 20:44','SHIPPED','CARD',NULL,0,2998),
  (107,3,'2026-11-07 20:46','SHIPPED','UPI','DIWALI10',99.9,899.1),
  (108,8,'2026-11-07 20:49','SHIPPED','CARD',NULL,0,5999),
  (109,14,'2026-11-07 20:52','SHIPPED','UPI','DIWALI10',879.7,7917.3),
  (110,15,'2026-11-07 20:54','SHIPPED','UPI',NULL,0,5999),
  (111,22,'2026-11-08 09:31','SHIPPED','UPI',NULL,0,3796),
  (112,3,'2026-11-08 12:23','SHIPPED','UPI',NULL,0,2697),
  (113,2,'2026-11-08 15:31','PAID','UPI',NULL,0,2697),
  (114,7,'2026-11-08 18:58','PAID','COD',NULL,0,899),
  (115,19,'2026-11-09 09:13','PAID','COD',NULL,0,4095),
  (116,9,'2026-11-09 12:50','PENDING_PAYMENT','COD',NULL,0,1999),
  (117,12,'2026-11-09 15:59','PENDING_PAYMENT','UPI',NULL,0,2197);

-- ── ORDER ITEMS ──────────────────────────────────────────────────────────────
INSERT INTO order_items VALUES
  (1,1,18,3,999), (2,2,21,1,1899), (3,3,26,1,599),
  (4,3,9,1,899), (5,4,18,1,999), (6,5,21,1,1899),
  (7,6,14,2,899), (8,7,3,1,1499), (9,8,22,1,799),
  (10,9,4,1,3499), (11,10,4,1,3499), (12,11,8,2,399),
  (13,12,13,1,4999), (14,13,19,1,2499), (15,14,11,1,17999),
  (16,15,4,1,3499), (17,16,2,1,2499), (18,17,25,3,699),
  (19,18,6,1,4999), (20,19,16,1,3499), (21,20,26,1,599),
  (22,20,12,1,1799), (23,20,1,2,7999), (24,21,21,1,1899),
  (25,22,21,1,1899), (26,23,2,1,2499), (27,23,19,1,2499),
  (28,23,18,3,999), (29,24,8,2,399), (30,25,16,1,3499),
  (31,25,26,1,599), (32,26,27,1,1299), (33,26,2,1,2499),
  (34,26,5,1,6999), (35,27,1,2,7999), (36,27,9,2,899),
  (37,28,4,1,3499), (38,29,21,1,1899), (39,29,18,2,999),
  (40,30,3,1,1499), (41,31,25,1,699), (42,32,22,1,799),
  (43,33,10,2,3999), (44,34,5,1,6999), (45,34,18,1,999),
  (46,34,8,1,399), (47,35,26,1,599), (48,35,2,1,2499),
  (49,36,18,1,999), (50,36,21,1,1899), (51,37,14,2,899),
  (52,38,24,1,1499), (53,38,4,1,3499), (54,39,14,1,899),
  (55,40,10,1,3999), (56,40,22,2,799), (57,41,18,1,999),
  (58,42,2,2,2499), (59,43,7,2,1999), (60,44,21,1,1899),
  (61,44,4,1,3499), (62,45,9,2,899), (63,46,12,1,1799),
  (64,46,25,2,699), (65,47,1,1,7999), (66,48,18,2,999),
  (67,49,18,1,999), (68,50,2,1,2499), (69,51,22,2,799),
  (70,52,12,1,1799), (71,52,25,1,699), (72,52,3,1,1499),
  (73,53,12,1,1799), (74,53,8,1,399), (75,53,26,1,599),
  (76,54,22,2,799), (77,55,12,1,1799), (78,55,9,2,899),
  (79,56,1,1,7999), (80,57,8,3,399), (81,58,4,1,3499),
  (82,58,2,1,2499), (83,58,23,1,2999), (84,59,8,3,399),
  (85,59,7,1,1999), (86,60,9,2,899), (87,60,25,3,699),
  (88,61,12,1,1799), (89,62,2,1,2499), (90,62,26,3,599),
  (91,63,4,1,3499), (92,63,1,1,7999), (93,64,3,1,1499),
  (94,64,8,2,399), (95,65,8,2,399), (96,66,20,1,12999),
  (97,67,26,3,599), (98,67,2,2,2499), (99,68,2,1,2499),
  (100,69,21,1,1899), (101,70,26,1,599), (102,71,5,1,6999),
  (103,72,22,2,799), (104,73,12,2,1799), (105,74,3,1,1499),
  (106,74,16,1,3499), (107,74,5,1,6999), (108,75,9,1,899),
  (109,76,13,1,4999), (110,77,26,1,599), (111,78,21,1,1899),
  (112,79,2,1,2499), (113,79,5,1,6999), (114,79,3,1,1499),
  (115,80,26,1,599), (116,81,26,1,599), (117,82,13,1,4999),
  (118,83,4,1,3499), (119,84,18,2,999), (120,85,3,1,1499),
  (121,86,21,1,1899), (122,86,2,1,2499), (123,87,7,1,1999),
  (124,88,17,1,5999), (125,89,1,2,5999), (126,90,26,2,599),
  (127,90,27,1,1299), (128,91,8,3,399), (129,92,1,1,5999),
  (130,92,8,2,399), (131,93,1,1,5999), (132,94,27,1,1299),
  (133,95,1,1,5999), (134,96,10,1,3999), (135,97,1,1,5999),
  (136,97,19,1,2499), (137,97,22,1,799), (138,98,2,1,2499),
  (139,98,9,3,899), (140,99,9,1,899), (141,99,26,1,599),
  (142,100,1,1,5999), (143,100,12,1,1799), (144,101,1,1,5999),
  (145,102,26,2,599), (146,102,9,1,899), (147,103,5,1,6999),
  (148,103,2,1,2499), (149,104,1,1,5999), (150,105,8,1,399),
  (151,105,9,2,899), (152,106,24,2,1499), (153,107,18,1,999),
  (154,108,1,1,5999), (155,109,1,1,5999), (156,109,12,1,1799),
  (157,109,18,1,999), (158,110,1,1,5999), (159,111,3,1,1499),
  (160,111,25,2,699), (161,111,9,1,899), (162,112,21,1,1899),
  (163,112,8,2,399), (164,113,9,1,899), (165,113,18,1,999),
  (166,113,22,1,799), (167,114,14,1,899), (168,115,3,1,1499),
  (169,115,9,2,899), (170,115,8,2,399), (171,116,7,1,1999),
  (172,117,14,2,899), (173,117,8,1,399);

-- ── REVIEWS ──────────────────────────────────────────────────────────────────
INSERT INTO reviews VALUES
  (1,18,25,4,'2026-08-13'), (2,11,8,5,'2026-08-26'), (3,4,8,3,'2026-08-19'),
  (4,2,12,5,'2026-08-25'), (5,25,1,5,'2026-08-29'), (6,6,12,4,'2026-09-01'),
  (7,26,4,5,'2026-08-25'), (8,12,4,3,'2026-09-01'), (9,1,4,4,'2026-08-31'),
  (10,21,19,5,'2026-09-02'), (11,27,10,4,'2026-09-02'), (12,5,10,4,'2026-08-30'),
  (13,9,17,3,'2026-09-03'), (14,4,24,1,'2026-08-31'), (15,18,2,4,'2026-09-04'),
  (16,3,2,5,'2026-09-06'), (17,25,6,5,'2026-09-11'), (18,10,25,2,'2026-09-12'),
  (19,5,9,5,'2026-09-08'), (20,8,9,4,'2026-09-14'), (21,26,16,4,'2026-09-13'),
  (22,2,16,5,'2026-09-08'), (23,18,14,5,'2026-09-13'), (24,24,15,4,'2026-09-18'),
  (25,14,8,3,'2026-09-19'), (26,22,3,5,'2026-09-18'), (27,18,5,3,'2026-09-15'),
  (28,2,13,5,'2026-09-16'), (29,21,4,5,'2026-09-27'), (30,9,3,4,'2026-09-22'),
  (31,12,24,4,'2026-09-24'), (32,25,24,5,'2026-09-25'), (33,18,1,5,'2026-10-01'),
  (34,22,23,4,'2026-09-29'), (35,25,2,5,'2026-10-06'), (36,26,7,5,'2026-10-08'),
  (37,22,18,5,'2026-10-07'), (38,12,12,4,'2026-10-01'), (39,1,21,4,'2026-10-10'),
  (40,8,14,5,'2026-10-06'), (41,23,20,4,'2026-10-08'), (42,8,4,4,'2026-10-08'),
  (43,9,18,2,'2026-10-10'), (44,25,18,5,'2026-10-05'), (45,2,4,5,'2026-10-14'),
  (46,20,10,5,'2026-10-17'), (47,2,17,2,'2026-10-18'), (48,2,19,4,'2026-10-21'),
  (49,21,10,5,'2026-10-20'), (50,5,12,5,'2026-10-23'), (51,22,12,4,'2026-10-26'),
  (52,12,11,5,'2026-10-29'), (53,3,17,5,'2026-11-01'), (54,9,8,3,'2026-10-27'),
  (55,2,18,3,'2026-11-01'), (56,5,18,5,'2026-11-07'), (57,3,18,5,'2026-11-02'),
  (58,26,17,5,'2026-11-05');
`;

// ── Schema reference shown in the "Schema" panel ──────────────────────────────
const SCHEMA_INFO = [
  { table: 'categories', cols: 'category_id, name, parent_id' },
  { table: 'brands', cols: 'brand_id, name, country, founded' },
  { table: 'products', cols: 'product_id, sku, name, category_id, brand_id, price, mrp, launched_on' },
  { table: 'stock', cols: 'product_id, on_hand, reserved' },
  { table: 'customers', cols: 'customer_id, first_name, last_name, email, city, tier, loyalty_points, joined_on, referred_by' },
  { table: 'orders', cols: 'order_id, customer_id, order_date, status, payment_method, coupon_code, discount, total_amount' },
  { table: 'order_items', cols: 'order_item_id, order_id, product_id, quantity, unit_price' },
  { table: 'reviews', cols: 'review_id, product_id, customer_id, rating, reviewed_on' },
];

// ── Result Table ──────────────────────────────────────────────────────────────
function ResultTable({ columns, rows, dark }) {
  if (!columns || columns.length === 0) return null;
  const headerBg = dark ? '#1e2a3a' : '#e3f2fd';
  const rowEvenBg = dark ? '#141c27' : '#f8f9fa';
  const borderColor = dark ? '#2a3a50' : '#dee2e6';

  return (
    <Box sx={{ overflowX: 'auto', borderRadius: 1, border: `1px solid ${borderColor}`, mt: 1 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, fontFamily: 'monospace' }}>
        <thead>
          <tr style={{ background: headerBg }}>
            {columns.map(col => (
              <th key={col} style={{
                padding: '6px 10px', textAlign: 'left', fontWeight: 700,
                borderBottom: `2px solid ${borderColor}`, color: dark ? '#90caf9' : '#1565c0',
                whiteSpace: 'nowrap',
              }}>{col}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} style={{ background: ri % 2 === 0 ? rowEvenBg : 'transparent' }}>
              {row.map((cell, ci) => (
                <td key={ci} style={{
                  padding: '5px 10px', borderBottom: `1px solid ${borderColor}`,
                  color: cell === null ? (dark ? '#546e7a' : '#9e9e9e') : 'inherit',
                  fontStyle: cell === null ? 'italic' : 'normal',
                  whiteSpace: 'nowrap', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis',
                }}>
                  {cell === null ? 'NULL' : String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Box>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
const SqlPlayground = memo(function SqlPlayground() {
  const theme = useTheme();
  const dark = theme.palette.mode === 'dark';

  const [db, setDb] = useState(null);
  const [initError, setInitError] = useState(null);
  const [loading, setLoading] = useState(true);

  const [sql, setSql] = useState('-- Try a query, or pick one from the dropdown above\nSELECT * FROM products;');
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [queryTime, setQueryTime] = useState(null);
  const [running, setRunning] = useState(false);
  const [rowCount, setRowCount] = useState(null);

  const [schemaOpen, setSchemaOpen] = useState(false);
  const [selectedSample, setSelectedSample] = useState('');
  const textareaRef = useRef(null);

  // ── Init sql.js ─────────────────────────────────────────────────────────────
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { default: initSqlJs } = await import('sql.js');
        // Bundled locally so the engine always matches the installed sql.js version and works offline
        const SQL = await initSqlJs({ locateFile: () => sqlWasmUrl });
        if (!mounted) return;
        const database = new SQL.Database();
        database.run(INIT_SQL);
        setDb(database);
      } catch (e) {
        if (mounted) setInitError(String(e));
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, []);

  // ── Run query ────────────────────────────────────────────────────────────────
  const runQuery = useCallback(() => {
    if (!db || !sql.trim()) return;
    setRunning(true);
    setError(null);
    setResults(null);

    try {
      const t0 = performance.now();
      const stmts = db.exec(sql);
      const elapsed = performance.now() - t0;

      if (stmts.length === 0) {
        setResults({ columns: [], rows: [] });
        setRowCount(0);
      } else {
        const last = stmts[stmts.length - 1];
        setResults({ columns: last.columns, rows: last.values });
        setRowCount(last.values.length);
      }
      setQueryTime(elapsed.toFixed(1));
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setRunning(false);
    }
  }, [db, sql]);

  // Ctrl+Enter shortcut
  const handleKeyDown = useCallback((e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runQuery();
    }
  }, [runQuery]);

  const handleSampleChange = (e) => {
    const val = e.target.value;
    setSelectedSample(val);
    if (val) setSql(val);
  };

  const copyToClipboard = () => navigator.clipboard.writeText(sql);

  const editorBg = dark ? '#0d1117' : '#f6f8fa';
  const editorColor = dark ? '#e6edf3' : '#24292f';
  const borderColor = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';

  return (
    <Box sx={{
      my: 3, borderRadius: 2.5, border: '1px solid', borderColor: 'divider',
      bgcolor: 'background.paper', overflow: 'hidden',
      boxShadow: '0 2px 12px rgba(0,0,0,0.07)',
    }}>
      {/* Header */}
      <Box sx={{
        px: 2, py: 1.2, borderBottom: '1px solid', borderColor: 'divider',
        display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap',
        background: dark
          ? 'linear-gradient(90deg, rgba(33,150,243,0.10), transparent)'
          : 'linear-gradient(90deg, rgba(33,150,243,0.06), transparent)',
      }}>
        <TableChart sx={{ color: 'primary.main', fontSize: 20 }} />
        <Typography variant="subtitle2" sx={{ fontWeight: 700, flex: 1, fontSize: '0.85rem' }}>
          SQL Playground — ShopNorth Database
        </Typography>

        {/* Sample query dropdown */}
        <FormControl size="small" sx={{ minWidth: 200 }}>
          <Select
            value={selectedSample}
            onChange={handleSampleChange}
            displayEmpty
            sx={{ fontSize: '0.75rem', height: 30 }}
          >
            {SAMPLE_QUERIES.map((q, i) => (
              <MenuItem key={i} value={q.sql} disabled={i === 0} sx={{ fontSize: '0.78rem' }}>
                {q.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <Tooltip title="Toggle schema reference">
          <Chip
            icon={schemaOpen ? <ExpandLess sx={{ fontSize: 14 }} /> : <ExpandMore sx={{ fontSize: 14 }} />}
            label="Schema"
            size="small"
            variant="outlined"
            onClick={() => setSchemaOpen(o => !o)}
            sx={{ fontSize: '0.7rem', height: 26, cursor: 'pointer' }}
          />
        </Tooltip>
      </Box>

      {/* Schema panel */}
      <Collapse in={schemaOpen}>
        <Box sx={{
          px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider',
          bgcolor: dark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)',
          display: 'flex', flexWrap: 'wrap', gap: 1,
        }}>
          {SCHEMA_INFO.map(s => (
            <Box key={s.table} sx={{
              fontFamily: 'monospace', fontSize: 11.5,
              bgcolor: dark ? '#1a2535' : '#e8f4fd',
              border: '1px solid', borderColor: dark ? '#2a3a50' : '#b3d4f5',
              borderRadius: 1, px: 1.2, py: 0.8, minWidth: 160,
            }}>
              <Typography sx={{ fontWeight: 700, color: 'primary.main', fontSize: 12 }}>
                {s.table}
              </Typography>
              <Typography sx={{ color: 'text.secondary', fontSize: 10.5, mt: 0.25 }}>
                {s.cols}
              </Typography>
            </Box>
          ))}
        </Box>
      </Collapse>

      {/* Editor */}
      <Box sx={{ px: 2, pt: 1.5, pb: 1 }}>
        <Box sx={{ position: 'relative' }}>
          <textarea
            ref={textareaRef}
            value={sql}
            onChange={e => setSql(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={6}
            spellCheck={false}
            placeholder="Write your SQL query here…"
            style={{
              width: '100%', boxSizing: 'border-box',
              fontFamily: FONT_MONO,
              fontSize: 13, lineHeight: 1.6,
              padding: '10px 12px', borderRadius: 6,
              border: `1px solid ${borderColor}`,
              background: editorBg, color: editorColor,
              outline: 'none', resize: 'vertical',
              minHeight: 110,
            }}
          />
        </Box>

        {/* Controls */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1, flexWrap: 'wrap' }}>
          <Button
            variant="contained"
            size="small"
            startIcon={running ? <CircularProgress size={14} color="inherit" /> : <PlayArrow />}
            onClick={runQuery}
            disabled={!db || running || !sql.trim()}
            sx={{ fontWeight: 600, px: 2, height: 32, textTransform: 'none' }}
          >
            {running ? 'Running…' : 'Run Query'}
          </Button>

          <Typography variant="caption" sx={{ color: 'text.disabled', fontSize: '0.7rem' }}>
            Ctrl+Enter
          </Typography>

          <Tooltip title="Copy SQL">
            <IconButton size="small" onClick={copyToClipboard} sx={{ ml: 0.5 }}>
              <ContentCopy sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>

          <Tooltip title="Clear editor">
            <IconButton size="small" onClick={() => { setSql(''); setResults(null); setError(null); }}>
              <Refresh sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>

          {/* Status chips */}
          {queryTime !== null && !error && results && (
            <Box sx={{ display: 'flex', gap: 0.5, ml: 'auto', flexShrink: 0 }}>
              <Chip
                icon={<CheckCircle sx={{ fontSize: '0.8rem !important' }} />}
                label={`${rowCount} row${rowCount !== 1 ? 's' : ''}`}
                size="small" color="success" variant="outlined"
                sx={{ fontSize: '0.7rem', height: 22 }}
              />
              <Chip
                label={`${queryTime}ms`}
                size="small" variant="outlined"
                sx={{ fontSize: '0.7rem', height: 22 }}
              />
            </Box>
          )}
        </Box>
      </Box>

      {/* Init state messages */}
      {loading && (
        <AppLoader variant="inline" label="Loading SQL engine (sql.js WebAssembly)…" />
      )}
      {initError && (
        <Alert severity="error" sx={{ mx: 2, mb: 1.5, fontSize: '0.8rem' }}>
          Failed to load SQL engine: {initError}
        </Alert>
      )}

      {/* Error */}
      {error && (
        <Box sx={{ mx: 2, mb: 1.5, p: 1.5, borderRadius: 1.5, bgcolor: dark ? 'rgba(229,57,53,0.1)' : '#fff5f5', border: '1px solid', borderColor: dark ? 'rgba(229,57,53,0.3)' : '#fecdd3' }}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
            <ErrorOutline sx={{ color: 'error.main', fontSize: 18, mt: 0.1, flexShrink: 0 }} />
            <Typography sx={{ fontFamily: 'monospace', fontSize: 12.5, color: 'error.main', whiteSpace: 'pre-wrap' }}>
              {error}
            </Typography>
          </Box>
        </Box>
      )}

      {/* Results */}
      {results && !error && (
        <Box sx={{ px: 2, pb: 2 }}>
          {results.columns.length === 0 ? (
            <Alert severity="success" sx={{ fontSize: '0.8rem' }}>Query executed successfully (no rows returned)</Alert>
          ) : (
            <ResultTable columns={results.columns} rows={results.rows} dark={dark} />
          )}
        </Box>
      )}

      {/* Footer */}
      <Box sx={{
        px: 2, py: 0.75, borderTop: '1px solid', borderColor: 'divider',
        bgcolor: dark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)',
        display: 'flex', gap: 1, flexWrap: 'wrap',
      }}>
        {['categories(12)', 'brands(8)', 'products(28)', 'stock(28)', 'customers(30)', 'orders(117)', 'order_items(173)', 'reviews(58)'].map(t => (
          <Chip key={t} label={t} size="small" variant="outlined"
            sx={{ fontSize: '0.65rem', height: 20, borderRadius: 1 }} />
        ))}
        <Typography variant="caption" sx={{ ml: 'auto', color: 'text.disabled', alignSelf: 'center', fontSize: '0.65rem' }}>
          In-browser SQLite · data resets on page reload
        </Typography>
      </Box>
    </Box>
  );
});

export default SqlPlayground;
