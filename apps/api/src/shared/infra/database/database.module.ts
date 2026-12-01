import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { UNIT_OF_WORK } from '@gac/core';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { AppConfig } from '../config/AppConfig.js';
import { KyselyUnitOfWork } from './KyselyUnitOfWork.js';
import { OutboxRepository } from './OutboxRepository.js';
import { TransactionContext } from './TransactionContext.js';
import { UnitOfWorkRegistry } from './UnitOfWorkRegistry.js';
import { KYSELY, PG_POOL } from './tokens.js';
import type { DB } from './types.js';

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: (config: AppConfig) => new pg.Pool({ connectionString: config.databaseUrl, max: 10 }),
      inject: [AppConfig],
    },
    {
      provide: KYSELY,
      useFactory: (pool: pg.Pool) => new Kysely<DB>({ dialect: new PostgresDialect({ pool }) }),
      inject: [PG_POOL],
    },
    TransactionContext,
    UnitOfWorkRegistry,
    OutboxRepository,
    { provide: UNIT_OF_WORK, useClass: KyselyUnitOfWork },
  ],
  exports: [KYSELY, TransactionContext, UnitOfWorkRegistry, UNIT_OF_WORK, OutboxRepository],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(KYSELY) private readonly db: Kysely<DB>) {}

  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy(); // also ends the pg pool
  }
}
