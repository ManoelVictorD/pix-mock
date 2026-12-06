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
  },
});
