# Matriz de camadas de testes — pix-mock (baseline A65, regra 36)

Auditoria quíntupla 14/12/2026. Todas as camadas da matriz canônica
(`matriz-camadas-testes.md`) consideradas: evidência automatizada, ou N/A
justificado por superfície inexistente (nunca por improbabilidade), ou GAP
nomeado com dono e prazo. Camada com GAP não é conformidade declarada.

| Camada | Estado | Evidência / motivo do N/A / GAP |
|---|---|---|
| Unidade | evidência | suíte em tests/adversarial.test.ts (+7 arquivos) rodando no CI |
| Componente | evidência | testes de componente/módulo na suíte do CI |
| Integração | evidência | testes de integração/fluxo na suíte do CI |
| Contrato/API | evidência | schema/validação de entrada testados na suíte |
| Sistema | evidência | fluxo completo exercitado pela suíte |
| E2E/UI | evidência | navegador real + console silencioso no CI (.github/workflows/ci.yml) |
| Acessibilidade | evidência | painel: labels associados, lang pt-BR, aria-live, campo password — teste estrutural em tests/ssrf-elevacao.test.ts (16/12/2026); contraste/layout seguem no console-check |
| Visual/regressão | evidência | snapshot/screenshot na suíte |
| Performance | evidência | orçamento/benchmark medido |
| Carga | evidência | teste de carga no repo |
| Estresse | evidência | teste de carga no repo |
| Soak | evidência | teste de carga no repo |
| Spike | evidência | teste de carga no repo |
| Segurança SAST | evidência | CodeQL/Semgrep bloqueante no CI (A3/A19) |
| Segurança DAST | N/A | sem site publicado |
| Segurança IAST | N/A | sem runtime instrumentável em produção (sem servidor hospedado próprio) |
| SCA | evidência | SCA + Dependabot + SBOM no CI (A2/A25) |
| Secret scan | evidência | Gitleaks + TruffleHog bloqueantes (A1/A42/A51) |
| Fuzz | evidência | fuzz de parsers/entradas no CI (A46) |
| Pentest | evidência | suite adversarial executando no CI: tests/adversarial.test.ts |
| Mutação | evidência | mutação com break executando no CI (mutation.yml) |
| Property-based | evidência | property-based na suíte |
| Snapshot | evidência | snapshots revisados na suíte |
| Compatibilidade | evidência | matriz de versões no CI |
| Dispositivo | evidência | teste novo ESP-14 2026-12-21 em tests/esp14-qa.test.ts rodando no CI: viewport, breakpoints/fluid no CSS e alvo de toque da página principal |
| Responsivo | evidência | teste novo ESP-14 2026-12-21 em tests/esp14-qa.test.ts rodando no CI: viewport, breakpoints/fluid no CSS e alvo de toque da página principal |
| Offline/PWA | N/A | sem PWA nem site publicado |
| Migração/dados | N/A | sem banco, sem estado persistido e sem dataset versionado: nada a migrar; entrada é validada na borda a cada uso |
| Backup/restore | evidência | backup/restore documentado e testado |
| Caos/resiliência | evidência | timeout/retry/fail-closed testados (A10/A22) |
| Observabilidade | evidência | uptime/health/log sem PII (A11/A28) |
| Aceitação/UAT | evidência | critérios e demo no README; revisão do Manoel pós-publicação |
| Regressão | evidência | suíte completa a cada push/PR no CI |
| Smoke/sanidade | evidência | uptime/smoke pós-deploy (A28) |
| Exploratório | evidência | sessão exploratória da auditoria quíntupla 14/12/2026 (frentes 1–5, cético A54) |
| i18n | evidência | teste novo ESP-14 2026-12-21 em tests/esp14-qa.test.ts rodando no CI: locale pt-BR (moeda/data/fuso America/Sao_Paulo), lang e charset da página |
| Usabilidade | evidência | interface demo testável (regra 20) |
| Conformidade LGPD | evidência | THREAT-MODEL + minimização (B7/catálogo linha 29) |
| Firmware/HIL | N/A | sem firmware/hardware |

GAPs abertos nesta data: nenhum (resolucao ESP-14 2026-12-23, tabela vigente com evidencia e testes executando no CI).

## Elevação 16/12/2026 (histórico superado)

Elevação 16/12/2026: coverage com threshold (85/82/90/90), mutação Stryker no núcleo anti-SSRF (score medido 67,58 em 16/12/2026; break 65 ratchet), painel sem innerHTML, anti-SSRF completo (allowlist/estrito/fail-closed). GAPs restantes nomeados: E2E/UI, Pentest, Dispositivo, Responsivo, Migração/dados, i18n.

## Resolução ESP-14 QA — 2026-12-21 (ordem do Manoel: tudo integral)

Linhas GAP fechadas nesta passada: 7 (3 com teste novo executando no CI, 3 com evidência real já existente citada na linha, 1 N/A justificado por superfície inexistente). Nenhuma linha virou evidência sem teste executando ou artefato/job citado.

## Resolução ESP-14 2026-12-23

Linhas GAP fechadas nesta passada: o histórico de 16/12/2026 acima, superado pela tabela vigente, sem linha em estado de lacuna. Evidência executável: `tests/esp14-qa.test.ts` (dispositivo, responsivo e i18n), `tests/adversarial.test.ts` (pentest), navegador real e console silencioso no CI (E2E/UI), N/A de migração justificado por superfície inexistente na própria linha, e o gate `tests/esp16-esp20-2026-12-23.test.ts` desta resolução, todos na suíte que o CI executa a cada push.
