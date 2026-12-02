import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock, LOGGER, type Logger, UNIT_OF_WORK, type UnitOfWork } from '@gac/core';
import { AppConfig } from '../../../shared/infra/config/AppConfig.js';
import { UnitOfWorkRegistry } from '../../../shared/infra/database/UnitOfWorkRegistry.js';
import { HttpClient } from '../../../shared/infra/http/HttpClient.js';
import { Metrics } from '../../../shared/infra/observability/Metrics.js';
import { instrumentedUseCase } from '../../../shared/infra/observability/UseCaseInstrumentation.js';
import { EventHandlerRegistry } from '../../../shared/infra/outbox/EventHandlerRegistry.js';
import { UserRegisteredHandler } from '../app/handlers/UserRegisteredHandler.js';
import type { ActivityReader } from '../app/ports/ActivityReader.js';
import type { LedgerAccountProvisioner, LedgerBalanceReader, LedgerTransactionWriter } from '../app/ports/Ledger.js';
import { OperationSettlement } from '../app/services/OperationSettlement.js';
import {
  ACTIVITY_READER,
  LEDGER_ACCOUNT_PROVISIONER,
  LEDGER_BALANCE_READER,
  LEDGER_TRANSACTION_WRITER,
  OPERATION_REPOSITORY,
  WALLET_REPOSITORY,
} from '../app/tokens.js';
import { DepositUseCase } from '../app/usecases/DepositUseCase.js';
import { ExportStatementUseCase } from '../app/usecases/ExportStatementUseCase.js';
import { GetStatementUseCase } from '../app/usecases/GetStatementUseCase.js';
import { GetWalletUseCase } from '../app/usecases/GetWalletUseCase.js';
import { ListActivityUseCase } from '../app/usecases/ListActivityUseCase.js';
import { OperatorReverseOperationUseCase } from '../app/usecases/OperatorReverseOperationUseCase.js';
import { ProvisionWalletUseCase } from '../app/usecases/ProvisionWalletUseCase.js';
import { ReverseOperationUseCase } from '../app/usecases/ReverseOperationUseCase.js';
import { TransferUseCase } from '../app/usecases/TransferUseCase.js';
import { Operation } from '../domain/aggregates/Operation.js';
import { Wallet } from '../domain/aggregates/Wallet.js';
import type { OperationRepository } from '../domain/repositories/OperationRepository.js';
import type { WalletRepository } from '../domain/repositories/WalletRepository.js';
import { AdminOperationsController } from './controllers/AdminOperationsController.js';
import { WalletController } from './controllers/WalletController.js';
import { KyselyActivityReader } from './database/KyselyActivityReader.js';
import { KyselyOperationRepository } from './database/KyselyOperationRepository.js';
import { KyselyWalletStats } from './database/KyselyWalletStats.js';
import { KyselyWalletRepository } from './database/KyselyWalletRepository.js';
import { FormanceLedgerAdapter } from './ledger/formance/FormanceLedgerAdapter.js';

