import type { KeycloakConfig } from '../../../../shared/infra/config/AppConfig.js';
import { type HttpClient, type HttpRequest, type HttpResponse, HttpTransportError } from '../../../../shared/infra/http/HttpClient.js';
import type { CreateIdentityInput } from '../../app/ports/IdentityProvider.js';
import { IdentityProviderUnavailableException, PasswordRejectedException } from '../../app/exceptions/index.js';
import { EmailAlreadyRegisteredException } from '../../domain/exceptions/EmailAlreadyRegisteredException.js';

type TokenResponse = { access_token: string; expires_in: number };

/** Keycloak Admin REST API through the `gac-finance-admin` service account. */
export class KeycloakAdminClient {
  /** Renew the cached token this many ms before it expires. */
  private static readonly EXPIRY_SKEW_MS = 30_000;
  private cached?: { token: string; expiresAt: number };

  constructor(
    private readonly http: HttpClient,
    private readonly config: KeycloakConfig,
    private readonly now: () => number = Date.now,
  ) {}

  async createUser(input: CreateIdentityInput): Promise<{ subject: string }> {
    const res = await this.adminRequest({
      method: 'POST',
      url: this.usersUrl(),
      json: {
        username: input.email,
        email: input.email,
        emailVerified: true,
        enabled: true,
        firstName: input.firstName,
        lastName: input.lastName,
        credentials: [{ type: 'password', value: input.password, temporary: false }],
      },
    });

    if (res.status === 201) {
      const subject = res.headers.get('location')?.split('/').pop();
      if (!subject) throw new Error('keycloak created the user but returned no Location header');
      return { subject };
    }
    if (res.status === 409) throw new EmailAlreadyRegisteredException();
    if (res.status === 400 && isPasswordError(res.body)) throw new PasswordRejectedException(passwordMessage(res.body));
    throw unexpected('create user', res);
  }

  async deleteUser(subject: string): Promise<void> {
    const res = await this.adminRequest({ method: 'DELETE', url: `${this.usersUrl()}/${encodeURIComponent(subject)}` });
    if (res.status === 204 || res.status === 404) return;
    throw unexpected('delete user', res);
  }

  /** Sends an Admin API request. A 401 means the cached token was revoked: renew it and retry once. */
  private async adminRequest(request: HttpRequest): Promise<HttpResponse> {
    let res = await this.send({ ...request, headers: { authorization: `Bearer ${await this.token()}` } });
    if (res.status === 401) {
      this.cached = undefined;
      res = await this.send({ ...request, headers: { authorization: `Bearer ${await this.token()}` } });
    }
    return res;
  }

  private async token(): Promise<string> {
    if (this.cached && this.cached.expiresAt > this.now()) return this.cached.token;

    const res = await this.send<TokenResponse>({
      method: 'POST',
      url: `${this.config.url}/realms/${this.config.realm}/protocol/openid-connect/token`,
      form: { grant_type: 'client_credentials', client_id: this.config.adminClientId, client_secret: this.config.adminClientSecret },
    });
    if (res.status !== 200) throw unexpected('admin token', res);

    this.cached = {
      token: res.body.access_token,
      expiresAt: this.now() + res.body.expires_in * 1000 - KeycloakAdminClient.EXPIRY_SKEW_MS,
    };
    return this.cached.token;
  }

  private async send<T>(request: HttpRequest): Promise<HttpResponse<T>> {
    let res: HttpResponse<T>;
    try {
      res = await this.http.send<T>(request);
    } catch (error) {
      if (error instanceof HttpTransportError) throw new IdentityProviderUnavailableException();
      throw error;
    }
    if (res.status >= 500) throw new IdentityProviderUnavailableException();
    return res;
  }

  private usersUrl(): string {
    return `${this.config.url}/admin/realms/${this.config.realm}/users`;
  }
}

/** Keycloak 26.8 answers `{ error: 'invalidPassword...Message', error_description: 'Invalid password: ...' }`. */
function isPasswordError(body: unknown): boolean {
  const error = (body as { error?: unknown } | undefined)?.error;
  return typeof error === 'string' && error.startsWith('invalidPassword');
}

function passwordMessage(body: unknown): string {
  const description = (body as { error_description?: unknown }).error_description;
  return typeof description === 'string' && description ? description : 'Password rejected by the password policy';
}

/** Statuses the adapter does not expect mean misconfiguration: surface as 500 with details in the log. */
export function unexpected(action: string, res: HttpResponse): Error {
  return new Error(`keycloak ${action} failed with HTTP ${res.status}: ${JSON.stringify(res.body)}`);
}
