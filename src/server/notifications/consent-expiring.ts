import { TZDate } from '@date-fns/tz';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { connections, institutions, notifications } from '@/server/db/schema';
import { addDaysISO, formatDateBR, TZ } from '@/server/domain/dates';
import type { Notice } from './emit';

export async function consentExpiringNotices(db: Db, today: string): Promise<Notice[]> {
  const targetDate = addDaysISO(today, 15);
  const expiringConns = await db
    .select({
      id: connections.id,
      consentExpiresAt: connections.consentExpiresAt,
      institutionName: institutions.name,
    })
    .from(connections)
    .leftJoin(institutions, eq(institutions.id, connections.institutionId))
    .where(
      and(
        eq(connections.status, 'active'),
        sql`${connections.consentExpiresAt} is not null`,
        sql`${connections.consentExpiresAt} >= ${today}`,
        sql`${connections.consentExpiresAt} <= ${targetDate + 'T23:59:59.999Z'}`,
      ),
    );

  // Os 7 dias entre avisos precisam seguir `today`, não o relógio real (senão testes e backfills falham)
  const refNow = new Date(new TZDate(`${today}T12:00:00`, TZ).getTime());
  const sevenDaysAgo = new Date(refNow.getTime() - 7 * 24 * 60 * 60 * 1000);
  const todayParsed = parseISO(today);

  const notices: Notice[] = [];
  for (const conn of expiringConns) {
    const [recent] = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.type, 'consent_expiring'),
          eq(notifications.entityId, conn.id),
          sql`${notifications.createdAt} >= ${sevenDaysAgo}`,
        ),
      )
      .limit(1);

    if (!recent) {
      const expiresAt = new Date(conn.consentExpiresAt!);
      const expiresDateStr = format(new TZDate(expiresAt, TZ), 'yyyy-MM-dd');
      const daysLeft = Math.max(1, differenceInCalendarDays(parseISO(expiresDateStr), todayParsed));
      const instLabel = conn.institutionName ?? 'Banco';

      notices.push({
        type: 'consent_expiring',
        title: `Consentimento expirando: ${instLabel}`,
        message: `Sua conexão com ${instLabel} expira em ${daysLeft} dias (${formatDateBR(expiresDateStr)}). Reconecte para manter a sincronização.`,
        actionUrl: '/conexoes',
        entityType: 'connection',
        entityId: conn.id,
        fingerprint: `conn:${conn.id}:expiring:${today}`,
      });
    }
  }

  return notices;
}
