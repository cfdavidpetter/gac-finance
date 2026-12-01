import { Controller, Get, HttpCode, Inject } from '@nestjs/common';
import { ServiceUnavailableException } from '@gac/core';
import { type Kysely, sql } from 'kysely';
import { Public } from '../auth/decorators.js';
import { KYSELY } from '../database/tokens.js';
import type { DB } from '../database/types.js';

@Public()
@Controller('health')
export class HealthController {
  constructor(@Inject(KYSELY) private readonly db: Kysely<DB>) {}

  /** The process is up. */
  @Get('live')
  @HttpCode(200)
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** The process can serve traffic: database reachable. */
  @Get('ready')
  @HttpCode(200)
  async ready(): Promise<{ status: 'ok'; checks: { database: 'up' } }> {
    try {
      await sql`select 1`.execute(this.db);
    } catch {
      throw new ServiceUnavailableException([{ code: 'NOT_READY', message: 'database is unreachable' }]);
    }
    return { status: 'ok', checks: { database: 'up' } };
  }
}
