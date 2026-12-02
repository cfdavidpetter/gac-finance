import type { NextRequest } from 'next/server';
import { callApiAsUser, forwardedQuery } from '@/lib/server/bff';

/** A page of the signed-in user's statement. Only the known parameters reach the API. */
export async function GET(request: NextRequest) {
  return callApiAsUser(request, `/wallet/statement${forwardedQuery(request, ['from', 'to', 'cursor'])}`);
}
