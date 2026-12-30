/**
 * O app instalado usa dados reais: só recebe a branch `main` sem alterações pendentes.
 * @param {{ branch: string, dirty: boolean, force: boolean }} state
 * @returns {string | null} motivo da recusa, ou null se pode publicar
 */
export function deployBlocker({ branch, dirty, force }) {
  if (force) return null;
  const hint = 'Para publicar mesmo assim: npm run local:deploy -- --forcar';
  if (branch !== 'main') {
    return `o código atual é ${branch ? `da branch ${branch}` : 'um commit sem branch'}, e o app instalado só recebe a main. ${hint}`;
  }
  if (dirty) return `há alterações não commitadas nesta pasta. ${hint}`;
  return null;
}
