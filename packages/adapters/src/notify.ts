import { createTransport } from 'nodemailer';

export type Channel = 'email' | 'webhook';
export interface Notification {
  /** Same value on every attempt, so a receiver can drop a repeated delivery. */
  key: string;
  tenant: string;
  orderNumber: string;
  releasedBy: string;
}
export interface SinkConfig {
  smtpUrl: string;
  webhookUrl: string;
}

/** Notification router: which channels hear about a released report. */
export const routeRelease = (): Channel[] => ['email', 'webhook'];

const senders: Record<Channel, (n: Notification, config: SinkConfig) => Promise<void>> = {
  email: async (n, { smtpUrl }) => {
    const transport = createTransport(smtpUrl);
    try {
      await transport.sendMail({
        from: 'orders@title.example',
        to: `closing@${n.tenant}.example`,
        subject: `Order ${n.orderNumber} released`,
        text: `The title report for order ${n.orderNumber} was released by ${n.releasedBy}.`,
        messageId: `<${n.key}@title.example>`,
      });
    } finally {
      transport.close();
    }
  },
  webhook: async (n, { webhookUrl }) => {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': n.key },
      body: JSON.stringify({ event: 'order.released', tenant: n.tenant, orderNumber: n.orderNumber }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`webhook answered ${response.status}`);
  },
};

export const send = (channel: Channel, n: Notification, config: SinkConfig) => senders[channel](n, config);
