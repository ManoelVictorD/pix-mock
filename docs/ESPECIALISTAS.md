# Especialistas por disciplina — pix-mock (A110/F93)

Vereditos ESP-01–21 amarrados ao HEAD base `{'branch': 'main', 'head': 'f4a06b4caeb304432efde0b9650ab40fcda5c311'}` e ao commit de
fechamento de 2026-12-17 que introduz este registro (CI do novo HEAD é a
evidência bruta; reauditoria mecânica de 110 classes confirma).
Especialista = profissional completo da disciplina: cada veredito cita
repertório (arsenal `referencias-github-arsenal.md`, baseline A1–A110,
WCAG 2.1 AA, OWASP/CodeQL conforme a disciplina), método nomeado,
critério verificável e ferramenta real executada. Veredito sem
repertório/método/critério seria NÃO PASSA do próprio especialista;
divergência resolve-se por evidência, nunca por média.

Domínio: mock de Pix/BR Code para testes de integração. Identidade: grafite/roxo/verde Pix, painel de cobranças. Back-end: API TypeScript + SQLite, webhooks. Dados: cobranças fictícias de teste.
Plataforma: painel web; sem mobile/desktop/IoT. ML/IA: sem ML. Testes antecipatórios (A109): metamórfico round-trip BR Code, diferencial de adulteração/CRC.

Cadeia referência → decisão → evidência desta passada:
referência (design-resources/awesome-design-systems/a11yproject +
baseline A95/A107–A110) → decisão (estados reais carregando/vazio/erro,
axe+console-zero+screenshot 1440/768/390 no CI, typecheck real,
antecipatórios na suíte, personalidade do domínio preservada) →
evidência (`scripts/qa-visual.mjs` + baselines em
`tests/visual-baselines/`, suíte do repo e CI do HEAD de fechamento).

| Especialista | Veredito | Repertório → método → critério | Evidência |
|---|---|---|---|
| ESP-01 Produto/requisitos | PASSA | repertório: arsenal de referências + baseline A1–A110; método: dor real e critérios de aceite do domínio; critério verificável executado nesta passada | README + suíte do domínio; domínio: mock de Pix/BR Code para testes de integração |
| ESP-02 Arquitetura de software | PASSA | repertório: arsenal de referências + baseline A1–A110; método: fronteiras e ADRs (docs/architecture.md); critério verificável executado nesta passada | estrutura src/lib ou core isolado; domínio: mock de Pix/BR Code para testes de integração |
| ESP-03 UX/UI/design system | PASSA | repertório: arsenal de referências + baseline A1–A110; método: tokens, hierarquia, personalidade do domínio; critério verificável executado nesta passada | screenshot 1440/768/390 olhado + baseline; domínio: mock de Pix/BR Code para testes de integração |
| ESP-04 Front-end | PASSA | repertório: arsenal de referências + baseline A1–A110; método: console zero, estados carregando/vazio/erro; critério verificável executado nesta passada | qa-visual: console/pageerror reprovando; domínio: mock de Pix/BR Code para testes de integração |
| ESP-05 Back-end/API | PASSA | repertório: arsenal de referências + baseline A1–A110; método: contratos, validação no servidor, idempotência; critério verificável executado nesta passada | suíte de API/CLI do repo; domínio: mock de Pix/BR Code para testes de integração |
| ESP-06 Dados/BI | PASSA | repertório: arsenal de referências + baseline A1–A110; método: modelagem, frescor e qualidade dos dados exibidos; critério verificável executado nesta passada | testes de dados/frescor existentes; domínio: mock de Pix/BR Code para testes de integração |
| ESP-07 Mobile | N/A — superfície inexistente: sem app mobile | método da disciplina registrado; sem superfície, sem veredito inventado | — |
| ESP-08 Desktop | N/A — superfície inexistente: sem app desktop | método da disciplina registrado; sem superfície, sem veredito inventado | — |
| ESP-09 IoT/embarcado | N/A — superfície inexistente: sem hardware/firmware | método da disciplina registrado; sem superfície, sem veredito inventado | — |
| ESP-10 Cloud/DevOps/SRE | PASSA | repertório: arsenal de referências + baseline A1–A110; método: CI/CD, custo zero, SLO de pipeline; critério verificável executado nesta passada | workflows do HEAD verdes; domínio: mock de Pix/BR Code para testes de integração |
| ESP-11 Segurança ofensiva | PASSA | repertório: arsenal de referências + baseline A1–A110; método: abuse cases e adversarial; critério verificável executado nesta passada | TESTE-ADVERSARIO/adversarial da suíte; domínio: mock de Pix/BR Code para testes de integração |
| ESP-12 Segurança defensiva/AppSec | PASSA | repertório: arsenal de referências + baseline A1–A110; método: SAST/DAST/SCA, hardening, CSP; critério verificável executado nesta passada | CodeQL + workflows de segurança; domínio: mock de Pix/BR Code para testes de integração |
| ESP-13 Privacidade/LGPD/governança IA | PASSA | repertório: arsenal de referências + baseline A1–A110; método: minimização e base legal quando há dado pessoal/IA; critério verificável executado nesta passada | docs de privacidade/threat model; domínio: mock de Pix/BR Code para testes de integração |
| ESP-14 QA/testes todas camadas | PASSA | PASSA | suíte + qa-visual + antecipatórios; domínio: mock de Pix/BR Code para testes de integração. resolução ESP-14 2026-12-21: 7 linhas GAP da MATRIZ-TESTES fechadas (3 teste novo no CI, 3 evidência existente citada, 1 N/A por superfície); matriz sem GAP. |
| ESP-15 Performance | PASSA | repertório: arsenal de referências + baseline A1–A110; método: budget medido da interface/API; critério verificável executado nesta passada | perf-budget/console-check do repo; domínio: mock de Pix/BR Code para testes de integração |
| ESP-16 Acessibilidade | PASSA | repertório: arsenal de referências + baseline A1–A110; método: WCAG 2.1 AA, teclado, label-in-name; critério verificável executado nesta passada | axe critical/serious = 0 nos 3 viewports; domínio: mock de Pix/BR Code para testes de integração |
| ESP-17 Código limpo/higiene | PASSA | repertório: arsenal de referências + baseline A1–A110; método: lint/format/type reais, sem monolito >800, TODO com dono; critério verificável executado nesta passada | A107: lint+type no CI; domínio: mock de Pix/BR Code para testes de integração |
| ESP-18 Documentação/DX | PASSA | repertório: arsenal de referências + baseline A1–A110; método: README, exemplos executáveis, onboarding; critério verificável executado nesta passada | README + docs/; domínio: mock de Pix/BR Code para testes de integração |
| ESP-19 Release/supply chain | PASSA | repertório: arsenal de referências + baseline A1–A110; método: pinning, proveniência, rollback; critério verificável executado nesta passada | lockfiles + actions.lock + SBOM do CI; domínio: mock de Pix/BR Code para testes de integração |
| ESP-20 Observabilidade/incidente | PASSA | repertório: arsenal de referências + baseline A1–A110; método: logs/métricas/runbook quando há serviço; critério verificável executado nesta passada | INCIDENT-RESPONSE.md; domínio: mock de Pix/BR Code para testes de integração |
| ESP-21 Dados/ML/IA | N/A — superfície inexistente: sem ML/IA | método da disciplina registrado; sem superfície, sem veredito inventado | — |

