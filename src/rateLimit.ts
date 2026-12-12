/**
 * Rate limiting em memória (janela fixa por chave).
 *
 * Sem dependência externa: o limite é por processo (1 instância por
 * instalação, conforme o modelo do projeto). Em deploy multi-instância,
 * trocar por um limitador distribuído (ex.: Redis) — ver THREAT-MODEL.
 *
 * `check()` retorna 0 quando a requisição é permitida, ou o número de
 * segundos até a janela reabrir (para o header `Retry-After`) quando
 * o limite foi atingido.
 */
export class RateLimiter {
  private hits = new Map<string, { count: number; windowStart: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  check(key: string, now = Date.now()): number {
    // Evicção: janelas vencidas saem do mapa (IPs rotativos não vazam memória).
    if (this.hits.size > 10_000) {
      for (const [k, v] of this.hits) {
        if (now - v.windowStart >= this.windowMs) this.hits.delete(k);
      }
    }
    const entry = this.hits.get(key);
    if (!entry || now - entry.windowStart >= this.windowMs) {
      this.hits.set(key, { count: 1, windowStart: now });
      return 0;
    }
    entry.count += 1;
    if (entry.count <= this.max) return 0;
    return Math.max(1, Math.ceil((entry.windowStart + this.windowMs - now) / 1000));
  }
}
