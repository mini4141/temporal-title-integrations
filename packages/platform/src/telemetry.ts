// Loaded with `node --import`, before the application, so that pg and http can be instrumented.
import { AzureMonitorTraceExporter } from '@azure/monitor-opentelemetry-exporter';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { Resource } from '@opentelemetry/resources';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { BatchSpanProcessor, type SpanExporter } from '@opentelemetry/sdk-trace-base';

const azure = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING;

export const resource = new Resource({ 'service.name': process.env.OTEL_SERVICE_NAME ?? 'title' });
export const traceExporter = (
  azure ? new AzureMonitorTraceExporter({ connectionString: azure }) : new OTLPTraceExporter()
) as SpanExporter;

if (azure || process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  new NodeSDK({
    resource,
    spanProcessors: [new BatchSpanProcessor(traceExporter, { scheduledDelayMillis: 1000 })],
    instrumentations: [
      new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => /healthz|\/api\/events/.test(req.url ?? '') }),
      new PgInstrumentation({ requireParentSpan: true }),
      new UndiciInstrumentation(),
    ],
  }).start();
}
