import { defineConfig } from "vitest/config";

// Mutação roda só a suíte anti-SSRF (unidade + dispatcher), não a suíte
// inteira da API — senão cada mutante paga boot de app/SQLite.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/ssrf-elevacao.test.ts", "tests/ssrf.test.ts", "tests/auditoria-1212.test.ts"],
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