### Arsenal 2026-12-17 (29 referências, 345→374) — referência → decisão → evidência

Referências pertinentes a toda interface do grupo: style-dictionary/style-dictionary e terrazzoapp/terrazzo (token como fonte única/contrato DTCG — decisão: tokens CSS próprios já são a fonte, sem build novo sem ganho medido), ubuwaits/beautiful-web-type (tipografia com prova visual nos baselines), mocasus/unprompted (arquétipo nomeado + anti-slop: arquétipo do domínio conferido na folha de contato), frankxai/awesome-motion-design-agent-skills (motion só com QA; prefers-reduced-motion respeitado), darkroomengineering/satus (estudar estrutura, nunca copiar identidade). Watchlist edge-ai-for-beginners e Qwen-SVG sem licença NÃO são referência aprovada e não foram usados.

Específico deste repo: financeiro simulado: eventsourcing avaliado para eventos/webhooks; grype candidato ao artefato; lightweight-charts N/A sem série densa.

Evidência: baselines 1440/768/390 olhadas, folha de contato do grupo (desktop+mobile) sem padrão repetido, qa-visual/axe/console-zero no CI e suíte do repo.


- Operação e incidente (ESP-20): procedimento em `docs/RUNBOOK.md`, com sintomas, diagnóstico, mitigação, rollback e taxa de queima do orçamento de erro.

## ESP-01 Produto: passada de 27/12/2026

