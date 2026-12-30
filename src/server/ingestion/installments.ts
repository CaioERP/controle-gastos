import crypto from 'node:crypto';
import { TZDate } from '@date-fns/tz';
import { differenceInCalendarDays, differenceInCalendarMonths, format, parseISO } from 'date-fns';
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { transactions, transactionSources } from '@/server/db/schema';
import { addMonthsISO, today as getToday, TZ } from '@/server/domain/dates';
import { assignInvoices, recalculateInvoices } from './invoices';
import { normalizeForMatch } from './normalize/text';
import type { PipelineContext } from './pipeline';
import { onePerTransaction } from './source-raw';
import { toDisplayCase } from './strings';

export type ParsedInstallment = {
  number: number;
  total: number;
  base: string;
};

/**
 * Reconhece parcelas em descrições de transações:
 * "LOJA PARC 03/10", "LOJA PARCELA 3/10", "LOJA 03/10", "LOJA 3 DE 10", "LOJA - Parcela 3/10".
 * Retorna null se não houver.
 *
 * Regras:
 * - number entre 1 e total;
 * - total entre 2 e 48;
 * - base: descrição sem o trecho da parcela, sem espaços/traços residuais.
 * - Datas ("05/10") ou anos ("10/2026") são descartados.
 */
export function parseInstallment(description: string): ParsedInstallment | null {
  if (!description) return null;

  const trimmed = description.trim();

  // 1. Prefixo explícito PARC ou PARCELA (em qualquer posição ou com separador)
  // Ex: "MAGAZINE LUIZA PARC 03/10", "LOJA - Parcela 3/10", "LOJA PARCELA 1 DE 12"
  const explicitRegex =
    /(?:[\s\-_/]+|^)(?:parc(?:ela)?\.?)\s*(\d{1,2})\s*(?:\/|\s+de\s+)\s*(\d{1,2})(?:[\s\-_/]+|$)/i;
  const explicitMatch = trimmed.match(explicitRegex);

  if (explicitMatch && explicitMatch[1] && explicitMatch[2]) {
    const num = parseInt(explicitMatch[1], 10);
    const tot = parseInt(explicitMatch[2], 10);

    if (tot >= 2 && tot <= 48 && num >= 1 && num <= tot) {
      const base = cleanBase(trimmed.replace(explicitMatch[0], ' '));
      return { number: num, total: tot, base };
    }
  }

  // 2. Padrão no FINAL da descrição: "NN/NN" ou "N DE NN"
  // Ex: "Notebook Dell 3/10", "LOJA 3 DE 10", "LOJA 03/10"
  const endRegex = /(?:[\s\-_/]+)(\d{1,2})\s*(?:\/|\s+de\s+)\s*(\d{1,2})\s*$/i;
  const endMatch = trimmed.match(endRegex);

  if (endMatch && endMatch[1] && endMatch[2]) {
    const num = parseInt(endMatch[1], 10);
    const tot = parseInt(endMatch[2], 10);

    if (tot >= 2 && tot <= 48 && num >= 1 && num <= tot) {
      const base = cleanBase(trimmed.slice(0, endMatch.index));
      return { number: num, total: tot, base };
    }
  }

  return null;
}

/**
 * Tira do fim do texto o marcador da própria parcela, mesmo colado no nome: o Itaú manda
 * "LOJAX02/08". Só remove quando os números são os da parcela, para não cortar outro número do nome.
 */
export function stripInstallmentMarker(text: string, number: number, total: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return cleanBase(text.replace(new RegExp(`${pad(number)}/${pad(total)}\\s*$`), '')) || text;
}

