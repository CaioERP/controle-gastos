import { categorizeTransactions } from '@/server/categorization/engine';
import { evaluateSpendingLimits } from '@/server/commands/limits';
import type { Db } from '@/server/db/client';
import { logServerError } from '@/server/log';
import { runClassifyKindPipelineStep } from './classify-kind';
import { runInstallmentsPipelineStep } from './installments';
import { runInvoicesPipelineStep } from './invoices';
import { settleInvoices } from './settle-invoices';
import type { RawInvoice } from './types';

export type PipelineStats = Record<string, number>;

export type PipelineContext = {
  db: Db;
  transactionIds: string[];
  accountIds: string[];
  connectionId: string | null;
  stats: PipelineStats;
  invoicesByAccount?: Record<string, RawInvoice[]>;
  today?: string;
};

export type PipelineStep = {
  name: string;
  run: (ctx: PipelineContext) => Promise<void>;
};

/** Ordem importa: faturas → parcelas → natureza → quitação → categorização. As tarefas A1-04..A1-07 acrescentam seus passos aqui. */
export const PIPELINE_STEPS: PipelineStep[] = [
  {
    name: 'invoices',
    run: runInvoicesPipelineStep,
  },
  {
    name: 'installments',
    run: runInstallmentsPipelineStep,
  },
  {
    name: 'kind',
    run: runClassifyKindPipelineStep,
  },
  {
    name: 'settle',
    run: async (ctx) => {
      const settled = await settleInvoices(ctx.db, ctx.today);
      if (settled > 0) ctx.stats.invoicesPaid = (ctx.stats.invoicesPaid ?? 0) + settled;
    },
  },
  {
    name: 'categorize',
    run: async (ctx) => {
      await categorizeTransactions(ctx.db, ctx.transactionIds);
    },
  },
  {
    name: 'limits',
    run: async (ctx) => {
      await evaluateSpendingLimits(ctx.db, {
        transactionIds: ctx.transactionIds,
        today: ctx.today,
      });
    },
  },
];

export async function runPipeline(ctx: PipelineContext, steps = PIPELINE_STEPS): Promise<void> {
  for (const step of steps) {
    try {
      await step.run(ctx);
    } catch (err) {
      ctx.stats[`error:${step.name}`] = 1;
      logServerError('pipeline', err, { step: step.name });
    }
  }
}
