import type { KeycloakConfig } from '../../../../shared/infra/config/AppConfig.js';
import { type HttpClient, type HttpResponse, HttpTransportError } from '../../../../shared/infra/http/HttpClient.js';
import {
  IdentityProviderUnavailableException,
  InvalidCredentialsException,
  InvalidRefreshTokenException,
} from '../../app/exceptions/index.js';
import type { CreateIdentityInput, IdentityProvider, TokenSet } from '../../app/ports/IdentityProvider.js';
import { type KeycloakAdminClient, unexpected } from './KeycloakAdminClient.js';

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in: number;
};

type OAuthError = { error?: string; error_description?: string };

/**
 * Login with our own screens: password grant on the confidential `gac-finance-api` client.
 * User creation and deletion go through the Admin API (KeycloakAdminClient).
 */
export class KeycloakIdentityProvider implements IdentityProvider {
  constructor(
    private readonly http: HttpClient,
    private readonly admin: KeycloakAdminClient,
    private readonly config: KeycloakConfig,
  ) {}

  createUser(input: CreateIdentityInput): Promise<{ subject: string }> {
    return this.admin.createUser(input);
  }

  deleteUser(subject: string): Promise<void> {
    return this.admin.deleteUser(subject);
  }

  async signIn(input: { email: string; password: string }): Promise<TokenSet> {
    const res = await this.post<TokenResponse & OAuthError>('token', {
      grant_type: 'password',
      username: input.email,
      password: input.password,
    });
    if (res.status === 200) return toTokenSet(res.body);
    // Wrong password, unknown user, disabled or temporarily locked account all come as invalid_grant.
    if (res.body?.error === 'invalid_grant') throw new InvalidCredentialsException();
    throw unexpected('sign in', res);
  }

  async verifyCredentials(input: { email: string; password: string }): Promise<{ subject: string } | null> {
    let tokens: TokenSet;
    try {
      tokens = await this.signIn(input);
    } catch (error) {
      if (error instanceof InvalidCredentialsException) return null;
      throw error;
    }
    // The session was opened only to check the password: end it right away.
    await this.signOut(tokens.refreshToken).catch(() => undefined);
    // Token received directly from Keycloak over the back channel, so its payload can be read without re-verifying.
    return { subject: subjectOf(tokens.accessToken) };
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    const res = await this.post<TokenResponse & OAuthError>('token', { grant_type: 'refresh_token', refresh_token: refreshToken });
    if (res.status === 200) return toTokenSet(res.body);
    if (res.body?.error === 'invalid_grant') throw new InvalidRefreshTokenException();
    throw unexpected('refresh', res);
  }

  async signOut(refreshToken: string): Promise<void> {
    const res = await this.post<OAuthError>('logout', { refresh_token: refreshToken });
    // invalid_grant: session already ended or token expired. The goal (no active session) is met.
    if (res.status === 204 || res.status === 200 || res.body?.error === 'invalid_grant') return;
    throw unexpected('sign out', res);
  }

  private async post<T>(endpoint: 'token' | 'logout', form: Record<string, string>): Promise<HttpResponse<T>> {
    let res: HttpResponse<T>;
    try {
      res = await this.http.send<T>({
        method: 'POST',
        url: `${this.config.url}/realms/${this.config.realm}/protocol/openid-connect/${endpoint}`,
        form: { client_id: this.config.clientId, client_secret: this.config.clientSecret, ...form },
      });
    } catch (error) {
      if (error instanceof HttpTransportError) throw new IdentityProviderUnavailableException();
      throw error;
    }
    if (res.status >= 500) throw new IdentityProviderUnavailableException();
    return res;
  }
}

function subjectOf(accessToken: string): string {
  const payload = accessToken.split('.')[1];
  const sub = payload ? (JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: unknown }).sub : undefined;
  if (typeof sub !== 'string' || !sub) throw new Error('keycloak access token without sub');
  return sub;
}

function toTokenSet(body: TokenResponse): TokenSet {
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresIn: body.expires_in,
    refreshExpiresIn: body.refresh_expires_in,
  };
}
