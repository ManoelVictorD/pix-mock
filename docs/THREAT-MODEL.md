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
| Chave fraca / adivinhável | Chave fixada manualmente como `123456`. | Quando não fixada, a chave é `randomBytes(24)` (192 bits) e o segredo `randomBytes(32)` (256 bits). |
| SSRF via `webhook_url` | O dev (ou quem tem a chave) cadastra uma URL interna (`http://169.254.169.254/...`) e o mock faz POST nela. | **Risco aceito e documentado:** o mock existe para POSTar em URLs que o dev escolhe, incluindo `localhost` — é o uso pretendido. Quem tem a chave de API já pode apontar o webhook para onde quiser; o controle é a chave (não exponha o mock) e o timeout de 5s por tentativa. Não usar o mock com dados de produção. |
| Webhook forjado | Atacante sem o segredo envia um POST falso ao receptor fingindo ser o mock. | HMAC-SHA256 do corpo com o segredo; o README traz exemplo de verificação no receptor. Assinatura errada = descartar. |
| Replay de webhook | Atacante reenvia um webhook antigo válido. | Mitigação parcial na v1: o payload inclui `charge_id`, `status` e `created_at`; o receptor deve tratar eventos como idempotentes por `(charge_id, event)`. Timestamp/nonce anti-replay é item de v2. |
| Injeção de SQL | Entrada maliciosa em `description`, `id` etc. | **Prepared statements em tudo** (`better-sqlite3`); nenhuma concatenação de SQL. Validação Zod antes de qualquer uso. |
| Abuso de recurso (DoS local) | Criação de cobranças em massa ou webhooks para URL lenta travando o mock. | Rate limit geral (300 req/min por chave em `/v1/*`) + `POST /v1/charges` (60/min por chave, configurável); 429 com `Retry-After`; timeout de 5s por tentativa de webhook; entrega assíncrona (nunca bloqueia a API); limite de 100 itens por listagem. |
| XSS no painel | Descrição de cobrança com HTML/JS renderizada no painel. | O painel escapa todo valor vindo da API (`esc()` em `src/panel/app.js`) antes de entrar no `innerHTML`; ids e BR Codes são gerados pelo servidor com alfabeto restrito. |
| Log com dado sensível | Corpo de webhook ou chave em log. | Logs só com metadados (método, rota, status, erro sem corpo). O corpo do webhook nunca é logado. |
| Dependência vulnerável | Lib com CVE (ex.: `qrcode`, `fastify`). | Dependabot (npm + Actions + Docker), `npm audit` e Trivy (imagem) no CI. |

## Gaps aceitos (registrados, não esquecidos)

1. **Sem anti-replay no webhook** — receptor deve ser idempotente.
2. **Sem TLS nativo** — o mock não termina TLS; use proxy reverso se expor.
3. **Chave única global** — sem escopos por cliente (v2).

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
  `frame-ancestors 'none'`, `object-src 'none'`; `style-src` permite
  `'unsafe-inline'` só porque o painel tem `<style>` inline),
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
  para POSTar em URLs que o dev escolhe, incluindo `localhost` — risco SSRF
  já aceito e documentado na tabela acima).
- **Timeout e limite de payload**: `bodyLimit` 256 KiB, `connectionTimeout`
  e `requestTimeout` de 30 s no Fastify.
- **Logs sem dado sensível**: revisado — sem mudança: só metadados; o corpo
  do webhook nunca é logado. A chave gerada no boot é impressa UMA vez no
  log por desenho (só quando não fixada por env; fixe `PIX_MOCK_API_KEY`).
- **Dependabot**: cobre npm, GitHub Actions e Docker.
- **CodeQL security-extended**: job `CodeQL (security-extended)` no CI, além
  do Semgrep. **Dependency review**: job no CI (só em PR, falha em HIGH+).
- **Branch protection**: `main` exige PR + status checks do CI (verificado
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
