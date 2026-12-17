# Modelo de ameaças — pix-mock

> Há dinheiro — mesmo simulado — e segredo de webhook neste projeto. Este
> documento lista os ativos, os atacantes, os vetores e os controles. Ele é
> parte do padrão de nascimento do projeto e deve ser revisado a cada
> mudança de escopo.

## Ativos

| Ativo | Por que importa |
|---|---|
| Chave de API (`X-Api-Key`) | Quem a tem cria cobranças, simula pagamentos/estornos e lê todas as cobranças e eventos do mock. |
| Segredo de webhook (`PIX_MOCK_WEBHOOK_SECRET`) | Quem o tem forja webhooks "do mock" — o receptor não consegue distinguir um webhook real de um forjado. |
| URLs de webhook + descrições | Revelam para onde o dev aponta integrações e o que ele testa (ex.: nomes de pedidos/clientes). |
| Banco SQLite (`pix-mock.db`) | Contém tudo acima + o histórico de eventos e a DLQ. |
| BR Code / QR gerado | Não é dinheiro real, mas um QR adulterado poderia levar alguém a pagar a chave errada — por isso o README repete que é simulação. |

## Atacantes e vetores

| Atacante / vetor | Cenário | Controles |
|---|---|---|
| Curioso na mesma rede | O mock roda em `0.0.0.0:3000` sem TLS; alguém na rede lê a chave no tráfego ou chama a API. | Uso pretendido é `localhost`; o README orienta não expor. Em exposição, usar proxy com TLS + autenticação. |
| Vazamento de segredo no repo | Chave ou segredo commitado por acidente. | `.env.example` com chaves vazias; `.env` no `.gitignore`; Gitleaks com varredura de **histórico completo** no CI (bloqueante); segredo nunca vai para log. |
| Chave fraca / adivinhável | Chave fixada manualmente como `123456`. | Chave/segredo fixados manualmente precisam ter ao menos 16 caracteres (imposto no boot). Quando não fixados, a chave é `randomBytes(24)` (192 bits) e o segredo `randomBytes(32)` (256 bits). |
| SSRF via `webhook_url` | O dev (ou quem tem a chave) cadastra uma URL interna (`http://169.254.169.254/...`) e o mock faz POST nela. | **Bloqueio estreito (2026-12-06, ampliado 11/12/2026):** `169.254.0.0/16` (metadata/link-local) e `0.0.0.0/8` são rejeitados na validação do schema E no dispatcher (defesa em profundidade; formas decimais/hex e IPv6 mapeado são normalizadas antes do teste). Desde 11/12/2026: redirects seguidos manualmente com revalidação de cada destino (máx. 3 saltos) e checagem de DNS a cada salto (hostname que resolve para faixa bloqueada morre; falha de DNS = NÃO busca (fail-closed desde 16/12/2026, retentável)). `localhost` e RFC1918 continuam permitidos por desenho — o mock existe para POSTar em receivers locais do dev. O controle principal continua sendo a chave (não exponha o mock) e o timeout de 5s por tentativa. Não usar o mock com dados de produção. |
| Webhook forjado | Atacante sem o segredo envia um POST falso ao receptor fingindo ser o mock. | HMAC-SHA256 do corpo com o segredo; o README traz exemplo de verificação no receptor. Assinatura errada = descartar. |
| Replay de webhook | Atacante reenvia um webhook antigo válido. | Mitigação parcial na v1: o payload inclui `charge_id`, `status` e `created_at`; o receptor deve tratar eventos como idempotentes por `(charge_id, event)`. Timestamp/nonce anti-replay é item de v2. |
| Injeção de SQL | Entrada maliciosa em `description`, `id` etc. | **Prepared statements em tudo** (`better-sqlite3`); nenhuma concatenação de SQL. Validação Zod antes de qualquer uso. |
| Abuso de recurso (DoS local) | Criação de cobranças em massa ou webhooks para URL lenta travando o mock. | Rate limit geral (300 req/min por chave em `/v1/*`) + `POST /v1/charges` (60/min por chave, configurável); 429 com `Retry-After`; timeout de 5s por tentativa de webhook; entrega assíncrona (nunca bloqueia a API); limite de 100 itens por listagem. |
| XSS no painel | Descrição de cobrança com HTML/JS renderizada no painel. | O painel renderiza só com DOM + `textContent` (sem `innerHTML` em nenhum caminho, desde 16/12/2026); a chave vive só em memória (nunca `localStorage`/`sessionStorage`) e o campo é `type=password`. |
| Log com dado sensível | Corpo de webhook ou chave em log. | Logs só com metadados (método, rota, status, erro sem corpo). O corpo do webhook nunca é logado. |
| Dependência vulnerável | Lib com CVE (ex.: `qrcode`, `fastify`). | Dependabot (npm + Actions + Docker), `npm audit` e Trivy (imagem) no CI. |

