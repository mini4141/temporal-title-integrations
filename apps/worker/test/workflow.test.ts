import { fileURLToPath } from 'node:url';
import { ApplicationFailure } from '@temporalio/common';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Activities } from '../src/activities.ts';
import { reviewDeadline } from '../src/workflows/deadline.ts';
import { type OrderInput, releaseSignal, titleOrder } from '../src/workflows/index.ts';

let env: TestWorkflowEnvironment;
beforeAll(async () => {
  env = await TestWorkflowEnvironment.createTimeSkipping();
});
afterAll(() => env?.teardown());

const order: OrderInput = { tenant: 'harbor', timeZone: 'America/New_York', orderId: 'id', number: 'T-1', parcel: 'P' };

/** Runs one order with fake activities. The court provider fails `outages` times first. */
async function run(options: { outages?: number; malformed?: boolean; releaseAfter?: '5 days' }) {
  const calls: string[] = [];
  let courtAttempts = 0;
  const activities: Activities = {
    startGathering: async () => {},
    askProvider: async (_order, provider) => {
      if (provider !== 'court') return {} as never;
      courtAttempts++;
      if (courtAttempts <= (options.outages ?? 0)) throw new Error('connection refused');
      if (options.malformed) throw ApplicationFailure.nonRetryable('wrong shape', 'MalformedPayload');
      return { judgments: [] };
    },
    mergeReport: async (_order, parts) => (parts.court ? [] : ['court']),
    escalate: async () => void calls.push('escalate'),
    releaseReport: async (_order, by) => {
      calls.push(`release by ${by}`);
      return ['email', 'webhook'];
    },
    deliver: async (_order, channel) => void calls.push(channel),
  };
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue: 'test',
    workflowsPath: fileURLToPath(new URL('../src/workflows/index.ts', import.meta.url)),
    activities,
  });
  const result = await worker.runUntil(async () => {
    const handle = await env.client.workflow.start(titleOrder, {
      taskQueue: 'test',
      workflowId: `order-${crypto.randomUUID()}`,
      args: [order],
    });
    await env.sleep(options.releaseAfter ?? '1 minute');
    await handle.signal(releaseSignal, { by: 'rio' });
    await handle.signal(releaseSignal, { by: 'someone else' });
    return handle.result();
  });
  return { calls, courtAttempts, result };
}

describe('order workflow with skipped time', () => {
  it('retries a provider until it answers, then releases on the first signal and notifies once per channel', async () => {
    const { calls, courtAttempts, result } = await run({ outages: 4 });
    expect(courtAttempts).toBe(5);
    expect(calls.sort()).toEqual(['email', 'release by rio', 'webhook']);
    expect(result).toEqual({ released: true, missing: [] });
  });

  it('escalates when the reviewer misses the deadline', async () => {
    const { calls } = await run({ releaseAfter: '5 days' });
    expect(calls[0]).toBe('escalate');
    expect(calls).toContain('release by rio');
  });

  it('goes on without a provider whose answer is malformed, and does not ask again', async () => {
    const { courtAttempts, result } = await run({ malformed: true });
    expect(courtAttempts).toBe(1);
    expect(result.missing).toEqual(['court']);
  });
});

it('sets the deadline to 17:00 on the next business day, across a weekend and the clock change', () => {
  const friday = Temporal.ZonedDateTime.from('2026-03-06T15:00[America/New_York]').epochMilliseconds;
  expect(reviewDeadline(friday, 'America/New_York').toString()).toBe('2026-03-09T21:00:00Z');
});