function cleanBase(str: string): string {
  return str
    .replace(/[\s\-_/]+$/, '')
    .replace(/^[\s\-_/]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPurchaseDateFromRaw(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as {
    purchaseDate?: unknown;
    creditCardMetadata?: { purchaseDate?: unknown } | null;
  };
  const val = obj.creditCardMetadata?.purchaseDate ?? obj.purchaseDate;
  if (typeof val !== 'string' || !val) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const d = new Date(val);
  if (isNaN(d.getTime())) return null;
  return format(new TZDate(d, TZ), 'yyyy-MM-dd');
}

function hasPurchaseDate(raw: unknown): boolean {
  return extractPurchaseDateFromRaw(raw) !== null;
}

function computePurchaseDate(date: string, installmentNumber: number, raw: unknown): string {
  return extractPurchaseDateFromRaw(raw) ?? addMonthsISO(date, -(installmentNumber - 1));
}

type InstallmentRow = Pick<
  typeof transactions.$inferSelect,
  'description' | 'descriptionRaw' | 'installmentNumber' | 'installmentTotal'
>;

function extractBaseDescription(tx: InstallmentRow): string {
  const parsed = parseInstallment(tx.description) ?? parseInstallment(tx.descriptionRaw);
  const base = parsed ? parsed.base : tx.description;
  return stripInstallmentMarker(base, tx.installmentNumber ?? 1, tx.installmentTotal ?? 1);
}

type GroupableRow = { tx: typeof transactions.$inferSelect; raw: unknown };

/** A 1ª parcela leva os centavos que sobram da divisão: sempre menos de 1 centavo por parcela. */
function sameInstallmentAmount(a: GroupableRow['tx'], b: GroupableRow['tx']): boolean {
  if (Math.sign(a.amountCents) !== Math.sign(b.amountCents)) return false;
  const hasFirst = a.installmentNumber === 1 || b.installmentNumber === 1;
  const tolerance = hasFirst ? Math.max(1, (a.installmentTotal ?? 1) - 1) : 1;
  return Math.abs(a.amountCents - b.amountCents) <= tolerance;
}

function samePurchase(a: GroupableRow, b: GroupableRow): boolean {
  const numA = a.tx.installmentNumber ?? 1;
  const numB = b.tx.installmentNumber ?? 1;
  // Tarifa parcelada (anuidade) não tem compra: a fonte repete a data da cobrança em purchaseDate
  if (a.tx.paymentMethod === 'account_fee' && b.tx.paymentMethod === 'account_fee') {
    return differenceInCalendarMonths(parseISO(a.tx.date), parseISO(b.tx.date)) === numA - numB;
  }
  const dateA = computePurchaseDate(a.tx.date, numA, a.raw);
  const dateB = computePurchaseDate(b.tx.date, numB, b.raw);
  return Math.abs(differenceInCalendarDays(parseISO(dateA), parseISO(dateB))) <= 3;
}

export async function linkInstallments(
  db: Db,
  transactionIds: string[],
  todayStr = getToday(),
): Promise<{
  linked: number;
  projectedCreated: number;
  projectedReplaced: number;
  createdProjectedIds: string[];
}> {
  if (transactionIds.length === 0) {
    return { linked: 0, projectedCreated: 0, projectedReplaced: 0, createdProjectedIds: [] };
  }

  const joinedRows = await db
    .select({
      tx: transactions,
      source: transactionSources.source,
      externalId: transactionSources.externalId,
      raw: transactionSources.raw,
    })
    .from(transactions)
    .leftJoin(transactionSources, eq(transactionSources.transactionId, transactions.id))
    .where(
      and(
        inArray(transactions.id, transactionIds),
        isNull(transactions.deletedAt),
        isNull(transactions.installmentGroupId),
        isNull(transactions.parentTransactionId),
        gt(transactions.installmentTotal, 1),
      ),
    );

  // Uma linha por transação (deduplicada tem várias fontes): prefere a que informa purchaseDate
  const rows = onePerTransaction(joinedRows, (r) => r.tx.id, hasPurchaseDate);

  if (rows.length === 0) {
    return { linked: 0, projectedCreated: 0, projectedReplaced: 0, createdProjectedIds: [] };
  }

  // Processa em ordem crescente do número da parcela
  rows.sort((a, b) => (a.tx.installmentNumber ?? 1) - (b.tx.installmentNumber ?? 1));

  let linked = 0;
  let projectedReplaced = 0;
  const createdProjectedIds: string[] = [];
  const affectedAccountIds = new Set<string>();

  for (const { tx, raw } of rows) {
    const installmentNumber = tx.installmentNumber ?? 1;
    const installmentTotal = tx.installmentTotal!;
    const baseDisplay = extractBaseDescription(tx);
    const baseNorm = normalizeForMatch(baseDisplay);

    // Procura grupo existente na mesma conta
    const candidateRows = await db
      .select({
        tx: transactions,
        source: transactionSources.source,
        externalId: transactionSources.externalId,
        raw: transactionSources.raw,
      })
      .from(transactions)
      .leftJoin(transactionSources, eq(transactionSources.transactionId, transactions.id))
      .where(
        and(
          eq(transactions.accountId, tx.accountId),
          eq(transactions.installmentTotal, installmentTotal),
          isNotNull(transactions.installmentGroupId),
          isNull(transactions.deletedAt),
          // Parte de divisão tem valor parcial: quem representa a parcela é a mãe
          isNull(transactions.parentTransactionId),
          ne(transactions.id, tx.id),
        ),
      );
    const candidates = onePerTransaction(candidateRows, (r) => r.tx.id, hasPurchaseDate);

    // Duas compras iguais no mesmo dia: a parcela já lançada de uma não recebe a da outra
    const takenGroups = new Set(
      candidates
        .filter(
          (c) =>
            c.tx.status !== 'projected' && c.tx.installmentNumber === installmentNumber,
        )
        .map((c) => c.tx.installmentGroupId),
    );
    const match = candidates.find(
      (cand) =>
        !takenGroups.has(cand.tx.installmentGroupId) &&
        normalizeForMatch(extractBaseDescription(cand.tx)) === baseNorm &&
        sameInstallmentAmount(cand.tx, tx) &&
        samePurchase(cand, { tx, raw }),
    );
    const groupId = match?.tx.installmentGroupId ?? crypto.randomUUID();

    let effectiveCategoryId = tx.categoryId;
    let effectiveCategorySource = tx.categorySource;
    let effectiveCategoryConfidence = tx.categoryConfidence;
    let effectiveUserEditedFields = tx.userEditedFields;

    // Substitui parcela projetada de mesmo installmentNumber se existir no grupo. Só a "mãe" ativa:
    // uma parte de divisão (dados antigos) também tem status projected, e apagar só ela deixaria
    // a projetada ao lado da real. Apagar a mãe leva as partes junto (FK em cascata).
    const [existingProjected] = await db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.installmentGroupId, groupId),
          eq(transactions.installmentNumber, installmentNumber),
          eq(transactions.status, 'projected'),
          isNull(transactions.deletedAt),
          isNull(transactions.parentTransactionId),
        ),
      )
      .orderBy(asc(transactions.date), asc(transactions.id));

    if (existingProjected) {
      const projHasUserCategory =
        existingProjected.categoryId !== null &&
        (existingProjected.categorySource === 'user' ||
          existingProjected.userEditedFields.includes('category'));
      const realHasCategory =
        tx.categoryId !== null ||
        tx.categorySource === 'user' ||
        tx.userEditedFields.includes('category');

      if (projHasUserCategory && !realHasCategory) {
        effectiveCategoryId = existingProjected.categoryId;
        effectiveCategorySource = existingProjected.categorySource;
        effectiveCategoryConfidence = existingProjected.categoryConfidence;
        if (!effectiveUserEditedFields.includes('category')) {
          effectiveUserEditedFields = [...effectiveUserEditedFields, 'category'];
        }
      }

      await db.delete(transactions).where(eq(transactions.id, existingProjected.id));
      projectedReplaced++;
    }

    await db
      .update(transactions)
      .set({
        installmentGroupId: groupId,
        categoryId: effectiveCategoryId,
        categorySource: effectiveCategorySource,
        categoryConfidence: effectiveCategoryConfidence,
        userEditedFields: effectiveUserEditedFields,
        updatedAt: new Date(),
      })
      .where(eq(transactions.id, tx.id));
    // Partes de divisão seguem o grupo da mãe (a detecção de assinaturas ignora quem tem grupo)
    await db
      .update(transactions)
      .set({ installmentGroupId: groupId })
      .where(and(eq(transactions.parentTransactionId, tx.id), isNull(transactions.deletedAt)));
    linked++;
    affectedAccountIds.add(tx.accountId);

    // Verifica quais parcelas já existem no grupo
    const groupMembers = await db
      .select({ installmentNumber: transactions.installmentNumber })
      .from(transactions)
      .where(and(eq(transactions.installmentGroupId, groupId), isNull(transactions.deletedAt)));

    const existingNumbers = new Set(
      groupMembers.map((m) => m.installmentNumber).filter((n): n is number => n !== null),
    );

    // Crédito parcelado (estorno, cancelamento) não vira previsão: o banco devolve tudo de uma vez
    if (tx.amountCents > 0) continue;

    // Cria as projetadas que faltam de installmentNumber + 1 até installmentTotal
    for (let k = installmentNumber + 1; k <= installmentTotal; k++) {
      if (existingNumbers.has(k)) continue;

      const projDate = addMonthsISO(tx.date, k - installmentNumber);
      const projDesc = `${toDisplayCase(baseDisplay)} ${k}/${installmentTotal}`;

      const [createdProj] = await db
        .insert(transactions)
        .values({
          accountId: tx.accountId,
          cardId: tx.cardId,
          date: projDate,
          amountCents: tx.amountCents,
          currency: tx.currency,
          descriptionRaw: projDesc,
          description: projDesc,
          merchantId: tx.merchantId,
          kind: tx.kind,
          paymentMethod: tx.paymentMethod === 'account_fee' ? 'account_fee' : 'credit_card_installment',
          status: 'projected',
          categoryId: effectiveCategoryId,
          categorySource: effectiveCategorySource,
          categoryConfidence: effectiveCategoryConfidence,
          installmentGroupId: groupId,
          installmentNumber: k,
          installmentTotal,
        })
        .returning({ id: transactions.id });

      createdProjectedIds.push(createdProj!.id);
      existingNumbers.add(k);
    }
  }

  if (affectedAccountIds.size > 0) {
    await assignInvoices(db, [...affectedAccountIds], todayStr);
    await recalculateInvoices(db, [...affectedAccountIds], todayStr);
  }

  return {
    linked,
    projectedCreated: createdProjectedIds.length,
    projectedReplaced,
    createdProjectedIds,
  };
}