## Gaps aceitos (registrados, não esquecidos)

1. **Sem anti-replay no webhook** — receptor deve ser idempotente.
2. **Sem TLS nativo** — o mock não termina TLS; use proxy reverso se expor.
3. **Chave única global** — sem escopos por cliente (v2).

## Correções — passada 3/4, 11/12/2026 (A21)

- **SSRF por redirect — CORRIGIDO:** o `fetch` do dispatcher seguia redirects por padrão; um receiver público que respondesse `302 → http://169.254.169.254/...` alcançaria o metadata sem passar pela checagem literal. Agora `redirect: "manual"` + loop com no máximo 3 saltos, cada destino revalidado por `isBlockedWebhookUrl` antes do POST (teste: redirect para metadata vai para a DLQ sem nenhum fetch no destino; redirect válido é seguido e entrega).
- **SSRF por DNS rebinding — CORRIGIDO:** hostname que resolvesse para 169.254.169.254 (ou `::ffff:169.254.169.254`) no momento da entrega desviava a checagem literal. Agora `webhookHostResolvesToBlocked()` resolve o hostname a cada salto e bloqueia quando qualquer endereço cai nas faixas proibidas. Falha/timeout/vazio de DNS = fail-closed (16/12/2026): não busca e trata como falha retentável — DNS instável não vira passe livre para rebinding. Residual TOCTOU nomeado: o fetch resolve de novo; fixar IP quebraria SNI/certificado, então a defesa é fail-closed + revalidação por salto + allowlist/modo estrito (`PIX_MOCK_WEBHOOK_ALLOWLIST`, `PIX_MOCK_WEBHOOK_STRICT_SSRF=1`). Também desde 16/12/2026: credencial embutida, hostnames de metadata, CGNAT/multicast/TEST-NET/reservados e downgrade https→http em redirect são bloqueados; corpo da resposta é cancelado e há teto total de 12s por tentativa.
- **Residual:** TOCTOU de DNS entre a checagem e a conexão (um DNS que muda a resposta nesse intervalo) — aceito: exige controle do DNS do receiver, e o mock é ferramenta local do desenvolvedor com chave de API como controle principal.

## Fora de escopo (não-ameaças para a v1)

- O mock não guarda dado pessoal de verdade (LGPD): descrições são texto
  livre do dev; não colete CPF, e-mail ou dado pessoal nas descrições.
- O mock não processa dinheiro real: nenhum controle de PCI/financeiro se
  aplica, mas o código trata valores em centavos inteiros para não criar o
  hábito errado.

## Camadas adicionais (2026-12-06 — além da baseline)

Implementadas nesta data; cada item tem teste automatizado ou evidência em
`tests/api.test.ts`:

- **Rate limiting geral**: `src/rateLimit.ts` + `src/server.ts` — 300 req/min
  por chave (ou IP sem chave) em tudo sob `/v1/*`, além do limite próprio do
  `POST /v1/charges` (60/min por chave, configurável por
  `PIX_MOCK_RATE_LIMIT_MAX`/`PIX_MOCK_RATE_LIMIT_WINDOW_MS`); 429 com header
  `Retry-After`. `/v1/health` isento (healthcheck do Docker). O limite é
  verificado antes da autenticação (limita até o flood sem chave). Limitador
  em memória (1 instância); em deploy multi-instância, trocar por limitador
  distribuído.
