import type { FastifyInstance } from 'fastify';
import { facts, latency } from './data.ts';

export async function tax(app: FastifyInstance) {
  app.get<{ Params: { parcel: string } }>('/parcels/:parcel/taxes', async (req) => {
    await latency();
    const f = facts(req.params.parcel);
    const standing = (['PAID', 'DUE', 'DELINQUENT'] as const)[f.seed % 3];
    return {
      parcel: req.params.parcel,
      tax_year: 2026,
      amount_due: standing === 'PAID' ? '0.00' : (900 + (f.seed % 4000) + 0.5).toFixed(2),
      standing,
    };
  });
}
