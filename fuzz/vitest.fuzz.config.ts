import { defineConfig } from 'vitest/config';

// Configuração exclusiva do job de fuzz (A46): roda só os harnesses
// fuzz/fuzz-*.ts. O `npm test` padrão não pega esses arquivos (sem .test).
export default defineConfig({
  test: {
    include: ['fuzz/fuzz-*.ts'],
  },
});
