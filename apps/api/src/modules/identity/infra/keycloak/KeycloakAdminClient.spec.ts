import { beforeEach, describe, expect, it } from 'vitest';
import { HttpTransportError } from '../../../../shared/infra/http/HttpClient.js';
import { FakeHttp, TOKEN_URL, USERS_URL, adminToken, config, newUser } from '../../../../../test/fakes/keycloak.js';
import { IdentityProviderUnavailableException, PasswordRejectedException } from '../../app/exceptions/index.js';
import { EmailAlreadyRegisteredException } from '../../domain/exceptions/index.js';
import { KeycloakAdminClient } from './KeycloakAdminClient.js';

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
