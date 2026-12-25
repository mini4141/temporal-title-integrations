import type { FastifyInstance } from 'fastify';

interface Delivery {
  channel: 'webhook' | 'email';
  orderNumber: string;
  key: string;
  at: string;
}

/**
 * Receives webhooks, and hears from the mail catcher about every message it accepted.
 * It counts every delivery and drops nothing, so a duplicate would be visible.
 */
export async function sink(app: FastifyInstance) {
  const deliveries: Delivery[] = [];
  const add = (channel: Delivery['channel'], orderNumber: string, key: string) => {
    deliveries.push({ channel, orderNumber, key, at: Temporal.Now.instant().toString() });
    app.log.info({ channel, orderNumber }, 'delivery');
  };
  app.post<{ Body: { orderNumber: string } }>('/hook', (req) => {
    add('webhook', req.body.orderNumber, String(req.headers['idempotency-key']));
    return { received: true };
  });
  app.post<{ Body: { Subject: string; MessageID: string } }>('/mail', (req) => {
    add('email', /Order (\S+)/.exec(req.body.Subject)?.[1] ?? '', req.body.MessageID);
    return { received: true };
  });
  app.get<{ Querystring: { orderNumber?: string } }>('/deliveries', (req) =>
    deliveries.filter((d) => !req.query.orderNumber || d.orderNumber === req.query.orderNumber),
  );
}
