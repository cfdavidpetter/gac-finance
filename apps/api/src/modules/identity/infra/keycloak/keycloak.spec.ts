import { beforeEach, describe, expect, it } from 'vitest';
import type { KeycloakConfig } from '../../../../shared/infra/config/AppConfig.js';
import { HttpClient, type HttpRequest, type HttpResponse, HttpTransportError } from '../../../../shared/infra/http/HttpClient.js';
import {
  IdentityProviderUnavailableException,
  InvalidCredentialsException,
  InvalidRefreshTokenException,
  PasswordRejectedException,
} from '../../app/exceptions/index.js';
import { EmailAlreadyRegisteredException } from '../../domain/exceptions/EmailAlreadyRegisteredException.js';
import { KeycloakAdminClient } from './KeycloakAdminClient.js';
import { KeycloakIdentityProvider } from './KeycloakIdentityProvider.js';

const config: KeycloakConfig = {
  url: 'http://kc',
  issuer: 'http://localhost:8080/realms/r',
  realm: 'r',
  audience: 'api',
  clientId: 'api',
  clientSecret: 'api-secret',
  adminClientId: 'admin',
  adminClientSecret: 'admin-secret',
};

const TOKEN_URL = 'http://kc/realms/r/protocol/openid-connect/token';
const LOGOUT_URL = 'http://kc/realms/r/protocol/openid-connect/logout';
const USERS_URL = 'http://kc/admin/realms/r/users';

type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | Error;

/** Answers requests from a queue and records them. */
class FakeHttp extends HttpClient {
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

const adminToken = (token = 'admin-at', expiresIn = 300): Reply => ({ status: 200, body: { access_token: token, expires_in: expiresIn } });
const tokenBody = { access_token: 'at', refresh_token: 'rt', expires_in: 300, refresh_expires_in: 1800 };
const tokenSet = { accessToken: 'at', refreshToken: 'rt', expiresIn: 300, refreshExpiresIn: 1800 };
const newUser = { email: 'ana@gac.dev', password: 'Secret123', firstName: 'Ana', lastName: 'Souza' };

describe('KeycloakAdminClient', () => {
  let http: FakeHttp;
  let clock: number;
  let admin: KeycloakAdminClient;

  beforeEach(() => {
    http = new FakeHttp();
    clock = 1_000_000;
    admin = new KeycloakAdminClient(http, config, () => clock);
  });

  it('creates the user with a service account token and returns the id from Location', async () => {
    http.reply(adminToken(), { status: 201, headers: { location: `${USERS_URL}/kc-sub-1` } });

    await expect(admin.createUser(newUser)).resolves.toEqual({ subject: 'kc-sub-1' });

    expect(http.requests[0]).toMatchObject({
      method: 'POST',
      url: TOKEN_URL,
      form: { grant_type: 'client_credentials', client_id: 'admin', client_secret: 'admin-secret' },
    });
    expect(http.requests[1]).toMatchObject({
      method: 'POST',
      url: USERS_URL,
      headers: { authorization: 'Bearer admin-at' },
      json: {
        username: 'ana@gac.dev',
        email: 'ana@gac.dev',
        enabled: true,
        firstName: 'Ana',
        lastName: 'Souza',
        credentials: [{ type: 'password', value: 'Secret123', temporary: false }],
      },
    });
  });

  it('reuses the token until 30s before it expires', async () => {
    http.reply(adminToken('t1', 60), { status: 204 }, { status: 204 }, adminToken('t2', 60), { status: 204 });

    await admin.deleteUser('a');
    clock += 29_000; // 31s left: still valid
    await admin.deleteUser('b');
    clock += 2_000; // 29s left: renew
    await admin.deleteUser('c');

    const auths = http.requests.filter((r) => r.method === 'DELETE').map((r) => r.headers?.authorization);
    expect(auths).toEqual(['Bearer t1', 'Bearer t1', 'Bearer t2']);
  });

  it('renews the token and retries once when the Admin API answers 401', async () => {
    http.reply(adminToken('revoked'), { status: 401 }, adminToken('fresh'), { status: 204 });
    await admin.deleteUser('kc-sub-1');
    expect(http.requests.at(-1)?.headers?.authorization).toBe('Bearer fresh');
  });

  it('maps 409 to EmailAlreadyRegisteredException', async () => {
    http.reply(adminToken(), { status: 409, body: { errorMessage: 'User exists with same email' } });
    await expect(admin.createUser(newUser)).rejects.toBeInstanceOf(EmailAlreadyRegisteredException);
  });

  it('maps a password policy 400 to PasswordRejectedException with the Keycloak description', async () => {
    // Real Keycloak 26.8 response, captured by the e2e suite.
    http.reply(adminToken(), {
      status: 400,
      body: { error: 'invalidPasswordNotEmailMessage', error_description: 'Invalid password: must not be equal to the email.' },
    });
    const error = await admin.createUser(newUser).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PasswordRejectedException);
    expect((error as PasswordRejectedException).errors[0]?.message).toBe('Invalid password: must not be equal to the email.');
  });

  it('does not treat other 400s as password errors', async () => {
    http.reply(adminToken(), { status: 400, body: { error: 'invalid_input', error_description: 'bad attribute' } });
    await expect(admin.createUser(newUser)).rejects.toThrow(/create user failed with HTTP 400/);
  });

  it('treats any other 4xx as an unexpected error (misconfiguration)', async () => {
    http.reply(adminToken(), { status: 403, body: { error: 'forbidden' } });
    await expect(admin.createUser(newUser)).rejects.toThrow(/create user failed with HTTP 403/);
  });

  it('deleteUser accepts 404 (already gone)', async () => {
    http.reply(adminToken(), { status: 404 });
    await expect(admin.deleteUser('missing')).resolves.toBeUndefined();
    expect(http.requests[1]).toMatchObject({ method: 'DELETE', url: `${USERS_URL}/missing` });
  });

  it('maps network errors and 5xx to IdentityProviderUnavailableException', async () => {
    http.reply(new HttpTransportError(TOKEN_URL, new Error('ECONNREFUSED')));
    await expect(admin.deleteUser('x')).rejects.toBeInstanceOf(IdentityProviderUnavailableException);
    http.reply(adminToken(), { status: 503 });
    await expect(admin.deleteUser('x')).rejects.toBeInstanceOf(IdentityProviderUnavailableException);
  });
});

