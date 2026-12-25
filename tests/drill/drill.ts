// Steps of the outage and crash drill that need only HTTP. scripts/drill.sh stops and starts the services.
// Usage: node tests/drill/drill.ts start|wait-retry|status|finish <order number>
const [step, number = ''] = process.argv.slice(2);
const api = process.env.API_URL ?? 'http://localhost:8088';
const sink = process.env.SINK_URL ?? 'http://localhost:8090';
const headers = { authorization: `Bearer ${process.env.TOKEN}`, 'content-type': 'application/json' };

interface Detail {
  id: string;
  state: string;
  providers: { provider: string; state: string; attempts: number }[];
  payloads: { provider: string }[];
  notifications: { channel: string; sentAt: string | null }[];
}

// The answers are checked by the drill itself.
// biome-ignore lint/suspicious/noExplicitAny: loose JSON
type Json = any;
async function request(path: string, init: { method?: string; body?: object } = {}) {
  const response = await fetch(api + path, {
    method: init.method,
    headers,
    body: init.body && JSON.stringify(init.body),
  });
  if (!response.ok) throw new Error(`${path} answered ${response.status}: ${await response.text()}`);
  return { status: response.status, body: (await response.json()) as Json };
}
async function detail(): Promise<Detail> {
  const { body: list } = await request(`/api/orders?q=${number}`);
  const query = `{ order(id: "${list[0].id}") { id state providers { provider state attempts }
    payloads { provider } notifications { channel sentAt } } }`;
  return (await request('/api/graphql', { method: 'POST', body: { query } })).body.data.order;
}
async function until(what: string, seconds: number, test: (d: Detail) => boolean): Promise<Detail> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
    const d = await detail();
    if (test(d)) return d;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(await detail())}`);
}
const show = (d: Detail) =>
  `${number} ${d.state}: ${d.providers.map((p) => `${p.provider} ${p.state} after ${p.attempts}`).join(', ')}`;
const order = { number, parcel: '014-2201', address: '12 Mill Avenue', county: 'Essex' };

switch (step) {
  case 'start': {
    const { status } = await request('/api/orders', { method: 'POST', body: order });
    console.log(`order ${number} created (${status})`);
    break;
  }
  case 'wait-retry':
    console.log(
      show(
        await until(
          'two failed attempts',
          60,
          (d) => d.providers.some((p) => p.provider === 'court' && p.attempts >= 3) && d.payloads.length === 2,
        ),
      ),
    );
    break;
  case 'status':
    console.log(show(await detail()));
    break;
  case 'finish': {
    console.log(show(await until('review', 120, (d) => d.state === 'review')));
    const repeat = await request('/api/orders', { method: 'POST', body: order });
    const { id } = await detail();
    await request(`/api/orders/${id}/release`, { method: 'POST', body: {} });
    const d = await until(
      'notifications',
      60,
      (x) => x.notifications.length > 0 && x.notifications.every((n) => n.sentAt),
    );
    await new Promise((resolve) => setTimeout(resolve, 3000)); // time for a duplicate to show up
    const deliveries: { channel: string }[] = (await (
      await fetch(`${sink}/deliveries?orderNumber=${number}`)
    ).json()) as Json;
    console.log(show(d));
    const checks: [string, unknown, unknown][] = [
      ['order state', d.state, 'released'],
      [
        'stored payloads',
        d.payloads
          .map((p) => p.provider)
          .sort()
          .join(' '),
        'court records tax',
      ],
      ['repeated create request', repeat.status, 200],
      [
        'deliveries counted by the receiver',
        deliveries
          .map((x) => x.channel)
          .sort()
          .join(' '),
        'email webhook',
      ],
    ];
    for (const [name, actual, expected] of checks)
      console.log(`${actual === expected ? 'PASS' : 'FAIL'}  ${name}: ${actual}`);
    if (checks.some(([, actual, expected]) => actual !== expected)) process.exit(1);
    console.log('drill passed: the order finished exactly once');
    break;
  }
  default:
    throw new Error(`unknown step ${step}`);
}

export {};
