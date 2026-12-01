import type { TokenSetResponse } from '@gac/contracts';
import { callApi, isError } from '@/lib/server/api-client';
import { clientIpOf, establishSession, invalidJson, json, readJson, traceIdOf } from '@/lib/server/bff';

/** Signs in and opens the browser session. Responds with the user profile. */
export async function POST(request: Request) {
  const traceId = traceIdOf(request);
  const body = await readJson(request);
  if (body === null) return invalidJson(traceId);

  const signIn = await callApi<TokenSetResponse>('/auth/signin', { method: 'POST', body, traceId, clientIp: clientIpOf(request) });
  if (isError(signIn)) return json(signIn.body, signIn.status);

  return establishSession(signIn.body as TokenSetResponse, traceId, 200);
}
