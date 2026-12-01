import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KeycloakCleaner, keycloakUserExists, startApp, type TestApp, uniqueEmail } from './support.js';

const PASSWORD = 'Secret123';

let t: TestApp;
const keycloak = new KeycloakCleaner();

beforeAll(async () => {
  t = await startApp();
});

afterAll(async () => {
  await keycloak.cleanup();
  await t?.close();
});

async function signUp(overrides: Record<string, unknown> = {}) {
  const email = keycloak.track(uniqueEmail());
  const res = await t.request({
    method: 'POST',
    url: '/auth/signup',
    body: { email, password: PASSWORD, firstName: 'Ana', lastName: 'Souza', ...overrides },
  });
  return { email, res };
}

async function signIn(email: string, password = PASSWORD) {
  return t.request({ method: 'POST', url: '/auth/signin', body: { email, password } });
}

function expectError(res: { status: number; body: any; headers: Record<string, unknown> }, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({ statusCode: status, errors: expect.arrayContaining([expect.objectContaining({ code })]) });
  expect(res.body.traceId).toBe(res.headers['x-trace-id']);
}

describe('POST /auth/signup', () => {
  it('creates the user in Keycloak and locally, with identity.user_registered in the outbox', async () => {
    const created = await signUp();
    expect(created.res.status).toBe(201);
    expect(created.res.body).toEqual({
      id: expect.any(String),
      email: created.email,
      firstName: 'Ana',
      lastName: 'Souza',
      createdAt: expect.any(String),
    });

    const row = await t.db.selectFrom('users').selectAll().where('id', '=', created.res.body.id).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ email: created.email, first_name: 'Ana', last_name: 'Souza', version: 0 });
    expect(row.subject).toMatch(/^[0-9a-f-]{36}$/);

    const events = await t.db.selectFrom('outbox_events').selectAll().where('type', '=', 'identity.user_registered').execute();
    const event = events.find((e) => (e.payload as { userId: string }).userId === row.id);
    expect(event).toBeDefined();
    expect(event!.payload).toEqual({ userId: row.id, email: created.email, firstName: 'Ana', lastName: 'Souza' });
    expect(event!.published_at).toBeNull();

    expect(await keycloakUserExists(created.email)).toBe(true);
  });

  it('normalizes the email (trim + lower case)', async () => {
    const email = keycloak.track(uniqueEmail());
    const res = await t.request({
      method: 'POST',
      url: '/auth/signup',
      body: { email: `  ${email.toUpperCase()} `, password: PASSWORD, firstName: 'Ana', lastName: 'Souza' },
    });
    expect(res.status).toBe(201);
    expect(res.body.email).toBe(email);
  });

  it('rejects an email already registered with 409 EMAIL_ALREADY_REGISTERED', async () => {
    const { email } = await signUp();
    const res = await t.request({
      method: 'POST',
      url: '/auth/signup',
      body: { email, password: PASSWORD, firstName: 'Other', lastName: 'Person' },
    });
    expectError(res, 409, 'EMAIL_ALREADY_REGISTERED');
  });

  describe('when the email exists only in Keycloak (registration left halfway)', () => {
    async function identityWithoutLocalUser() {
      const { email, res } = await signUp();
      const { subject } = await t.db.selectFrom('users').select('subject').where('id', '=', res.body.id).executeTakeFirstOrThrow();
      await t.db.deleteFrom('users').where('id', '=', res.body.id).execute();
      return { email, subject };
    }

    it('signing up again with the same password completes the registration with the same identity', async () => {
      const { email, subject } = await identityWithoutLocalUser();

      const res = await t.request({ method: 'POST', url: '/auth/signup', body: { email, password: PASSWORD, firstName: 'Ana', lastName: 'Souza' } });

      expect(res.status).toBe(201);
      const row = await t.db.selectFrom('users').selectAll().where('email', '=', email).executeTakeFirstOrThrow();
      expect(row.subject).toBe(subject);
      const events = await t.db.selectFrom('outbox_events').selectAll().where('type', '=', 'identity.user_registered').execute();
      expect(events.filter((e) => (e.payload as { userId: string }).userId === row.id)).toHaveLength(1);

      const signIn = await t.request({ method: 'POST', url: '/auth/signin', body: { email, password: PASSWORD } });
      const me = await t.request({ method: 'GET', url: '/me', token: signIn.body.accessToken });
      expect(me.body.id).toBe(row.id);
    });

    it('with a different password answers 409 and keeps the Keycloak user', async () => {
      const { email } = await identityWithoutLocalUser();

      const res = await t.request({ method: 'POST', url: '/auth/signup', body: { email, password: 'Other12345', firstName: 'Eve', lastName: 'Mallory' } });

      expectError(res, 409, 'EMAIL_ALREADY_REGISTERED');
      expect(await t.db.selectFrom('users').select('id').where('email', '=', email).executeTakeFirst()).toBeUndefined();
      expect(await keycloakUserExists(email)).toBe(true);
    });
  });

  it('returns 400 PASSWORD_REJECTED when the Keycloak password policy refuses the password', async () => {
    const email = keycloak.track(uniqueEmail());
    // Passes our validation (8+ chars with a digit) but breaks the realm's notEmail policy.
    const res = await t.request({ method: 'POST', url: '/auth/signup', body: { email, password: email, firstName: 'Ana', lastName: 'Souza' } });
    expectError(res, 400, 'PASSWORD_REJECTED');
    expect(await keycloakUserExists(email)).toBe(false);
    expect(await t.db.selectFrom('users').select('id').where('email', '=', email).executeTakeFirst()).toBeUndefined();
  });

  it.each([
    ['missing fields', {}],
    ['invalid email', { email: 'not-an-email', password: PASSWORD, firstName: 'Ana', lastName: 'Souza' }],
    ['short password', { email: 'x@gac.dev', password: 'Ab1', firstName: 'Ana', lastName: 'Souza' }],
    ['password without digit', { email: 'x@gac.dev', password: 'abcdefghij', firstName: 'Ana', lastName: 'Souza' }],
  ])('returns 400 VALIDATION_ERROR for %s', async (_, body) => {
    const res = await t.request({ method: 'POST', url: '/auth/signup', body });
    expectError(res, 400, 'VALIDATION_ERROR');
  });

  it('returns 400 for a malformed JSON body', async () => {
    const res = await t.request({
      method: 'POST',
      url: '/auth/signup',
      body: '{"email":',
      headers: { 'content-type': 'application/json' },
    });
    expectError(res, 400, 'VALIDATION_ERROR');
  });
});

