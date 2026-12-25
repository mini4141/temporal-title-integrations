import type { FastifyInstance } from 'fastify';
import { GraphQLScalarType } from 'graphql';
import mercurius from 'mercurius';
import type { Principal } from './auth.ts';
import type { Orders } from './orders.ts';

const schema = `
  scalar JSON
  scalar DateTime
  type ProviderRequest { provider: String! state: String! attempts: Int! error: String }
  type Document { version: Int! body: JSON! editedBy: String! }
  type Payload { provider: String! protocol: String! body: String! receivedAt: DateTime! }
  type Notification { channel: String! sentAt: DateTime }
  type Event { id: ID! type: String! data: JSON! at: DateTime! }
  type Order {
    id: ID! number: String! parcel: String! address: String! county: String! state: String! source: String!
    workflowId: String releasedBy: String escalatedAt: DateTime createdAt: DateTime! updatedAt: DateTime!
    providers: [ProviderRequest!]! document: Document payloads: [Payload!]!
    notifications: [Notification!]! events: [Event!]!
  }
  type DocumentMatch { orderId: ID! number: String! version: Int! body: JSON! }
  input DocumentFilter { taxStatus: String county: String debtor: String }
  type Query {
    order(id: ID!): Order
    searchDocuments(filter: DocumentFilter!): [DocumentMatch!]!
  }
`;
interface Context {
  principal: Principal;
}

export async function graphql(app: FastifyInstance, { orders }: { orders: Orders }) {
  await app.register(mercurius.default, {
    schema,
    path: '/api/graphql',
    queryDepth: 6,
    context: (req) => ({ principal: req.principal }),
    resolvers: {
      JSON: new GraphQLScalarType({ name: 'JSON' }),
      DateTime: new GraphQLScalarType({
        name: 'DateTime',
        serialize: (value) => (value instanceof Date ? value.toISOString() : value),
      }),
      Query: {
        order: (_: unknown, { id }: { id: string }, ctx: unknown) => orders.detail((ctx as Context).principal, id),
        searchDocuments: (
          _: unknown,
          { filter }: { filter: { taxStatus?: string; county?: string; debtor?: string } },
          ctx: unknown,
        ) =>
          orders.search((ctx as Context).principal, {
            ...(filter.taxStatus && { taxes: { status: filter.taxStatus } }),
            ...(filter.county && { property: { county: filter.county } }),
            ...(filter.debtor && { judgments: [{ debtor: filter.debtor }] }),
          }),
      },
    },
  });
}
