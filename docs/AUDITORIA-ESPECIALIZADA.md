# Auditoria especializada — pix-mock

Data: 17/12/2026. HEAD auditado: `698a4446c5c1bd55b710cca905cfbb06e3d8f8e9`.
Método: captura Playwright desktop 1440/tablet 768/mobile 390 olhada com
rubrica (sobreposição, fora de card, corte, overflow, colisão de rótulo,
vazio/carregando preso, data fora de pt-BR), percurso exercido, axe-core
WCAG 2.1 AA injetado, folha de contato comparativa do lote e assinatura de
layout (semelhança máxima do lote 0,143, abaixo do limiar 0,80).
Evidência fora do repositório: `hidden_files/auditoria-especializada-2026-12-17-0530/evidencia/pix-mock/`
(antes/depois nos três tamanhos) e folha de contato do lote.
Defeitos encontrados e corrigidos nesta passada: sem X-Api-Key a tabela ficava presa em Carregando… — estado inicial e de erro agora orientam informar a chave, regressão em tests/auditoria-especializada.test.ts.
InnerHTML auditado por grep e leitura: nenhuma ocorrência insegura.

| Auditor | Veredito | Evidência |
|---|---|---|
| AUD-01 | PASSA | arquétipo terminal escuro operacional de cobrança Pix com DLQ; folha de contato olhada, semelhança máxima 0,143 < 0,80, diferença não é só paleta |
| AUD-02 | PASSA | screenshots desktop/tablet/mobile olhados antes e depois, overflowX 0 nos três, sem sobreposição/corte/fora de card após correções |
| AUD-03 | PASSA | percurso exercido: Criar cobrança sem chave exibe orientação, foco Tab no campo da chave, estados vazio de eventos/DLQ conferidos; estados vazio/erro conferidos |
| AUD-04 | PASSA | axe WCAG 2.1 AA: 0 violações; peso do painel 12,4 KB |
| AUD-05 | PASSA | console zero no uso real após correções, innerHTML inseguro 0, suíte 195 antes → 196 depois (vitest) |
| AUD-06 | PASSA | auth por X-Api-Key, SSRF testado (tests/ssrf*.test.ts), validação zod, determinismo de cenários |
| AUD-07 | PASSA | criar cobrança→BR Code→simular pagamento/estorno→webhook/DLQ na suíte api/webhook/determinism |
| AUD-08 | PASSA | referência→decisão→evidência: docs/architecture.md BR Code EMV+QR/webhook assinado retry+DLQ → painel operacional; README mock sem PSP → aviso nenhum Pix real; suíte SSRF → webhook só destino válido |
| AUD-09 | NÃO PASSA | aguardando cético independente (outro agente re-audita do zero; sem autoaprovação) |

## AUD-09 — cético independente (17/12/2026)

Independência: agente diferente do auditor/construtor do lote; fonte viva
conferida antes da leitura dos vereditos AUD-01..08 (tarball do HEAD remoto,
captura própria, suíte própria), folha de contato desktop+mobile olhada
procurando gêmeo/arquétipo repetido não apontado.
Evidência: `hidden_files/auditoria-especializada-2026-12-17-0530/evidencia/cetico-c/`.
Tentativas de refutação: (1) AUD-01 terminal escuro operacional com DLQ é
arquétipo próprio na folha de contato — não prospera. (2) AUD-02/05 captura
própria do servidor real (/panel/) desktop/tablet/mobile: overflowX 0,
console zero (o 404 de /panel/app.js na captura estática é prefixo do
servidor real, não defeito). (3) AUD-04 axe próprio desktop+mobile:
0 violações. (4) AUD-06 SSRF conferido no código (metadata/link-local/
CGNAT/privados bloqueados, DNS com timeout) e suíte própria vitest
196/196; innerHTML inseguro 0 (só textContent); segredo hardcoded 0.
Nenhuma refutação prosperou.
| AUD-09 | PASSA | cético independente: captura/suíte/axe próprios verdes, folha de contato sem gêmeo não apontado, nenhuma refutação prosperou |

## Fechamento 2026-12-17 — A107–A110 (matriz de cobertura e estudo)

Base: HEAD `{'branch': 'main', 'head': 'f4a06b4caeb304432efde0b9650ab40fcda5c311'}` relido antes do push de fechamento.

### Matriz de cobertura — contemplado × inserido agora

| Superfície | Contemplado (já existia, preservado) | Inserido agora |
|---|---|---|
| Estados UI | vazio/erro reais da interface | carregando real (skeleton `role=status`) exercitado no navegador |
| QA visual | elevação visual anterior | `scripts/qa-visual.mjs` no CI: axe critical/serious, console zero, overflow 0 e screenshot/baseline 1440/768/390 |
| Código limpo A107 | lint/format existentes | typecheck real no CI, sem monolito >800, TODO órfão zero |
| Cobertura/estudo A108 | docs de design/auditoria | esta matriz + cadeia referência→decisão→evidência |
| Antecipatórios A109 | suíte unitária/integração | metamórfico round-trip BR Code, diferencial de adulteração/CRC |
| Especialistas A110 | auditores AUD-01–09 | `docs/ESPECIALISTAS.md` ESP-01–21 |

### Cadeia referência → decisão → evidência

- Referência: arsenal de referências (design-resources-for-developers,
  awesome-design-systems, a11yproject), WCAG 2.1 AA e baseline A95/A107–A110.
- Decisão: preservar identidade (grafite/roxo/verde Pix, painel de cobranças) e funcionalidade; corrigir
  contraste/overflow/label-in-name encontrados pelo axe; estados reais
  testados; nada de camada cosmética parametrizada.
- Evidência: baselines `tests/visual-baselines/{desktop,tablet,mobile}.png`
  olhadas nos 3 viewports, `qa-visual` verde local e no CI do HEAD de
  fechamento, suíte do repo e reauditoria mecânica (110 classes).

### Arsenal 2026-12-17 (29 referências, 345→374) — referência → decisão → evidência

Referências pertinentes a toda interface do grupo: style-dictionary/style-dictionary e terrazzoapp/terrazzo (token como fonte única/contrato DTCG — decisão: tokens CSS próprios já são a fonte, sem build novo sem ganho medido), ubuwaits/beautiful-web-type (tipografia com prova visual nos baselines), mocasus/unprompted (arquétipo nomeado + anti-slop: arquétipo do domínio conferido na folha de contato), frankxai/awesome-motion-design-agent-skills (motion só com QA; prefers-reduced-motion respeitado), darkroomengineering/satus (estudar estrutura, nunca copiar identidade). Watchlist edge-ai-for-beginners e Qwen-SVG sem licença NÃO são referência aprovada e não foram usados.

Específico deste repo: financeiro simulado: eventsourcing avaliado para eventos/webhooks; grype candidato ao artefato; lightweight-charts N/A sem série densa.

Evidência: baselines 1440/768/390 olhadas, folha de contato do grupo (desktop+mobile) sem padrão repetido, qa-visual/axe/console-zero no CI e suíte do repo.
