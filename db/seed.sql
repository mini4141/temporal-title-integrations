INSERT INTO tenants (slug, name, timezone, theme) VALUES
  ('harbor', 'Harbor Title Group', 'America/New_York', '{"primary": "#0b4f6c", "accent": "#d9822b", "mark": "H"}'),
  ('cove', 'Cove Settlement', 'America/Los_Angeles', '{"primary": "#5b2a86", "accent": "#0f9d7a", "mark": "C"}')
ON CONFLICT (slug) DO NOTHING;
