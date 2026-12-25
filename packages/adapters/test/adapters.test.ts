import type { AddressInfo } from 'node:net';
import { MalformedPayload, type Provider } from '@title/schemas';
import { court } from '@title/stubs/court.ts';
import { records } from '@title/stubs/records.ts';
import { tax } from '@title/stubs/tax.ts';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchRaw, normalize } from '../src/index.ts';

// The adapters talk to the real stub providers over HTTP.
const servers: FastifyInstance[] = [];
const urls = {} as Record<Provider, string>;

beforeAll(async () => {
  for (const [name, plugin] of Object.entries({ tax, records, court })) {
    const app = Fastify();
    await app.register(plugin);
    await app.listen({ port: 0 });
    urls[name as Provider] = `http://localhost:${(app.server.address() as AddressInfo).port}`;
    servers.push(app);
  }
});
afterAll(() => Promise.all(servers.map((s) => s.close())));

const lookup = { parcel: '014-2201', correlationId: 'test' };

describe('provider adapters', () => {
  it('REST: tax status in cents', async () => {
    const raw = await fetchRaw('tax', urls.tax, lookup);
    expect(raw.protocol).toBe('rest');
    expect(normalize('tax', raw)).toEqual({
      year: 2026,
      amountDueCents: expect.any(Number),
      status: expect.stringMatching(/^(paid|due|delinquent)$/),
    });
  });

  it('GraphQL: deeds and liens', async () => {
    const value = normalize('records', await fetchRaw('records', urls.records, lookup));
    expect(value.deeds).toHaveLength(2);
    expect(value.liens[0]?.amountCents).toBeGreaterThan(0);
  });

  it('SOAP: judgments with US dates and thousands separators', async () => {
    const raw = await fetchRaw('court', urls.court, lookup);
    expect(raw.body).toContain('<soap:Envelope');
    const [judgment] = normalize('court', raw).judgments;
    expect(judgment?.filedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(judgment?.amountCents).toBeGreaterThanOrEqual(125000);
  });

  it('rejects an answer of the wrong shape', async () => {
    const raw = await fetchRaw('court', urls.court, { ...lookup, parcel: 'BAD-1' });
    expect(() => normalize('court', raw)).toThrow(MalformedPayload);
  });
});
