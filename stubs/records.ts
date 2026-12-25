import type { FastifyInstance } from 'fastify';
import mercurius from 'mercurius';
import { facts, latency, two } from './data.ts';

const schema = `
  type Deed { instrumentNo: String! grantor: String! grantee: String! recorded: String! }
  type Encumbrance { holder: String! amount: String! }
  type Parcel { id: ID! deeds: [Deed!]! encumbrances: [Encumbrance!]! }
  type Query { parcel(id: ID!): Parcel }
`;

export async function records(app: FastifyInstance) {
  await app.register(mercurius.default, {
    schema,
    resolvers: {
      Query: {
        parcel: async (_: unknown, { id }: { id: string }) => {
          await latency();
          const f = facts(id);
          const date = (year: number) => `${year}-${two(f.month)}-${two(f.day)}`;
          const number = (year: number) => `${year}-${String(f.seed % 1_000_000).padStart(6, '0')}`;
          return {
            id,
            deeds: [
              { instrumentNo: number(f.year), grantor: f.seller, grantee: f.owner, recorded: date(f.year) },
              { instrumentNo: number(f.year - 9), grantor: f.builder, grantee: f.seller, recorded: date(f.year - 9) },
            ],
            encumbrances: [{ holder: f.lender, amount: `${120 + (f.seed % 300)}000.00` }],
          };
        },
      },
    },
  });
}
