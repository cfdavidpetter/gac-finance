import type { NextRequest } from 'next/server';
import { callApiAsUser } from '@/lib/server/bff';

/** The last operations of the signed-in user's wallet. */
export async function GET(request: NextRequest) {
  return callApiAsUser(request, '/wallet/activity');
}