- **Security headers**: `src/securityHeaders.ts` (equivalente manual ao
  Helmet, sem nova dependência) — CSP restritiva (`default-src 'self'`,
  `frame-ancestors 'none'`, `object-src 'none'`; `style-src 'self'` sem `'unsafe-inline'` — painel com folha externa `styles.css` de design tokens),
  HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`. Verificado com `curl -I` no servidor local
  (headers em `/health` e em `/panel/`).
- **CORS**: nenhum plugin de CORS registrado — o painel é servido pelo
  próprio servidor (same-origin); nenhuma origem cruzada é aceita. Restritivo
  por ausência, por decisão.
- **Validação de entrada**: `amount_cents` de simulate-pay/refund agora tem
  o mesmo teto da criação (`99_999_999_999`); `id` da cobrança limitado a 64
  caracteres. O restante já usava Zod em tudo (body, query, params). Webhook
  de saída assinado com HMAC-SHA256 (`X-Pix-Mock-Signature`) — sem mudança.
  `webhook_url` com `http://` continua permitido por desenho (o mock existe
  para POSTar em URLs que o dev escolhe, incluindo `localhost`), mas
  `169.254.0.0/16` e `0.0.0.0/8` são bloqueados (schema + dispatcher) —
  ver a linha SSRF na tabela acima.
- **Timeout e limite de payload**: `bodyLimit` 256 KiB, `connectionTimeout`
  e `requestTimeout` de 30 s no Fastify.
- **Logs sem dado sensível**: revisado — sem mudança: só metadados; o corpo
  do webhook nunca é logado. A chave gerada no boot é gravada em
  `data/api-key.txt` (0600) — nunca vai para o log (só quando não fixada
  por env; fixe `PIX_MOCK_API_KEY`).
- **Dependabot**: cobre npm, GitHub Actions e Docker.
- **CodeQL security-extended**: job `CodeQL (security-extended)` no CI, além
  do Semgrep. **Dependency review**: job no CI (só em PR, falha em HIGH+).
- **Branch protection**: `main` exige status checks do CI (sem exigir PR) (verificado
  via API; pushes via API do mantenedor continuam funcionando).
- **Força bruta**: N/A — não há login; a autenticação é por chave de API
  (`X-Api-Key`) e o rate limit por chave cobre o abuso.

## Rotação de segredos

Nenhum segredo está hardcoded; todos vivem em variáveis de ambiente
(ver `.env.example`). Para rotacionar:

| Segredo | Como rotacionar |
|---|---|
| `PIX_MOCK_API_KEY` | Troque no `.env` e reinicie. A chave antiga deixa de valer imediatamente (a comparação é contra o valor em memória). Atualize todos os clientes do mock. |
| `PIX_MOCK_WEBHOOK_SECRET` | Troque no `.env` **e** no receptor do webhook (os dois lados precisam do mesmo valor) e reinicie. |

Se um segredo vazar: rotacione imediatamente, revogue o antigo e registre o
incidente (data, escopo, ação) — nunca apenas "troque e esqueça".

## Cadeia de suprimentos (A17–A19, A25)

- **Actions fixadas por SHA** (A17): todo `uses:` do CI usa SHA de commit, não
  tag móvel — uma tag pode ser reescrita, o SHA não. O Dependabot
  (github-actions) propõe a atualização quando sai versão nova.
- **Scorecard** (A18): workflow `.github/workflows/scorecard.yml` (OSSF,
  semanal às segundas 06:00 UTC + sob demanda), publica o resultado no code
  scanning. Não bloqueia nada — é medição.
- **SARIF + CodeQL estendido** (A19): Semgrep (bloqueante) envia SARIF com
  `upload-sarif@v4`; CodeQL com `queries: security-extended`.
- **SBOM** (A25): o CI gera um SBOM CycloneDX (`sbom.cdx.json`) a cada run e
  o publica como artefato do workflow.
- **Permissões mínimas do CI** (A23): topo `contents: read`; só o job do
  Semgrep tem `security-events: write` (e o job que publica o SBOM tem
  `actions: write`).

## Plano de resposta a incidente (A26)

Se algo der errado (segredo vazado, acesso indevido, dado exposto, serviço
fora do ar por causa de ataque):

1. **Quem**: o mantenedor (Manoel Victor Duarte — victorduarterabelo@gmail.com)
   é o responsável pela resposta; não há equipe de plantão.
2. **Conter**: parar o mock, rotacionar `PIX_MOCK_API_KEY` e `PIX_MOCK_WEBHOOK_SECRET`, e atualizar os clientes do mock.
3. **Prazo**: contenção em até 24h após a detecção; correção definitiva na
   próxima release (ou imediatamente, se o risco for crítico).
