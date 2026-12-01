import type { NextRequest } from 'next/server';
import { callApiAsUser } from '@/lib/server/bff';

/** The signed-in user's wallet and balance. */
export async function GET(request: NextRequest) {
  return callApiAsUser(request, '/wallet');
}
