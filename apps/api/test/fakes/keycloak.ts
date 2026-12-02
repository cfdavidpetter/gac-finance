import type { KeycloakConfig } from '../../src/shared/infra/config/AppConfig.js';
import { HttpClient, type HttpRequest, type HttpResponse } from '../../src/shared/infra/http/HttpClient.js';

/** Keycloak as the adapters see it over HTTP: a fixed config and answers queued by the test. */
export const config: KeycloakConfig = {
  url: 'http://kc',
  issuer: 'http://localhost:8080/realms/r',
  realm: 'r',
  audience: 'api',
  clientId: 'api',
  clientSecret: 'api-secret',
  adminClientId: 'admin',
  adminClientSecret: 'admin-secret',
};

export const TOKEN_URL = 'http://kc/realms/r/protocol/openid-connect/token';
export const LOGOUT_URL = 'http://kc/realms/r/protocol/openid-connect/logout';
export const USERS_URL = 'http://kc/admin/realms/r/users';

export type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | Error;

/** Answers requests from a queue and records them. */
export class FakeHttp extends HttpClient {
  readonly requests: HttpRequest[] = [];
  private readonly replies: Reply[] = [];

  reply(...replies: Reply[]): this {
    this.replies.push(...replies);
    return this;
  }

  async send<T>(request: HttpRequest): Promise<HttpResponse<T>> {
    this.requests.push(request);
    const next = this.replies.shift();
    if (!next) throw new Error(`unexpected request ${request.method} ${request.url}`);
    if (next instanceof Error) throw next;
    return { status: next.status, body: next.body as T, headers: new Headers(next.headers) };
  }
}

export const adminToken = (token = 'admin-at', expiresIn = 300): Reply => ({ status: 200, body: { access_token: token, expires_in: expiresIn } });
export const tokenBody = { access_token: 'at', refresh_token: 'rt', expires_in: 300, refresh_expires_in: 1800 };
export const tokenSet = { accessToken: 'at', refreshToken: 'rt', expiresIn: 300, refreshExpiresIn: 1800 };
export const newUser = { email: 'ana@gac.dev', password: 'Secret123', firstName: 'Ana', lastName: 'Souza' };
