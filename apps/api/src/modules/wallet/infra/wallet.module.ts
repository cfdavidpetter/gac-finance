import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock, LOGGER, type Logger, UNIT_OF_WORK, type UnitOfWork } from '@gac/core';
import { AppConfig } from '../../../shared/infra/config/AppConfig.js';
import { UnitOfWorkRegistry } from '../../../shared/infra/database/UnitOfWorkRegistry.js';
import { HttpClient } from '../../../shared/infra/http/HttpClient.js';
import { EventHandlerRegistry } from '../../../shared/infra/outbox/EventHandlerRegistry.js';
import { UserRegisteredHandler } from '../app/handlers/UserRegisteredHandler.js';
import type { LedgerAccountProvisioner, LedgerBalanceReader, LedgerTransactionWriter } from '../app/ports/Ledger.js';
import {
  LEDGER_ACCOUNT_PROVISIONER,
  LEDGER_BALANCE_READER,
  LEDGER_TRANSACTION_WRITER,
  OPERATION_REPOSITORY,
  WALLET_REPOSITORY,
} from '../app/tokens.js';
import { DepositUseCase } from '../app/usecases/DepositUseCase.js';
import { GetWalletUseCase } from '../app/usecases/GetWalletUseCase.js';
import { ProvisionWalletUseCase } from '../app/usecases/ProvisionWalletUseCase.js';
import { Operation } from '../domain/aggregates/Operation.js';
import { Wallet } from '../domain/aggregates/Wallet.js';
import type { OperationRepository } from '../domain/repositories/OperationRepository.js';
import type { WalletRepository } from '../domain/repositories/WalletRepository.js';
import { WalletController } from './controllers/WalletController.js';
import { KyselyOperationRepository } from './database/KyselyOperationRepository.js';
import { KyselyWalletRepository } from './database/KyselyWalletRepository.js';
import { FormanceLedgerAdapter } from './ledger/formance/FormanceLedgerAdapter.js';

@Module({
  controllers: [WalletController],
  providers: [
    KyselyWalletRepository,
    KyselyOperationRepository,
    { provide: WALLET_REPOSITORY, useExisting: KyselyWalletRepository },
    { provide: OPERATION_REPOSITORY, useExisting: KyselyOperationRepository },
    {
      provide: FormanceLedgerAdapter,
      useFactory: (http: HttpClient, config: AppConfig) => new FormanceLedgerAdapter(http, config.ledger),
      inject: [HttpClient, AppConfig],
    },
    { provide: LEDGER_ACCOUNT_PROVISIONER, useExisting: FormanceLedgerAdapter },
    { provide: LEDGER_TRANSACTION_WRITER, useExisting: FormanceLedgerAdapter },
    { provide: LEDGER_BALANCE_READER, useExisting: FormanceLedgerAdapter },
    {
      provide: ProvisionWalletUseCase,
      useFactory: (uow: UnitOfWork, wallets: WalletRepository, ledger: LedgerAccountProvisioner, clock: Clock) =>
        new ProvisionWalletUseCase(uow, wallets, ledger, clock),
      inject: [UNIT_OF_WORK, WALLET_REPOSITORY, LEDGER_ACCOUNT_PROVISIONER, CLOCK],
    },
    {
      provide: GetWalletUseCase,
      useFactory: (wallets: WalletRepository, ledger: LedgerBalanceReader) => new GetWalletUseCase(wallets, ledger),
      inject: [WALLET_REPOSITORY, LEDGER_BALANCE_READER],
    },
    {
      provide: DepositUseCase,
      useFactory: (
        uow: UnitOfWork,
        wallets: WalletRepository,
        operations: OperationRepository,
        ledger: LedgerTransactionWriter,
        clock: Clock,
        logger: Logger,
      ) => new DepositUseCase(uow, wallets, operations, ledger, clock, logger),
      inject: [UNIT_OF_WORK, WALLET_REPOSITORY, OPERATION_REPOSITORY, LEDGER_TRANSACTION_WRITER, CLOCK, LOGGER],
    },
    {
      provide: UserRegisteredHandler,
      useFactory: (provision: ProvisionWalletUseCase) => new UserRegisteredHandler(provision),
      inject: [ProvisionWalletUseCase],
    },
  ],
})
export class WalletModule implements OnModuleInit {
  constructor(
    private readonly registry: UnitOfWorkRegistry,
    private readonly handlers: EventHandlerRegistry,
    @Inject(KyselyWalletRepository) private readonly wallets: KyselyWalletRepository,
    @Inject(KyselyOperationRepository) private readonly operations: KyselyOperationRepository,
    @Inject(UserRegisteredHandler) private readonly userRegistered: UserRegisteredHandler,
  ) {}

  onModuleInit(): void {
    this.registry.register(Wallet, this.wallets);
    this.registry.register(Operation, this.operations);
    this.handlers.register(this.userRegistered);
  }
}
