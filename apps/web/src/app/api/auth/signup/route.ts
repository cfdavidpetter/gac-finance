import type { TokenSetResponse, UserResponse } from '@gac/contracts';
import { callApi, isError } from '@/lib/server/api-client';
import { clientIpOf, establishSession, invalidJson, json, readJson, traceIdOf } from '@/lib/server/bff';

/** Creates the account and signs the user in right away. Responds 201 with the user profile. */
export async function POST(request: Request) {
  const traceId = traceIdOf(request);
  const body = await readJson(request);
  if (body === null || typeof body !== 'object') return invalidJson(traceId);

  const clientIp = clientIpOf(request);
  const signUp = await callApi<UserResponse>('/auth/signup', { method: 'POST', body, traceId, clientIp });
  if (isError(signUp)) return json(signUp.body, signUp.status);

  const { email, password } = body as { email: string; password: string };
  const signIn = await callApi<TokenSetResponse>('/auth/signin', { method: 'POST', body: { email, password }, traceId, clientIp });
  // The account exists even if the automatic sign in fails: answer 201 without a session; the user signs in manually.
  if (isError(signIn)) return json(signUp.body, 201);

  return establishSession(signIn.body as TokenSetResponse, traceId, 201);
}
