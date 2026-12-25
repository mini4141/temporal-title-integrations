CREATE FUNCTION current_tenant() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_tenant ON tenants USING (slug = current_setting('app.tenant_slug', true));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['orders', 'provider_requests', 'provider_payloads', 'documents', 'outbox', 'order_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY own_tenant ON %I USING (tenant_id = (SELECT current_tenant()))', t);
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA public TO title_app;
GRANT SELECT ON tenants, orders, provider_requests, provider_payloads, documents, outbox, order_events TO title_app;
GRANT INSERT ON orders, provider_requests, provider_payloads, documents, outbox, order_events TO title_app;
GRANT UPDATE ON orders, provider_requests, outbox TO title_app;
GRANT UPDATE (name, theme) ON tenants TO title_app;

-- PostgreSQL does not let a non-leakproof operator such as jsonb @> run before a row level security filter,
-- so title_app could never use the GIN index directly. This function runs as the owner, filters by tenant
-- itself and returns only the newest version of each matching document.
CREATE FUNCTION search_documents(filter jsonb) RETURNS TABLE (order_id uuid, version int, body jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.order_id, d.version, d.body
  FROM documents d
  WHERE d.body @> filter
    AND d.tenant_id = (SELECT current_tenant())
    AND NOT EXISTS (SELECT 1 FROM documents n WHERE n.order_id = d.order_id AND n.version > d.version)
  ORDER BY d.created_at DESC
  LIMIT 100
$$;
REVOKE EXECUTE ON FUNCTION search_documents(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION search_documents(jsonb) TO title_app;