4. **Comunicar**: mock local, sem dado real e sem cliente externo: não há quem avisar; registre o incidente neste THREAT-MODEL.
5. **Registrar**: anotar data, escopo, causa raiz e ação tomada neste
   THREAT-MODEL — nunca apenas "trocar e esquecer".

## Monitoramento (A28)

Sem monitoramento externo: o serviço é auto-hospedado em localhost, sem URL
pública para monitorar. O que existe: endpoint `/health`, logs do servidor e o alerta de saúde do CI.. Alerta externo (UptimeRobot
ou similar) só faz sentido se o serviço ganhar URL pública — decisão futura
do mantenedor.

## Backup e restauração (B12)

O banco é um arquivo SQLite local (`./data/pix-mock.db`). Backup diário no
host (cópia consistente com o banco em uso):

```bash
sqlite3 ./data/pix-mock.db ".backup 'backup-pix-mock-$(date +%F).db'"
```

Teste de restore mensal: abrir a cópia com `sqlite3`, rodar
`PRAGMA integrity_check` e contar as cobranças. Os dados do mock são
descartáveis por desenho (o backup existe para não perder o histórico de
testes).

## Resiliência (A22)

Sem `Idempotency-Key` no `POST /v1/charges` — aceito por desenho: é um
mock, sem dinheiro real; o replay cria outra cobrança simulada. As
transições de estado têm guarda (409 se o status não permite a transição) e
o webhook de saída é idempotente (só tenta se o status for `pending`).

## Correção — baseline v2.3 (2026-12-07)

- **A32 (Node 20 → 22):** CI (`node-version: 22`) e `engines` (`>=22.12`
  em `package.json` + lockfile); `Dockerfile` com `node:22-bookworm-slim`
  fixado por digest (`sha256:d20a7b8b…`, verificado no Docker Hub em
  07/12/2026). Mantido o `bookworm-slim` (não o `alpine`): o build stage
  usa `apt-get` e compila o `better-sqlite3` nativo.
- **A34 (`actions.lock`):** lockfile gerado + job `lockfile` no CI
  (`gh actions-lock --verify`); `zizmor` 1.33.1 no CI (job `zizmor`,
  action `zizmorcore/zizmor-action` v0.9.2 fixada por SHA) e local — 0
  achados após as correções (`persist-credentials: false` em todos os
  checkouts; cooldown de 7 dias no Dependabot).
- **A21 (teste adversário):** suíte em `tests/adversarial.test.ts` (61
  vetores) + `docs/TESTE-ADVERSARIO.md`, executada localmente. Achados
  corrigidos na mesma passada: rate limit burlável por rotação de chave
  (agora indexado pelo IP) e erro `internal_error` no JSON inválido
  (agora `validation_error` 400) — ver o documento.
- **A26 (plano de incidente):** `docs/INCIDENT-RESPONSE.md` criado.
- **A25 (SBOM):** já presente — o job `docker` do CI gera SBOM CycloneDX
  com Trivy e publica o artefato `sbom-pix-mock`; verificado, sem job
  duplicado.
- **PinnedDeps:** imagens Docker fixadas por digest (acima); todas as
  Actions fixadas por SHA (A17); `pipx install semgrep==1.188.0` sem
  hash — o Scorecard conta como não fixado (mesma situação do
  preco-certo: melhoria futura, ver o relatório).
- **Dependabot:** ignorado o major do `eslint` (≥ 10) em
  `.github/dependabot.yml` — o `@typescript-eslint` 8.x não suporta o
  ESLint 10 (o PR #5 do Dependabot quebrava o Lint); revisitar quando
  sair o `@typescript-eslint` compatível.
- **Testes:** 77 → 138 (61 vetores adversários novos).

## Canary token (A49)

- **Status: PLANTADA 11/12/2026.** URL: https://canarytokens.com/about/tags/images/u0o9ndbdvb1vshdtqsf9eqqmo/payments.js — alerta para victorduarterabelo@gmail.com (tipo URL, nunca credencial).
- **Como foi plantada:** token do tipo URL gerado em canarytokens.org em 11/12/2026, com o memo `pix-mock-readme`; URL colada no README (seção Segurança) e registrada aqui.
- **Gatilho de revisita:** se o alerta não chegar num teste de disparo, revisar o token no canarytokens.org.
- **NUNCA plantar canary do tipo credencial** (chave falsa): ela tripularia o A1 (Gitleaks) e enfraqueceria a detecção de segredos reais.
