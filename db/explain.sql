-- Query plans on 20,000 documents. Everything is rolled back.
\set QUIET on
BEGIN;
SET LOCAL client_min_messages = warning;
INSERT INTO orders (tenant_id, number, parcel, address, county, state)
  SELECT t.id, 'PLAN-' || g, 'P-' || g, g || ' Test Road', 'Essex', 'review'
  FROM tenants t, generate_series(1, 10000) g;
INSERT INTO documents (order_id, version, tenant_id, body, edited_by)
  SELECT o.id, 1, o.tenant_id, jsonb_build_object(
    'property', jsonb_build_object('parcel', o.parcel, 'county', o.county),
    'taxes', jsonb_build_object('status', CASE WHEN o.number LIKE '%77' THEN 'delinquent' ELSE 'paid' END)), 'plan'
  FROM orders o WHERE o.number LIKE 'PLAN-%';
-- New entries wait in a pending list until vacuum moves them into the index; do that now.
SELECT gin_clean_pending_list('documents_body_idx') \g /dev/null
ANALYZE documents; ANALYZE orders;
SELECT set_config('app.tenant_slug', 'harbor', true), set_config('app.tenant_id', id::text, true)
  FROM tenants WHERE slug = 'harbor' \g /dev/null

\echo == 1. Body of search_documents(): the GIN index finds the matches, then the tenant filter applies
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY OFF)
SELECT d.order_id FROM documents d
WHERE d.body @> '{"taxes": {"status": "delinquent"}}' AND d.tenant_id = (SELECT current_tenant());

SET LOCAL ROLE title_app;
SET LOCAL enable_seqscan = off;
\echo == 2. The same filter written by the restricted role. Sequential scans are discouraged, and still the index cannot be used
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY OFF)
SELECT d.order_id FROM documents d WHERE d.body @> '{"taxes": {"status": "delinquent"}}';

RESET enable_seqscan;
\echo == 3. Orders grid of one tenant
EXPLAIN (ANALYZE, COSTS OFF, SUMMARY OFF)
SELECT * FROM orders WHERE number = 'PLAN-4242';
ROLLBACK;
