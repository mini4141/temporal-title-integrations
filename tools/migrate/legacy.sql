-- The old system: MySQL, one table, amounts and flags as text, tenant as a branch code.
CREATE TABLE IF NOT EXISTS title_orders (
  order_no    VARCHAR(20) PRIMARY KEY,
  branch_code CHAR(3) NOT NULL,
  parcel_no   VARCHAR(30) NOT NULL,
  prop_addr   VARCHAR(120) NOT NULL,
  county_nm   VARCHAR(40) NOT NULL,
  tax_status  CHAR(1) NOT NULL,
  tax_amount  DECIMAL(10,2) NOT NULL,
  closed_on   DATETIME NOT NULL
);
INSERT IGNORE INTO title_orders
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60)
SELECT CONCAT('L-', 10000 + i),
       IF(i % 5 < 3, 'HBR', 'CVE'),
       CONCAT(LPAD(i * 37 % 1000, 3, '0'), '-', LPAD(i * 911 % 10000, 4, '0')),
       CONCAT(100 + i * 7, ' ', ELT(1 + i % 6, 'Maple Street', 'Harbor Road', 'Birch Lane', 'Mill Avenue', 'Orchard Way', 'Quarry Drive')),
       ELT(1 + i % 4, 'Essex', 'Monroe', 'Kent', 'Orange'),
       ELT(1 + i % 3, 'P', 'D', 'X'),
       IF(i % 3 = 0, 0, 500 + i * 41.25),
       '2026-09-01 14:00:00' + INTERVAL i DAY
FROM n;