/**
 * Soft delete de parcelas projetadas (e suas partes de divisão) cujo grupo de parcelamento
 * não tem mais nenhuma transação viva além de projetadas.
 */
export async function removeOrphanProjections(db: Db, accountIds: string[]): Promise<number> {
  if (accountIds.length === 0) return 0;

  const projectedMothers = await db
    .select({
      id: transactions.id,
      installmentGroupId: transactions.installmentGroupId,
    })
    .from(transactions)
    .where(
      and(
        inArray(transactions.accountId, accountIds),
        eq(transactions.status, 'projected'),
        isNull(transactions.deletedAt),
        isNull(transactions.parentTransactionId),
        isNotNull(transactions.installmentGroupId),
      ),
    );

  if (projectedMothers.length === 0) return 0;

  const groupIds = [...new Set(projectedMothers.map((r) => r.installmentGroupId!))];
  const activeGroupRows = await db
    .selectDistinct({ installmentGroupId: transactions.installmentGroupId })
    .from(transactions)
    .where(
      and(
        inArray(transactions.installmentGroupId, groupIds),
        isNull(transactions.deletedAt),
        ne(transactions.status, 'projected'),
      ),
    );
  const activeGroups = new Set(activeGroupRows.map((r) => r.installmentGroupId!));

  const orphanMotherIds = projectedMothers
    .filter((r) => !activeGroups.has(r.installmentGroupId!))
    .map((r) => r.id);

  if (orphanMotherIds.length === 0) return 0;

  const deletedAt = new Date();
  await db
    .update(transactions)
    .set({ deletedAt })
    .where(inArray(transactions.id, orphanMotherIds));
  await db
    .update(transactions)
    .set({ deletedAt })
    .where(
      and(
        inArray(transactions.parentTransactionId, orphanMotherIds),
        isNull(transactions.deletedAt),
      ),
    );

  return orphanMotherIds.length;
}

export async function runInstallmentsPipelineStep(ctx: PipelineContext): Promise<void> {
  const todayStr = ctx.today ?? getToday();
  const res = await linkInstallments(ctx.db, ctx.transactionIds, todayStr);
  if (res.projectedCreated > 0) {
    ctx.stats.projectedCreated = (ctx.stats.projectedCreated ?? 0) + res.projectedCreated;
    ctx.transactionIds.push(...res.createdProjectedIds);
  }
  if (res.projectedReplaced > 0) {
    ctx.stats.projectedReplaced = (ctx.stats.projectedReplaced ?? 0) + res.projectedReplaced;
  }
  const removed = await removeOrphanProjections(ctx.db, ctx.accountIds);
  if (removed > 0) {
    ctx.stats.projectedRemoved = (ctx.stats.projectedRemoved ?? 0) + removed;
  }
  await recalculateInvoices(ctx.db, ctx.accountIds, todayStr);
}
