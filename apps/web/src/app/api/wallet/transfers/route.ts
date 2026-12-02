import type { NextRequest } from 'next/server';
import { callApiAsUser, invalidJson, readJson, traceIdOf } from '@/lib/server/bff';

/** Transfer from the signed-in user's wallet. The browser's Idempotency-Key goes through unchanged. */
export async function POST(request: NextRequest) {
  const body = await readJson(request);
  if (body === null || typeof body !== 'object') return invalidJson(traceIdOf(request));

  const idempotencyKey = request.headers.get('idempotency-key');
  return callApiAsUser(request, '/wallet/transfers', {
    method: 'POST',
    body,
    headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {},
  });
}
