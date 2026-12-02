import type { NextRequest } from 'next/server';
import { callApiAsUser } from '@/lib/server/bff';

/** Gives back a deposit or transfer of the signed-in user. The browser's Idempotency-Key goes through unchanged. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const idempotencyKey = request.headers.get('idempotency-key');
  return callApiAsUser(request, `/wallet/operations/${encodeURIComponent(id)}/reversal`, {
    method: 'POST',
    body: {},
    headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {},
  });
}
