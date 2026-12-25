// One program, four roles: the three outside providers and the webhook sink. STUB picks the role.
import Fastify from 'fastify';
import { court } from './court.ts';
import { records } from './records.ts';
import { sink } from './sink.ts';
import { tax } from './tax.ts';

const roles = { tax, records, court, sink };
const role = process.env.STUB as keyof typeof roles;
const app = Fastify({ logger: { base: { service: `stub-${role}` } }, disableRequestLogging: role === 'sink' });
app.get('/healthz', { logLevel: 'warn' }, () => ({ status: 'ok' }));
await app.register(roles[role]);
await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 8080) });
process.on('SIGTERM', () => app.close().then(() => process.exit(0)));
