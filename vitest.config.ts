import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
    testTimeout: 15000,
    hookTimeout: 15000,
    poolOptions: {
      // better-sqlite3 é nativo e não é thread-safe entre workers;
      // rodar os testes em série dentro de um único processo.
      forks: { singleFork: true },
    },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/panel/**"],
      reporter: ["text", "json-summary"],
      // Threshold travado abaixo do medido em 16/12/2026
      // (87/85/92/91) — régua que só sobe, nunca desce sem evidência.
      thresholds: { statements: 85, branches: 82, functions: 90, lines: 90 },
    },
  },
});