describe('KeycloakIdentityProvider', () => {
  let http: FakeHttp;
  let provider: KeycloakIdentityProvider;

  beforeEach(() => {
    http = new FakeHttp();
    provider = new KeycloakIdentityProvider(http, new KeycloakAdminClient(http, config), config);
  });

  it('signIn uses the password grant on the API client', async () => {
    http.reply({ status: 200, body: tokenBody });
    await expect(provider.signIn({ email: 'ana@gac.dev', password: 'Secret123' })).resolves.toEqual(tokenSet);
    expect(http.requests[0]).toMatchObject({
      method: 'POST',
      url: TOKEN_URL,
      form: { grant_type: 'password', client_id: 'api', client_secret: 'api-secret', username: 'ana@gac.dev', password: 'Secret123' },
    });
  });

  it.each([401, 400])('signIn maps invalid_grant (HTTP %i) to InvalidCredentialsException', async (status) => {
    http.reply({ status, body: { error: 'invalid_grant', error_description: 'Invalid user credentials' } });
    await expect(provider.signIn({ email: 'ana@gac.dev', password: 'x' })).rejects.toBeInstanceOf(InvalidCredentialsException);
  });

  it('signIn treats a wrong client secret as an unexpected error, not as bad credentials', async () => {
    http.reply({ status: 401, body: { error: 'unauthorized_client' } });
    await expect(provider.signIn({ email: 'ana@gac.dev', password: 'x' })).rejects.toThrow(/sign in failed with HTTP 401/);
  });

  describe('verifyCredentials', () => {
    const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

    it('returns the subject and ends the session it had to open', async () => {
      http.reply({ status: 200, body: { ...tokenBody, access_token: jwt({ sub: 'kc-sub-9' }) } }, { status: 204 });

      await expect(provider.verifyCredentials({ email: 'ana@gac.dev', password: 'Secret123' })).resolves.toEqual({ subject: 'kc-sub-9' });
      expect(http.requests[0]?.form).toMatchObject({ grant_type: 'password', username: 'ana@gac.dev' });
      expect(http.requests[1]).toMatchObject({ url: LOGOUT_URL, form: { refresh_token: 'rt' } });
    });

    it('returns null for wrong credentials', async () => {
      http.reply({ status: 401, body: { error: 'invalid_grant' } });
      await expect(provider.verifyCredentials({ email: 'ana@gac.dev', password: 'x' })).resolves.toBeNull();
    });

    it('still returns the subject if ending the session fails', async () => {
      http.reply({ status: 200, body: { ...tokenBody, access_token: jwt({ sub: 'kc-sub-9' }) } }, new HttpTransportError(LOGOUT_URL, new Error('timeout')));
      await expect(provider.verifyCredentials({ email: 'ana@gac.dev', password: 'Secret123' })).resolves.toEqual({ subject: 'kc-sub-9' });
    });

    it('propagates an unavailable Keycloak', async () => {
      http.reply(new HttpTransportError(TOKEN_URL, new Error('ECONNREFUSED')));
      await expect(provider.verifyCredentials({ email: 'ana@gac.dev', password: 'x' })).rejects.toBeInstanceOf(IdentityProviderUnavailableException);
    });
  });

  it('refresh uses the refresh_token grant', async () => {
    http.reply({ status: 200, body: tokenBody });
    await expect(provider.refresh('rt-old')).resolves.toEqual(tokenSet);
    expect(http.requests[0]?.form).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'rt-old', client_id: 'api' });
  });

  it('refresh maps invalid_grant to InvalidRefreshTokenException', async () => {
    http.reply({ status: 400, body: { error: 'invalid_grant', error_description: 'Token is not active' } });
    await expect(provider.refresh('rt')).rejects.toBeInstanceOf(InvalidRefreshTokenException);
  });

  it('signOut calls the logout endpoint and is idempotent', async () => {
    http.reply({ status: 204 }, { status: 400, body: { error: 'invalid_grant' } });
    await provider.signOut('rt');
    await provider.signOut('rt');
    expect(http.requests[0]).toMatchObject({ url: LOGOUT_URL, form: { refresh_token: 'rt', client_id: 'api', client_secret: 'api-secret' } });
  });

  it('maps an unreachable Keycloak to IdentityProviderUnavailableException', async () => {
    http.reply(new HttpTransportError(TOKEN_URL, new Error('timeout')));
    await expect(provider.signIn({ email: 'ana@gac.dev', password: 'x' })).rejects.toBeInstanceOf(IdentityProviderUnavailableException);
  });
});
