import type { NextRequest } from 'next/server';
import { callApiAsUser, forwardedQuery } from '@/lib/server/bff';

/** Who to send money to. Only the query text goes through; the API validates it. */
export async function GET(request: NextRequest) {
  return callApiAsUser(request, `/users/search${forwardedQuery(request, ['q'])}`);
}
