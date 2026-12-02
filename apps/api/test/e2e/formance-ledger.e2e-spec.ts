import { FormanceLedgerAdapter } from '../../src/modules/wallet/infra/ledger/formance/FormanceLedgerAdapter.js';
import { describeLedgerContract } from '../../src/modules/wallet/infra/ledger/ledger.contract.js';
import { AppConfig } from '../../src/shared/infra/config/AppConfig.js';
import { FetchHttpClient } from '../../src/shared/infra/http/HttpClient.js';
import { Metrics } from '../../src/shared/infra/observability/Metrics.js';

// Same suite the in-memory ledger passes, against the real Formance in this run's ledger.
describeLedgerContract('formance', () => {
  const config = AppConfig.fromEnv(process.env);
  return new FormanceLedgerAdapter(new FetchHttpClient(config, new Metrics()), config.ledger);
});
