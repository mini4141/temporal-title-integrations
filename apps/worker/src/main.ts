import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import {
  makeWorkflowExporter,
  OpenTelemetryActivityInboundInterceptor,
} from '@temporalio/interceptors-opentelemetry/lib/worker/index.js';
import { DefaultLogger, NativeConnection, Runtime, Worker } from '@temporalio/worker';
import { Database, env, log } from '@title/platform';
import { resource, traceExporter } from '@title/platform/telemetry';
import { createActivities } from './activities.ts';

const levels = { TRACE: 'trace', DEBUG: 'debug', INFO: 'info', WARN: 'warn', ERROR: 'error' } as const;
Runtime.install({
  logger: new DefaultLogger('INFO', ({ level, message, meta }) =>
    log[levels[level]](
      { workflowId: meta?.workflowId, activityType: meta?.activityType, attempt: meta?.attempt },
      message,
    ),
  ),
});

const db = new Database();
const connection = await connect();
const worker = await Worker.create({
  connection,
  taskQueue: 'title-orders',
  workflowsPath: fileURLToPath(new URL('./workflows/index.ts', import.meta.url)),
  activities: createActivities(db, {
    providerUrls: { tax: env('TAX_URL'), records: env('RECORDS_URL'), court: env('COURT_URL') },
    smtpUrl: env('SMTP_URL'),
    webhookUrl: env('WEBHOOK_URL'),
  }),
  shutdownGraceTime: '10 seconds',
  sinks: { exporter: makeWorkflowExporter(traceExporter, resource) },
  interceptors: {
    workflowModules: [
      fileURLToPath(import.meta.resolve('@temporalio/interceptors-opentelemetry/lib/workflow-interceptors.js')),
    ],
    activity: [(ctx) => ({ inbound: new OpenTelemetryActivityInboundInterceptor(ctx) })],
  },
});

const health = createServer((_req, res) => {
  const ok = worker.getState() === 'RUNNING';
  res
    .writeHead(ok ? 200 : 503, { 'content-type': 'application/json' })
    .end(JSON.stringify({ worker: worker.getState() }));
}).listen(Number(process.env.PORT ?? 8080));

await worker.run();
health.close();
await db.close();
await connection.close();
process.exit(0);

async function connect(): Promise<NativeConnection> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await NativeConnection.connect({ address: env('TEMPORAL_ADDRESS') });
    } catch (err) {
      if (attempt === 30) throw err;
      log.warn({ attempt }, 'Temporal is not reachable yet');
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}