@Module({
  controllers: [WalletController, AdminOperationsController],
  providers: [
    KyselyWalletRepository,
    KyselyOperationRepository,
    KyselyWalletStats,
    { provide: WALLET_REPOSITORY, useExisting: KyselyWalletRepository },
    { provide: OPERATION_REPOSITORY, useExisting: KyselyOperationRepository },
    { provide: ACTIVITY_READER, useClass: KyselyActivityReader },
    {
      provide: FormanceLedgerAdapter,
      useFactory: (http: HttpClient, config: AppConfig) => new FormanceLedgerAdapter(http, config.ledger),
      inject: [HttpClient, AppConfig],
    },
    { provide: LEDGER_ACCOUNT_PROVISIONER, useExisting: FormanceLedgerAdapter },
    { provide: LEDGER_TRANSACTION_WRITER, useExisting: FormanceLedgerAdapter },
    { provide: LEDGER_BALANCE_READER, useExisting: FormanceLedgerAdapter },
    instrumentedUseCase(ProvisionWalletUseCase, (uow: UnitOfWork, wallets: WalletRepository, ledger: LedgerAccountProvisioner, clock: Clock) =>
        new ProvisionWalletUseCase(uow, wallets, ledger, clock), [UNIT_OF_WORK, WALLET_REPOSITORY, LEDGER_ACCOUNT_PROVISIONER, CLOCK]),
    instrumentedUseCase(GetWalletUseCase, (wallets: WalletRepository, ledger: LedgerBalanceReader) => new GetWalletUseCase(wallets, ledger), [WALLET_REPOSITORY, LEDGER_BALANCE_READER]),
    {
      provide: OperationSettlement,
      useFactory: (uow: UnitOfWork, operations: OperationRepository, ledger: LedgerTransactionWriter, clock: Clock, logger: Logger) =>
        new OperationSettlement(uow, operations, ledger, clock, logger),
      inject: [UNIT_OF_WORK, OPERATION_REPOSITORY, LEDGER_TRANSACTION_WRITER, CLOCK, LOGGER],
    },
    instrumentedUseCase(DepositUseCase, (wallets: WalletRepository, operations: OperationRepository, settlement: OperationSettlement, clock: Clock) =>
        new DepositUseCase(wallets, operations, settlement, clock), [WALLET_REPOSITORY, OPERATION_REPOSITORY, OperationSettlement, CLOCK]),
    instrumentedUseCase(TransferUseCase, (
        wallets: WalletRepository,
        operations: OperationRepository,
        balances: LedgerBalanceReader,
        settlement: OperationSettlement,
        clock: Clock,
      ) => new TransferUseCase(wallets, operations, balances, settlement, clock), [WALLET_REPOSITORY, OPERATION_REPOSITORY, LEDGER_BALANCE_READER, OperationSettlement, CLOCK]),
    instrumentedUseCase(ReverseOperationUseCase, (
        wallets: WalletRepository,
        operations: OperationRepository,
        balances: LedgerBalanceReader,
        settlement: OperationSettlement,
        clock: Clock,
      ) => new ReverseOperationUseCase(wallets, operations, balances, settlement, clock), [WALLET_REPOSITORY, OPERATION_REPOSITORY, LEDGER_BALANCE_READER, OperationSettlement, CLOCK]),
    instrumentedUseCase(OperatorReverseOperationUseCase, (operations: OperationRepository, settlement: OperationSettlement, clock: Clock) =>
        new OperatorReverseOperationUseCase(operations, settlement, clock), [OPERATION_REPOSITORY, OperationSettlement, CLOCK]),
    instrumentedUseCase(GetStatementUseCase, (wallets: WalletRepository, activity: ActivityReader, clock: Clock) =>
        new GetStatementUseCase(wallets, activity, clock), [WALLET_REPOSITORY, ACTIVITY_READER, CLOCK]),
    instrumentedUseCase(ExportStatementUseCase, (wallets: WalletRepository, activity: ActivityReader, clock: Clock) =>
        new ExportStatementUseCase(wallets, activity, clock), [WALLET_REPOSITORY, ACTIVITY_READER, CLOCK]),
    instrumentedUseCase(ListActivityUseCase, (wallets: WalletRepository, activity: ActivityReader) => new ListActivityUseCase(wallets, activity), [WALLET_REPOSITORY, ACTIVITY_READER]),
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
    private readonly metrics: Metrics,
    private readonly stats: KyselyWalletStats,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.register(Wallet, this.wallets);
    this.registry.register(Operation, this.operations);
    this.handlers.register(this.userRegistered);
    this.registerMetrics();
  }

  private registerMetrics(): void {
    const labels = ['type', 'status'] as const;
    this.metrics.gauge('wallet_operations', 'Operations ever recorded, by type and status', labels, async (set) => {
      for (const t of await this.stats.operationTotals()) set({ type: t.type, status: t.status }, t.count);
    });
    this.metrics.gauge('wallet_operations_amount_cents', 'Sum of the amounts, by type and status', labels, async (set) => {
      for (const t of await this.stats.operationTotals()) set({ type: t.type, status: t.status }, t.amountCents);
    });
    this.metrics.gauge('wallet_operations_stuck_pending', 'Operations PENDING for more than a minute', [], async (set) =>
      set({}, await this.stats.stuckPending(new Date(this.clock.now().getTime() - 60_000))),
    );
  }
}
