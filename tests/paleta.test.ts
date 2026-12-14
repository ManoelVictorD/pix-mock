/**
 * Regressão A69 / regra 19 (auditoria 14/12/2026): o painel do pix-mock
 * tem identidade própria — a paleta da Armadaine não pode voltar.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const PALETA_ARMADAINE = ['#0a1628', '#00d4b8', '#ffb020'];

describe('identidade própria do painel (regra 19)', () => {
  it('sem cores da paleta Armadaine no painel', () => {
    for (const arquivo of ['src/panel/index.html', 'src/panel/app.js']) {
      const conteudo = readFileSync(join(process.cwd(), arquivo), 'utf8').toLowerCase();
      for (const cor of PALETA_ARMADAINE) {
        expect(conteudo, `${arquivo} contém ${cor}`).not.toContain(cor);
      }
    }
  });
});
