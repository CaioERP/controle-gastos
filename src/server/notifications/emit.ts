import type { Db } from '@/server/db/client';
import { notificationPreferences, notifications } from '@/server/db/schema';
import type { NotificationType } from '@/server/domain/enums';

export interface Notice {
  type: NotificationType;
  title: string;
  message: string;
  actionUrl: string | null;
  entityType: string | null;
  entityId: string | null;
  fingerprint: string;
}

/** Respeita as preferências, ignora repetidos e devolve quantos avisos novos foram gravados. */
export async function emitNotices(db: Db, notices: Notice[]): Promise<number> {
  if (notices.length === 0) return 0;

  const prefs = await db.select().from(notificationPreferences);
  const prefsMap = new Map<NotificationType, boolean>();
  for (const p of prefs) {
    prefsMap.set(p.type, p.enabled);
  }
  const isTypeEnabled = (t: NotificationType): boolean => prefsMap.get(t) ?? true;

  const seenFingerprints = new Set<string>();
  const eligible: Notice[] = [];
  for (const notice of notices) {
    if (!isTypeEnabled(notice.type)) continue;
    if (seenFingerprints.has(notice.fingerprint)) continue;
    seenFingerprints.add(notice.fingerprint);
    eligible.push(notice);
  }

  if (eligible.length === 0) return 0;

  const inserted = await db
    .insert(notifications)
    .values(
      eligible.map((n) => ({
        type: n.type,
        title: n.title,
        message: n.message,
        actionUrl: n.actionUrl,
        entityType: n.entityType,
        entityId: n.entityId,
        channel: 'in_app' as const,
        fingerprint: n.fingerprint,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: notifications.id });

  return inserted.length;
}
