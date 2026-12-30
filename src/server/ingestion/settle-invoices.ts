import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { accounts, invoices, transactions } from '@/server/db/schema';
import { addMonthsISO, today as getToday } from '@/server/domain/dates';
import type { TxKind } from '@/server/domain/enums';
import { txLive } from '@/server/ledger';

/** Saída de uma conta que não é cartão, já com a natureza `invoice_payment`. Valor positivo. */
export type BankPayment = { date: string; amountCents: number };
/** Lançamento na própria conta do cartão, com o sinal do banco (R1). */
export type CardMovement = { date: string; amountCents: number; kind: TxKind };
export type Settlement = { paidAt: string; paidAmountCents: number };

/** O banco lança o saldo em atraso e o crédito dele no mesmo dia: os dois se anulam e nada foi pago. */
function realRefunds(movements: CardMovement[]): CardMovement[] {
  const debits = movements.filter((m) => m.kind === 'expense' && m.amountCents < 0);
  return movements.filter((m) => {
    if (m.kind !== 'refund' || m.amountCents <= 0) return false;
    const pair = debits.findIndex((d) => d.date === m.date && d.amountCents === -m.amountCents);
    if (pair === -1) return true;
    debits.splice(pair, 1);
    return false;
  });
}

/**
 * Procura o que quitou a fatura entre o fechamento dela e o seguinte: primeiro uma saída da conta
 * corrente com o valor da fatura (menos estornos até a data); depois os pagamentos recebidos pelo
 * cartão, que podem vir em partes. Tolerância de 1%, a mesma de `matchUnpaidInvoiceForPayment`.
 */
export function findSettlement(
  invoice: { closingDate: string; dueDate: string; totalCents: number },
  bankPayments: BankPayment[],
  cardMovements: CardMovement[],
): Settlement | null {
  if (invoice.totalCents <= 0) return null;
  const nextClosing = addMonthsISO(invoice.closingDate, 1);
  const inWindow = (m: { date: string }) => m.date > invoice.closingDate && m.date <= nextClosing;
  const tolerance = invoice.totalCents * 0.01;

  const refunds = realRefunds(cardMovements.filter(inWindow));
  const refundedUntil = (date: string) =>
    refunds.filter((r) => r.date <= date).reduce((sum, r) => sum + r.amountCents, 0);

  const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
  const bank = bankPayments
    .filter(inWindow)
    .sort(byDate)
    .find(
      (p) =>
        Math.abs(invoice.totalCents - p.amountCents) <= tolerance ||
        Math.abs(invoice.totalCents - refundedUntil(p.date) - p.amountCents) <= tolerance,
    );
  if (bank) return { paidAt: bank.date, paidAmountCents: bank.amountCents };

  let received = 0;
  const cardPayments = cardMovements
    .filter((m) => m.kind === 'invoice_payment' && m.amountCents > 0 && inWindow(m))
    .sort(byDate);
  for (const p of cardPayments) {
    received += p.amountCents;
    if (received + refundedUntil(p.date) >= invoice.totalCents - tolerance) {
      return { paidAt: p.date, paidAmountCents: received };
    }
  }
  return null;
}

/**
 * Quita as faturas fechadas que já têm pagamento registrado (R6). `classifyKinds` só olha os
 * lançamentos que acabaram de mudar e até 5 dias do vencimento; aqui entram o pagamento atrasado,
 * o que chegou antes da fatura e o que só aparece no cartão. Idempotente.
 */
export async function settleInvoices(db: Db, todayStr = getToday()): Promise<number> {
  const unpaid = await db
    .select({
      id: invoices.id,
      accountId: invoices.accountId,
      closingDate: invoices.closingDate,
      dueDate: invoices.dueDate,
      totalCents: invoices.totalCents,
    })
    .from(invoices)
    .where(and(isNull(invoices.paidAt), gt(invoices.totalCents, 0), lt(invoices.closingDate, todayStr)))
    .orderBy(asc(invoices.dueDate), asc(invoices.id));
  if (unpaid.length === 0) return 0;

  const since = unpaid.reduce((min, i) => (i.closingDate < min ? i.closingDate : min), unpaid[0]!.closingDate);
  const cardIds = [...new Set(unpaid.map((i) => i.accountId))];
  const liveSince = and(txLive, ne(transactions.status, 'projected'), gte(transactions.date, since));

  const bankRows = await db
    .select({ date: transactions.date, amountCents: transactions.amountCents })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      and(
        liveSince,
        ne(accounts.type, 'credit_card'),
        eq(transactions.kind, 'invoice_payment'),
        lt(transactions.amountCents, 0),
      ),
    );
  const cardRows = await db
    .select({
      accountId: transactions.accountId,
      date: transactions.date,
      amountCents: transactions.amountCents,
      kind: transactions.kind,
    })
    .from(transactions)
    .where(and(liveSince, inArray(transactions.accountId, cardIds)));

  // Cada pagamento quita uma fatura só: tira da lista os que já quitaram outra
  const available = bankRows.map((r) => ({ date: r.date, amountCents: -r.amountCents }));
  const consume = (s: { paidAt: string | null; paidAmountCents: number | null }) => {
    const i = available.findIndex((p) => p.date === s.paidAt && p.amountCents === s.paidAmountCents);
    if (i !== -1) available.splice(i, 1);
  };
  const paid = await db
    .select({ paidAt: invoices.paidAt, paidAmountCents: invoices.paidAmountCents })
    .from(invoices)
    .where(and(isNotNull(invoices.paidAt), gte(invoices.paidAt, since)));
  paid.forEach(consume);

  let settled = 0;
  for (const inv of unpaid) {
    const found = findSettlement(
      inv,
      available,
      cardRows.filter((r) => r.accountId === inv.accountId),
    );
    if (!found) continue;
    consume(found);
    await db
      .update(invoices)
      .set({ ...found, status: 'paid', updatedAt: new Date() })
      .where(eq(invoices.id, inv.id));
    settled++;
  }
  return settled;
}