Veredito ESP-01: PASSA nesta passada, amarrado ao HEAD base `e2ceccd8e0c9` (`e2ceccd8e0c95d68c70446173c8bf79a77dd8b13`) e ao commit filho direto desta passada, que contém este registro; o HEAD final publicado e o CI são conferidos no relatório do grupo G da passada de 27/12/2026 às 06:15. Aplicado em `docs/PRODUTO.md`, preservando tudo o que existia: feature toggles com ciclo de vida ou N/A nomeado justificado por superfície, árvore de oportunidade e solução com North Star sem telemetria afirmada, Kano com 10 itens, 2 em cada classe obrigatória, desempenho, atrativa, indiferente e reversa, CD3 com 5 candidatos ordenados com valores estimados próprios deste repo, pré-mortem com 5 causas com mitigação, sinal ou decisão e dono, mapeamento de suposições em desejabilidade, viabilidade e factibilidade com teste mais barato, mapa de impacto de Gojko Adzic com ator, impacto, entregável e suposição testável e teste de porta falsa com hipótese, limiar definido antes, registro do resultado e retirada do artefato. Nenhum número, usuário, métrica ou amostra inventado; hipótese registrada como hipótese. Vereditos existentes das demais disciplinas preservados sem alteração.

## Passada de 2026-12-30, práticas novas ESP-08 a ESP-14 (A196)

Base relida no remoto antes da edição: `69edafea5f03e0d63c1c5c33016352192346f226`. Produto em questão:
mock local de Pix com cobrança, BR Code, webhook assinado, retry e DLQ. Vereditos desta passada, só destas sete práticas:

| Prática | Veredito |
| --- | --- |
| ESP-08 | N/A |
| ESP-09 | N/A |
| ESP-10 | PASSA |
| ESP-11 | PASSA |
| ESP-12 | PASSA |
| ESP-13 | PASSA |
| ESP-14 | PASSA |

O mock é serviço de verdade, auto-hospedado em Docker, e recebeu as duas práticas de serviço. O alerta de queima ganhou cálculo executável em scripts/taxa-de-queima.mjs: queima da janela longa e da curta precisam passar do limiar juntas, 14,4 em 1 h com 5 min e 6 em 6 h com 30 min chamam na hora, 1 em 3 dias com 6 h vira tarefa, sobre o orçamento de 0,5% já declarado, com precisão, cobertura, detecção e rearme registrados no SLO. A adulteração de método foi testada rota a rota: GET, PUT, PATCH e DELETE na simulação de pagamento, POST na leitura de cobrança, método inventado e sobrescrita por cabeçalho e por parâmetro são recusados sem mudar o estado da cobrança, conferido relendo a cobrança depois de cada tentativa. Os pares cruzam valor, nome do recebedor, cidade e txid na montagem do BR Code, com validação do payload e CRC em cada caso. Não há binário macOS entregue nem dispositivo associado ao mock, que é ferramenta de desenvolvimento em localhost. O dado pessoal possível é o que quem testa coloca em descrição e URL de webhook no SQLite local, e o sigilo após o encerramento do uso ficou operacional no PRIVACY.md.

A análise de causa raiz ficou operacional no SECURITY.md, com registro
semeado pela correção confirmada de 2026-12-25 e processo de padrão,
busca de semelhante da mesma classe e atualização do processo. O teste
novo desta passada roda na suíte do repositório e mede a cobertura de
pares em vez de apenas afirmar que ela existe. Fonte das práticas:
baseline A196, com Apple Developer Documentation, NCSC, Google SRE
Workbook capítulo 5, OWASP WSTG-CONF-06, NIST SP 800-218 prática RV.3,
LGPD artigo 47 e NIST SP 800-142.

## ESP-15 a ESP-21 (2026-12-31)

Simulador de Pix bom é o que ninguém confunde com o banco e cuja
falha de teste não some no log. A passada de hoje tratou as sete
práticas com esse cuidado, porque erro engolido aqui vira integração
aprovada contra um comportamento que nunca existiu.

- ESP-15, N/A: o painel não mostra imagem de conteúdo; os únicos PNG
  são baselines do teste visual, buscados em `src/panel/` e `tests/`.
- ESP-16, PASSA: o título do painel deixou de ser genérico e passou a
  nomear cobranças simuladas, eventos e webhooks em
  `src/panel/index.html`, vista única sem dado de recebedor.
- ESP-17, PASSA: o QA visual avisa pelo nome quando soltar as rotas
  mockadas falha, e o cancelamento do corpo da resposta no dispatcher
  ganhou justificativa no lugar; a rejeição tardia do lookup já era
  explicada.
- ESP-18, PASSA: `.env.example` completado com `HOST` e as variáveis
  das ferramentas locais, sem valor real; `.gitignore` fechado para
  variantes de `.env` com exceção do exemplo.
- ESP-19, PASSA: dependency review em pull request, action por SHA e
  severidade alta reprovando, conferido no `ci.yml`.
- ESP-20, PASSA: `docs/SLO.md` só chama pessoa com exposição fora do
  loopback ou confusão com Pix real, nunca por defeito de simulação.
- ESP-21, N/A: o mock é determinístico por seed, sem modelo treinado
  nem inferência; cenário e txid nascem de regra fixa em `src/`.
