import { and, eq, inArray, lte, ne } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { accounts, categories, invoices, recurrences } from '@/server/db/schema';
import { addDaysISO, monthEnd, today as getToday } from '@/server/domain/dates';
import { recurrenceOccurrences } from '@/server/cashflow/projection';
import { getAccountsOverview, type InstitutionWithAccounts } from '@/server/queries/accounts';
import { cashAccountIds, creditCardAccountIds } from './accounts';

export type FreeToSpendEvent = {
  date: string; // YYYY-MM-DD
  kind: 'invoice' | 'fixed_expense' | 'income';
  label: string; // "Fatura Nubank", "Aluguel", "Salário"
  amountCents: number; // sempre positivo; o kind diz o sinal
};

export type FreeToSpend = {
  untilDate: string; // último dia do mês
  balanceCents: number; // saldo das contas de caixa hoje
  invoicesCents: number;
  fixedExpensesCents: number;
  incomeCents: number;
  freeCents: number; // balance - invoices - fixed + income (pode ser negativo)
  events: FreeToSpendEvent[]; // ordenados por data; usados pela A6-03 para a linha de previsão
  dueAfter: { totalCents: number; untilDate: string } | null;
};

function computeDueAfter(
  items: ReadonlyArray<{ date: string; amountCents: number }>,
): FreeToSpend['dueAfter'] {
  let totalCents = 0;
  let untilDate: string | null = null;

  for (const item of items) {
    if (item.amountCents <= 0) continue;
    totalCents += item.amountCents;
    if (!untilDate || item.date > untilDate) {
      untilDate = item.date;
    }
  }

  return totalCents > 0 && untilDate ? { totalCents, untilDate } : null;
}

export function computeFreeToSpend(
  balanceCents: number,
  events: FreeToSpendEvent[],
  untilDate: string,
  dueAfter: FreeToSpend['dueAfter'] = null,
): FreeToSpend {
  const sortedEvents = [...events].sort((a, b) => a.date.localeCompare(b.date));

  let invoicesCents = 0;
  let fixedExpensesCents = 0;
  let incomeCents = 0;

  for (const ev of sortedEvents) {
    if (ev.kind === 'invoice') {
      invoicesCents += ev.amountCents;
    } else if (ev.kind === 'fixed_expense') {
      fixedExpensesCents += ev.amountCents;
    } else if (ev.kind === 'income') {
      incomeCents += ev.amountCents;
    }
  }

  const freeCents = balanceCents - invoicesCents - fixedExpensesCents + incomeCents;

  return {
    untilDate,
    balanceCents,
    invoicesCents,
    fixedExpensesCents,
    incomeCents,
    freeCents,
    events: sortedEvents,
    dueAfter,
  };
}

export async function getFreeToSpend(
  db: Db,
  opts: { today?: string; overview?: InstitutionWithAccounts[] } = {},
): Promise<FreeToSpend> {
  const todayStr = opts.today ?? getToday();
  const untilDate = monthEnd(todayStr);
  const afterEndDate = addDaysISO(untilDate, 7);

  const overview = opts.overview ?? (await getAccountsOverview(db, { today: todayStr }));
  const cashIds = new Set(cashAccountIds(overview));
  const cardIds = creditCardAccountIds(overview);

  // 1. Saldo das contas de caixa hoje
  let balanceCents = 0;
  for (const inst of overview) {
    for (const acc of inst.accounts) {
      if (cashIds.has(acc.id)) {
        balanceCents += acc.balanceCents;
      }
    }
  }

  const events: FreeToSpendEvent[] = [];
  const dueAfterItems: Array<{ date: string; amountCents: number }> = [];

  // 2. Faturas: invoices com status <> 'paid' e dueDate <= monthEnd(today) + 7 dias
  if (cardIds.length > 0) {
    const unpaidInvoices = await db
      .select({
        id: invoices.id,
        dueDate: invoices.dueDate,
        totalCents: invoices.totalCents,
        accountName: accounts.name,
        accountDisplayName: accounts.displayName,
      })
      .from(invoices)
      .innerJoin(accounts, eq(accounts.id, invoices.accountId))
      .where(
        and(
          inArray(invoices.accountId, cardIds),
          ne(invoices.status, 'paid'),
          lte(invoices.dueDate, afterEndDate),
        ),
      );

    for (const inv of unpaidInvoices) {
      if (inv.dueDate <= untilDate) {
        const cardName = inv.accountDisplayName ?? inv.accountName;
        events.push({
          date: inv.dueDate,
          kind: 'invoice',
          label: `Fatura ${cardName}`,
          amountCents: Math.max(0, inv.totalCents),
        });
      } else if (inv.totalCents > 0) {
        dueAfterItems.push({ date: inv.dueDate, amountCents: inv.totalCents });
      }
    }
  }

  // 3. Contas fixas e receitas: recurrences com status = 'active'
  // Não conte duas vezes: ignore paymentMethod de cartão ou conta do tipo credit_card
  const activeRecurrences = await db
    .select({
      id: recurrences.id,
      description: recurrences.description,
      amountCents: recurrences.amountCents,
      lastAmountCents: recurrences.lastAmountCents,
      frequency: recurrences.frequency,
      lastDate: recurrences.lastDate,
      paymentMethod: recurrences.paymentMethod,
      accountId: recurrences.accountId,
      accountType: accounts.type,
      categoryKind: categories.kind,
    })
    .from(recurrences)
    .leftJoin(categories, eq(recurrences.categoryId, categories.id))
    .leftJoin(accounts, eq(recurrences.accountId, accounts.id))
    .where(eq(recurrences.status, 'active'));

  for (const rec of activeRecurrences) {
    if (
      rec.paymentMethod === 'credit_card_single' ||
      rec.paymentMethod === 'credit_card_installment' ||
      rec.accountType === 'credit_card'
    ) {
      continue;
    }

    const nominalAmount = Math.abs(rec.lastAmountCents || rec.amountCents);
    const kind = rec.categoryKind === 'income' ? 'income' : 'fixed_expense';
    // Janela de 7 dias após o mês considera apenas saídas (despesas fixas e faturas)
    const occurrences = recurrenceOccurrences(
      rec.lastDate,
      rec.frequency,
      todayStr,
      kind === 'fixed_expense' ? afterEndDate : untilDate,
    );

    for (const d of occurrences) {
      if (d <= untilDate) {
        events.push({
          date: d,
          kind,
          label: rec.description,
          amountCents: nominalAmount,
        });
      } else if (kind === 'fixed_expense' && nominalAmount > 0) {
        dueAfterItems.push({ date: d, amountCents: nominalAmount });
      }
    }
  }

  return computeFreeToSpend(
    balanceCents,
    events,
    untilDate,
    computeDueAfter(dueAfterItems),
  );
}
