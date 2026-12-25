import {
  ActivityFailure,
  condition,
  defineSignal,
  log,
  proxyActivities,
  setHandler,
  workflowInfo,
} from '@temporalio/workflow';
import type { Normalized, Provider } from '@title/schemas';
import type { Activities } from '../activities.ts';
import { reviewDeadline } from './deadline.ts';

export interface OrderInput {
  tenant: string;
  timeZone: string;
  orderId: string;
  number: string;
  parcel: string;
}
export const releaseSignal = defineSignal<[{ by: string }]>('release');

// Providers may be away for hours. The timeout per attempt is short, so an attempt lost with a crashed worker is repeated soon.
const providers = proxyActivities<Activities>({
  startToCloseTimeout: '10 seconds',
  retry: { initialInterval: '1 second', backoffCoefficient: 2, maximumInterval: '5 seconds' },
});
const own = proxyActivities<Activities>({
  startToCloseTimeout: '15 seconds',
  retry: { initialInterval: '500 milliseconds', maximumInterval: '10 seconds' },
});

export async function titleOrder(order: OrderInput): Promise<{ released: true; missing: Provider[] }> {
  let release: { by: string } | undefined;
  setHandler(releaseSignal, (request) => {
    release ??= request;
  });

  await own.startGathering(order);
  const [tax, records, court] = await Promise.all([
    gather(order, 'tax'),
    gather(order, 'records'),
    gather(order, 'court'),
  ]);
  const missing = await own.mergeReport(order, { tax, records, court });

  // Date.now() is replayed by the workflow sandbox; Temporal.Now would not be deterministic here.
  const now = Date.now();
  const deadline = reviewDeadline(now, order.timeZone);
  log.info('waiting for the reviewer', { deadline: deadline.toString(), workflowId: workflowInfo().workflowId });
  if (!(await condition(() => release !== undefined, deadline.epochMilliseconds - now))) {
    await own.escalate(order, deadline.toString());
    await condition(() => release !== undefined);
  }

  const channels = await own.releaseReport(order, (release as unknown as { by: string }).by);
  await Promise.all(channels.map((channel) => own.deliver(order, channel)));
  return { released: true, missing };
}

/** A malformed answer does not stop the order: the reviewer sees the rejection and completes the report. */
async function gather<P extends Provider>(order: OrderInput, provider: P): Promise<Normalized[P] | null> {
  try {
    return (await providers.askProvider(order, provider)) as Normalized[P];
  } catch (err) {
    if (err instanceof ActivityFailure && (err.cause as { type?: string })?.type === 'MalformedPayload') return null;
    throw err;
  }
}
