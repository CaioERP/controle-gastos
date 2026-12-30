import type { Db } from '@/server/db/client';
import {
  PIPELINE_STEPS,
  runPipeline,
  type PipelineContext,
  type PipelineStats,
} from './pipeline';

export type TransactionsChangeReason =
  | 'synced'
  | 'imported'
  | 'created'
  | 'edited'
  | 'removed'
  | 'recategorized'
  | 'cycle';

export interface TransactionsChange {
  reason: TransactionsChangeReason;
  accountIds: string[];
  transactionIds?: string[];
  connectionId?: string | null;
  stats?: PipelineStats;
  invoicesByAccount?: PipelineContext['invoicesByAccount'];
  today?: PipelineContext['today'];
}

// `created` e `edited` pulam `installments` e `kind` porque o usuário escolheu a natureza (R9)
const STEPS_BY_REASON: Record<TransactionsChangeReason, ReadonlySet<string>> = {
  synced: new Set(['invoices', 'installments', 'kind', 'settle', 'categorize', 'limits']),
  imported: new Set(['invoices', 'installments', 'kind', 'settle', 'categorize', 'limits']),
  created: new Set(['invoices', 'settle', 'categorize', 'limits']),
  edited: new Set(['invoices', 'settle', 'limits']),
  removed: new Set(['invoices', 'settle', 'limits']),
  recategorized: new Set(['limits']),
  cycle: new Set(['invoices', 'settle', 'limits']),
};

/**
 * Ponto único de pós-processamento para qualquer mudança em lançamentos (sync, importação, manual,
 * recategorização, divisão ou alteração de ciclo de fatura). Deve rodar fora da transação de escrita.
 */
export async function transactionsChanged(
  db: Db,
  change: TransactionsChange,
): Promise<PipelineStats> {
  const stats: PipelineStats = change.stats ?? {};
  const wanted = STEPS_BY_REASON[change.reason];
  const steps = PIPELINE_STEPS.filter((step) => wanted.has(step.name));

  await runPipeline(
    {
      db,
      transactionIds: change.transactionIds ?? [],
      accountIds: [...new Set(change.accountIds)],
      connectionId: change.connectionId ?? null,
      stats,
      invoicesByAccount: change.invoicesByAccount,
      today: change.today,
    },
    steps,
  );

  return stats;
}