describe('POST /auth/signin', () => {
  it('returns a token set for valid credentials', async () => {
    const { email } = await signUp();
    const res = await signIn(email.toUpperCase());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      tokenType: 'Bearer',
      expiresIn: 300,
      refreshExpiresIn: expect.any(Number),
    });
  });

  it('returns 401 INVALID_CREDENTIALS for a wrong password', async () => {
    const { email } = await signUp();
    expectError(await signIn(email, 'Wrong12345'), 401, 'INVALID_CREDENTIALS');
  });

  it('returns 401 INVALID_CREDENTIALS for an unknown email', async () => {
    expectError(await signIn(uniqueEmail()), 401, 'INVALID_CREDENTIALS');
  });
});

describe('GET /me', () => {
  it('returns the profile of the token owner', async () => {
    const { email, res: created } = await signUp();
    const { body: tokens } = await signIn(email);

    const res = await t.request({ method: 'GET', url: '/me', token: tokens.accessToken });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(created.body);
  });

  it('returns 401 MISSING_TOKEN without a token', async () => {
    expectError(await t.request({ method: 'GET', url: '/me' }), 401, 'MISSING_TOKEN');
  });

  it('returns 401 INVALID_TOKEN for a tampered token', async () => {
    const { email } = await signUp();
    const { body: tokens } = await signIn(email);
    const [header, payload, signature] = tokens.accessToken.split('.');
    const tampered = `${header}.${payload}.${signature.slice(0, -4)}AAAA`;
    expectError(await t.request({ method: 'GET', url: '/me', token: tampered }), 401, 'INVALID_TOKEN');
  });

  it('returns 401 USER_NOT_PROVISIONED when the Keycloak user has no local user', async () => {
    const { email, res: created } = await signUp();
    const { body: tokens } = await signIn(email);
    await t.db.deleteFrom('users').where('id', '=', created.body.id).execute();
    expectError(await t.request({ method: 'GET', url: '/me', token: tokens.accessToken }), 401, 'USER_NOT_PROVISIONED');
  });
});

describe('session lifecycle: refresh and sign out', () => {
  it('refreshes the session, signs out, and then the refresh token no longer works', async () => {
    const { email } = await signUp();
    const { body: first } = await signIn(email);

    const refreshed = await t.request({ method: 'POST', url: '/auth/refresh', body: { refreshToken: first.refreshToken } });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).not.toBe(first.accessToken);

    // The realm revokes refresh tokens on use (revokeRefreshToken: true): the old one is dead.
    expectError(await t.request({ method: 'POST', url: '/auth/refresh', body: { refreshToken: first.refreshToken } }), 401, 'INVALID_REFRESH_TOKEN');

    const signOut = await t.request({
      method: 'POST',
      url: '/auth/signout',
      token: refreshed.body.accessToken,
      body: { refreshToken: refreshed.body.refreshToken },
    });
    expect(signOut.status).toBe(204);

    expectError(
      await t.request({ method: 'POST', url: '/auth/refresh', body: { refreshToken: refreshed.body.refreshToken } }),
      401,
      'INVALID_REFRESH_TOKEN',
    );
  });

  it('sign out requires authentication', async () => {
    expectError(await t.request({ method: 'POST', url: '/auth/signout', body: { refreshToken: 'x' } }), 401, 'MISSING_TOKEN');
  });

  it('refresh with garbage returns 401 INVALID_REFRESH_TOKEN', async () => {
    expectError(await t.request({ method: 'POST', url: '/auth/refresh', body: { refreshToken: 'garbage' } }), 401, 'INVALID_REFRESH_TOKEN');
  });
});
