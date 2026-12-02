import { beforeEach, describe, expect, it } from 'vitest';
import { HttpTransportError } from '../../../../shared/infra/http/HttpClient.js';
import { FakeHttp, LOGOUT_URL, TOKEN_URL, config, tokenBody, tokenSet } from '../../../../../test/fakes/keycloak.js';
import { IdentityProviderUnavailableException, InvalidCredentialsException, InvalidRefreshTokenException } from '../../app/exceptions/index.js';
import { KeycloakAdminClient } from './KeycloakAdminClient.js';
import { KeycloakIdentityProvider } from './KeycloakIdentityProvider.js';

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
