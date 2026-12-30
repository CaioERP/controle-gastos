import type { Notice } from './emit';

export function syncErrorNotice(
  connection: { id: string; name: string },
  today: string,
): Notice {
  return {
    type: 'sync_error',
    title: `Falha ao atualizar ${connection.name}`,
    message: 'Não foi possível buscar os lançamentos. Abra Conexões para ver o motivo.',
    actionUrl: '/conexoes',
    entityType: 'connection',
    entityId: connection.id,
    fingerprint: `conn:${connection.id}:sync-error:${today}`,
  };
}
