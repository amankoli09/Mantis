import { Agent, request } from 'undici';
import type { LookupFunction } from 'node:net';
import type { RequestPlan, ExecutionResult, RunnerLimits, ExecutionErrorKind } from '@mantis/core';
import { createGuardedLookup, validateBaseUrl, type AddressResolver } from './safety.js';

// Dedicated undici Agent connecting directly to sockets, bypassing ambient HTTP_PROXY/HTTPS_PROXY env vars
const directAgent = new Agent({
  keepAliveTimeout: 10_000,
  keepAliveMaxTimeout: 10_000,
});

function createLocalAgent(resolver?: AddressResolver): Agent {
  const guarded = createGuardedLookup(resolver);
  const lookup = ((hostname: string, options: { all?: boolean; family?: number }, callback: (...args: unknown[]) => void) => {
    void guarded(hostname).then((records) => {
      const matching = options.family ? records.filter((record) => record.family === options.family) : records;
      if (!matching.length) throw new Error(`No validated addresses for ${hostname}`);
      if (options.all) callback(null, matching);
      else callback(null, matching[0]!.address, matching[0]!.family);
    }).catch((error: unknown) => callback(error));
  }) as unknown as LookupFunction;
  return new Agent({ connect: { lookup }, keepAliveTimeout: 10_000, keepAliveMaxTimeout: 10_000 });
}

const localAgent = createLocalAgent();

export interface ExecuteRequestOptions {
  plan: RequestPlan;
  limits: RunnerLimits;
  followRedirects?: boolean;
  allowRemote?: boolean;
  lookup?: AddressResolver;
  signal?: AbortSignal;
}

/**
 * Normalizes HTTP headers from undici response into Record<string, string>.
 */
function normalizeHeaders(headers: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    if (Array.isArray(val)) {
      result[key.toLowerCase()] = val.join(', ');
    } else if (val !== undefined && val !== null) {
      result[key.toLowerCase()] = String(val);
    }
  }
  return result;
}

/**
 * Reads a response body stream up to maxResponseBytes.
 * If exceeded, truncates and destroys the stream, marking truncated = true.
 */
async function readBodyWithCap(
  bodyStream: AsyncIterable<Uint8Array | string> & { destroy?: (err?: Error) => void },
  maxBytes: number
): Promise<{ text: string; truncated: boolean; byteLength: number }> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let truncated = false;

  try {
    for await (const chunk of bodyStream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (totalBytes + buf.length > maxBytes) {
        const remaining = maxBytes - totalBytes;
        if (remaining > 0) {
          chunks.push(buf.subarray(0, remaining));
          totalBytes += remaining;
        }
        truncated = true;
        if (typeof bodyStream.destroy === 'function') {
          bodyStream.destroy();
        }
        break;
      }
      chunks.push(buf);
      totalBytes += buf.length;
    }
  } catch (err: unknown) {
    // If we aborted the stream intentionally due to cap, don't rethrow
    if (!truncated) {
      throw err;
    }
  }

  const text = Buffer.concat(chunks).toString('utf8');
  return {
    text,
    truncated,
    byteLength: totalBytes,
  };
}

/**
 * Classifies an error into structured error kinds.
 */
function classifyError(err: Error): ExecutionErrorKind {
  const name = err.name?.toLowerCase() || '';
  const msg = err.message?.toLowerCase() || '';
  const code = ((err as { code?: string }).code || '').toUpperCase();

  if (
    code === 'ECONNREFUSED' ||
    msg.includes('econnrefused') ||
    msg.includes('connection refused')
  ) {
    return 'connection-refused';
  }
  if (
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    msg.includes('socket hang up') ||
    msg.includes('other side closed') ||
    msg.includes('econnreset')
  ) {
    return 'connection-reset';
  }
  if (
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    msg.includes('enotfound') ||
    msg.includes('getaddrinfo')
  ) {
    return 'dns';
  }
  if (
    code.startsWith('CERT_') ||
    code.startsWith('SSL_') ||
    code.includes('TLS') ||
    msg.includes('tls') ||
    msg.includes('ssl') ||
    msg.includes('certificate')
  ) {
    return 'tls';
  }
  if (
    name.includes('timeout') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    code === 'ETIMEDOUT' ||
    code.includes('TIMEOUT')
  ) {
    return 'timeout';
  }
  if (name.includes('abort') || msg.includes('abort') || code === 'ABORT_ERR') {
    return 'aborted';
  }
  return 'other';
}

/**
 * Executes a single RequestPlan safely using undici.
 * Enforces timeout, max response bytes, redirects, and network error resilience.
 * Guaranteed never to crash: network errors and timeouts are returned as recorded results.
 */
