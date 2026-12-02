import type { NextRequest } from 'next/server';
import { callApiAsUser } from '@/lib/server/bff';
import { forwardedQuery } from '../query';

/** The statement of a period as a CSV download, relayed with the API's file name. */
export async function GET(request: NextRequest) {
  return callApiAsUser(request, `/wallet/statement/export${forwardedQuery(request, ['from', 'to'])}`);
}
