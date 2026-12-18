# Changelog

## [Não publicado]

### Adicionado
- Elevações ESP-01–21 aplicadas (especialistas 2026-12-18): documentação de produto/arquitetura/privacidade/SLO/rollback, release fechada com SBOM e atestação, acessibilidade de teclado, lint/format reais e dependências vigiadas.

## 1.0.1 — 2026-12-16 (elevação)
- Anti-SSRF completo: esquema http/https, sem credencial embutida, hostnames de metadata, CGNAT/multicast/TEST-NET/reservados, DNS fail-closed por salto, redirect revalidado sem downgrade https→http, teto total de 12s, corpo da resposta cancelado, allowlist (`PIX_MOCK_WEBHOOK_ALLOWLIST`) e modo estrito (`PIX_MOCK_WEBHOOK_STRICT_SSRF=1`).
- Painel: chave só em memória, renderização só com DOM/textContent (sem `innerHTML`), campo de chave `type=password`.
- Testes: suíte adversarial de elevação, coverage com threshold, mutação Stryker no núcleo anti-SSRF.