export async function executeRequest(options: ExecuteRequestOptions): Promise<ExecutionResult> {
  const { plan, limits, followRedirects = false } = options;
  const startTime = Date.now();

  if (options.signal?.aborted) {
    return { endpointId: plan.endpointId, request: plan, durationMs: 0, error: { kind: 'aborted', message: 'Request cancelled' } };
  }

  try {
    validateBaseUrl(plan.url, options.allowRemote ?? false);
  } catch (error) {
    return { endpointId: plan.endpointId, request: plan, durationMs: 0, error: { kind: 'other', message: error instanceof Error ? error.message : String(error) } };
  }

  const temporaryAgent = options.lookup && !options.allowRemote ? createLocalAgent(options.lookup) : undefined;
  const dispatcher = options.allowRemote ? directAgent : (temporaryAgent ?? localAgent);
  try {

  const initialUrlObj = new URL(plan.url);
  const initialHost = initialUrlObj.hostname.toLowerCase();

  let currentUrl = plan.url;
  let attempts = 0;
  const maxRedirectHops = 5;
  const maxAttempts = (limits.retries || 0) + 1;

  while (attempts < maxAttempts) {
    attempts++;
    let redirectCount = 0;
    currentUrl = plan.url;

    while (redirectCount <= maxRedirectHops) {
      const abortController = new AbortController();
      const onCancel = () => abortController.abort(options.signal?.reason);
      options.signal?.addEventListener('abort', onCancel, { once: true });
      if (options.signal?.aborted) onCancel();
      const timeoutId = setTimeout(() => {
        abortController.abort(new Error(`Request timed out after ${limits.timeoutMs}ms`));
      }, limits.timeoutMs);

      try {
        const response = await request(currentUrl, {
          method: plan.method,
          headers: plan.headers,
          body: plan.bodyEncoding === 'base64' && plan.body !== undefined ? Buffer.from(plan.body, 'base64') : plan.body,
          signal: abortController.signal,
          dispatcher,
        });

        const status = response.statusCode;
        const normalizedResHeaders = normalizeHeaders(response.headers as Record<string, unknown>);

        // Check redirect
        const isRedirect = status >= 300 && status < 400 && Boolean(normalizedResHeaders['location']);
        if (isRedirect) {
          if (!followRedirects) {
            // Do not follow redirects: record the redirect response as is
            const bodyResult = await readBodyWithCap(response.body, limits.maxResponseBytes);
            return {
              endpointId: plan.endpointId,
              durationMs: Date.now() - startTime,
              request: { ...plan, url: currentUrl },
              response: {
                status,
                statusText: String(status),
                headers: normalizedResHeaders,
                body: bodyResult.text,
                truncated: bodyResult.truncated,
                byteLength: bodyResult.byteLength,
              },
            };
          }

          // Follow redirect with strict same-host guard
          const targetUrlObj = new URL(normalizedResHeaders['location']!, currentUrl);
          if (targetUrlObj.hostname.toLowerCase() !== initialHost) {
            // Refuse cross-host redirect: record redirect as is and do not follow!
            const bodyResult = await readBodyWithCap(response.body, limits.maxResponseBytes);
            return {
              endpointId: plan.endpointId,
              durationMs: Date.now() - startTime,
              request: { ...plan, url: currentUrl },
              response: {
                status,
                statusText: String(status),
                headers: normalizedResHeaders,
                body: bodyResult.text,
                truncated: bodyResult.truncated,
                byteLength: bodyResult.byteLength,
              },
            };
          }

          validateBaseUrl(targetUrlObj.toString(), options.allowRemote ?? false);

          // Drain current body and follow to next URL on same host
          await readBodyWithCap(response.body, 1024);
          currentUrl = targetUrlObj.toString();
          redirectCount++;
          continue;
        }

        // Standard response
        const bodyResult = await readBodyWithCap(response.body, limits.maxResponseBytes);

        return {
          endpointId: plan.endpointId,
          durationMs: Date.now() - startTime,
          request: { ...plan, url: currentUrl },
          response: {
            status,
            statusText: String(status),
            headers: normalizedResHeaders,
            body: bodyResult.text,
            truncated: bodyResult.truncated,
            byteLength: bodyResult.byteLength,
          },
        };
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        const kind = classifyError(error);

        // If retries remain and error is network-level, continue loop
        if (
          attempts < maxAttempts &&
          (kind === 'connection-refused' || kind === 'connection-reset' || kind === 'dns')
        ) {
          break; // break inner redirect loop to retry outer loop
        }

        // Otherwise record error result
        return {
          endpointId: plan.endpointId,
          durationMs: Date.now() - startTime,
          request: { ...plan, url: currentUrl },
          error: {
            kind,
            message: error.message,
          },
        };
      } finally {
        clearTimeout(timeoutId);
        options.signal?.removeEventListener('abort', onCancel);
      }
    }
  }

  // Fallback return if loop exhausted
  return {
    endpointId: plan.endpointId,
    durationMs: Date.now() - startTime,
    request: plan,
    error: {
      kind: 'other',
      message: 'Request failed after maximum retry attempts',
    },
  };
  } finally {
    if (temporaryAgent) await temporaryAgent.close();
  }
}
