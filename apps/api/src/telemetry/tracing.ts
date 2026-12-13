import { SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { Langfuse } from 'langfuse';
import { env } from '../config/env.js';

const provider = new NodeTracerProvider();
provider.register();

const tracer = trace.getTracer('nodus-api', '0.1.0');
let langfuseClient: Langfuse | null = null;

function getLangfuse(): Langfuse | null {
  if (!env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) return null;
  if (!langfuseClient) {
    langfuseClient = new Langfuse({
      publicKey: env.LANGFUSE_PUBLIC_KEY,
      secretKey: env.LANGFUSE_SECRET_KEY,
      baseUrl: env.LANGFUSE_BASE_URL,
    });
  }
  return langfuseClient;
}

export interface TraceHandle {
  traceId: string;
  endRun: (status: string, metadata?: Record<string, unknown>) => Promise<void>;
  recordNode: (nodeId: string, nodeType: string, durationMs: number, status: string, output?: unknown) => void;
  recordScore: (name: string, value: number, comment?: string) => void;
}

/**
 * Start an OpenTelemetry root span for a workflow run and mirror to Langfuse if configured.
 */
export function startWorkflowTrace(workflowId: string, runId: string, input: unknown): TraceHandle {
  const rootSpan: Span = tracer.startSpan('workflow.run', {
    attributes: {
      'flowpilot.workflow_id': workflowId,
      'flowpilot.run_id': runId,
    },
  });

  const otelTraceId = rootSpan.spanContext().traceId;
  const lf = getLangfuse();
  const lfTrace = lf?.trace({
    id: runId,
    name: `workflow:${workflowId}`,
    input,
    metadata: { otelTraceId, workflowId },
  });

  return {
    traceId: otelTraceId,
    recordNode(nodeId, nodeType, durationMs, status, output) {
      const child = tracer.startSpan(`node.${nodeType}`, {
        attributes: {
          'flowpilot.node_id': nodeId,
          'flowpilot.node_type': nodeType,
          'flowpilot.status': status,
          'flowpilot.duration_ms': durationMs,
        },
      });
      if (status === 'failed') {
        child.setStatus({ code: SpanStatusCode.ERROR });
      }
      child.end();

      lfTrace?.span({
        name: `${nodeId} (${nodeType})`,
        output,
        metadata: { status, durationMs },
      });
    },
    recordScore(name, value, comment) {
      lf?.score({
        traceId: runId,
        name,
        value,
        comment,
      });
    },
    async endRun(status, metadata) {
      rootSpan.setAttribute('flowpilot.status', status);
      if (status === 'failed') {
        rootSpan.setStatus({ code: SpanStatusCode.ERROR });
      }
      rootSpan.end();

      lfTrace?.update({ output: metadata });
      if (lf) {
        await lf.flushAsync().catch(() => undefined);
      }
    },
  };
}
