import { describe, expect, it } from 'vitest';
import { deployBlocker } from '../scripts/local/deploy-guard.mjs';

describe('deployBlocker', () => {
  it('libera a main sem alterações', () => {
    expect(deployBlocker({ branch: 'main', dirty: false, force: false })).toBeNull();
  });

  it('recusa outra branch, commit sem branch e alteração não commitada', () => {
    expect(deployBlocker({ branch: 'm3/02-ci', dirty: false, force: false })).toMatch(/m3\/02-ci.*--forcar/);
    expect(deployBlocker({ branch: '', dirty: false, force: false })).toContain('sem branch');
    expect(deployBlocker({ branch: 'main', dirty: true, force: false })).toContain('não commitadas');
  });

  it('--forcar libera os casos recusados', () => {
    expect(deployBlocker({ branch: 'm3/02-ci', dirty: true, force: true })).toBeNull();
  });
});
