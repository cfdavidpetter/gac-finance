import { Injectable } from '@nestjs/common';
import { AppConfig } from '../config/AppConfig.js';
import { Metrics } from '../observability/Metrics.js';

export type HttpRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  /** Sent as JSON. */
  json?: unknown;
  /** Sent as application/x-www-form-urlencoded. */
  form?: Record<string, string>;
};

export type HttpResponse<T = unknown> = {
  status: number;
  headers: Headers;
  /** Parsed JSON, or the raw text when the body is not JSON. `undefined` when empty. */
  body: T;
};

/** Thrown only when there is no HTTP response at all (network error, timeout). */
export class HttpTransportError extends Error {
  constructor(
    readonly url: string,
    cause: unknown,
  ) {
    super(`request to ${url} failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'HttpTransportError';
  }
}

/**
 * Single outbound HTTP port. Never throws on HTTP status: the caller decides what each status means.
 * No automatic retries: retrying a POST is a use case decision.
 */
export abstract class HttpClient {
  abstract send<T = unknown>(request: HttpRequest): Promise<HttpResponse<T>>;
}

@Injectable()
export class FetchHttpClient extends HttpClient {
  constructor(
    private readonly config: AppConfig,
    private readonly metrics: Metrics,
  ) {
    super();
  }

  async send<T = unknown>(request: HttpRequest): Promise<HttpResponse<T>> {
    const headers: Record<string, string> = { accept: 'application/json', ...request.headers };
    let body: string | undefined;
    if (request.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(request.json);
    } else if (request.form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(request.form).toString();
    }

    const peer = new URL(request.url).host;
    const stop = this.metrics.httpClientDuration.startTimer({ peer, method: request.method });
    let response: Response;
    let text: string;
    try {
      response = await fetch(request.url, {
        method: request.method,
        headers,
        body,
        signal: AbortSignal.timeout(this.config.httpTimeoutMs),
      });
      text = await response.text();
    } catch (error) {
      stop({ status_code: 'error' });
      throw new HttpTransportError(request.url, error);
    }
    stop({ status_code: String(response.status) });

    return { status: response.status, headers: response.headers, body: parseBody(text) as T };
  }
}

function parseBody(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
