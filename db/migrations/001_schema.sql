-- The schema owner runs migrations only. The services connect as title_app, which is subject to row level security.
CREATE TABLE tenants (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug     text NOT NULL UNIQUE CHECK (slug ~ '^[a-z]+$'),
  name     text NOT NULL,
  timezone text NOT NULL DEFAULT 'America/New_York',
  theme    jsonb NOT NULL
);

CREATE TABLE orders (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants,
  number       text NOT NULL,
  parcel       text NOT NULL,
  address      text NOT NULL,
  county       text NOT NULL,
  state        text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'gathering', 'review', 'released')),
  source       text NOT NULL DEFAULT 'portal' CHECK (source IN ('portal', 'legacy')),
  workflow_id  text,
  released_by  text,
  escalated_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);

-- State correlation: one row per outside request, tied to the provider by correlation_id.
CREATE TABLE provider_requests (
  order_id       uuid NOT NULL REFERENCES orders,
  provider       text NOT NULL CHECK (provider IN ('tax', 'records', 'court')),
  tenant_id      uuid NOT NULL REFERENCES tenants,
  correlation_id text NOT NULL UNIQUE,
  state          text NOT NULL CHECK (state IN ('running', 'retrying', 'done', 'rejected')),
  attempts       int NOT NULL DEFAULT 1,
  error          text,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, provider)
);

CREATE TABLE provider_payloads (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants,
  order_id    uuid NOT NULL REFERENCES orders,
  provider    text NOT NULL,
  raw         jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, provider)
);

CREATE TABLE documents (
  order_id   uuid NOT NULL REFERENCES orders,
  version    int NOT NULL CHECK (version > 0),
  tenant_id  uuid NOT NULL REFERENCES tenants,
  body       jsonb NOT NULL,
  edited_by  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, version)
);
CREATE INDEX documents_body_idx ON documents USING gin (body jsonb_path_ops);

CREATE TABLE outbox (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants,
  order_id   uuid NOT NULL REFERENCES orders,
  channel    text NOT NULL CHECK (channel IN ('email', 'webhook')),
  payload    jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at    timestamptz,
  UNIQUE (order_id, channel)
);

CREATE TABLE order_events (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants,
  order_id  uuid NOT NULL REFERENCES orders,
  type      text NOT NULL,
  data      jsonb NOT NULL DEFAULT '{}',
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events (order_id, id);

-- Every event reaches the API processes, which pass it on to the browsers of that tenant.
CREATE FUNCTION publish_order_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('order_events', jsonb_build_object(
    'id', NEW.id, 'tenantId', NEW.tenant_id, 'orderId', NEW.order_id,
    'type', NEW.type, 'data', NEW.data, 'at', NEW.at)::text);
  RETURN NEW;
END $$;
CREATE TRIGGER order_events_publish AFTER INSERT ON order_events
  FOR EACH ROW EXECUTE FUNCTION publish_order_event();

-- Raw payloads are evidence: nobody changes them, not even the owner by accident.
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is insert-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER provider_payloads_immutable BEFORE UPDATE OR DELETE ON provider_payloads
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
