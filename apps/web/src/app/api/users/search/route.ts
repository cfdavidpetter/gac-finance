import type { NextRequest } from 'next/server';
import { callApiAsUser } from '@/lib/server/bff';

/** Who to send money to. Only the query text goes through; the API validates it. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get('q') ?? '';
  return callApiAsUser(request, `/users/search?q=${encodeURIComponent(query)}`);
}
