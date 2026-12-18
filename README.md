# pix-mock

[![CI](https://github.com/ManoelVictorD/pix-mock/actions/workflows/ci.yml/badge.svg)](https://github.com/ManoelVictorD/pix-mock/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](LICENSE)

**Mock local de Pix: cobrança, BR Code, webhook assinado com retry e DLQ,
cenários determinísticos. Sem conta em PSP, sem dinheiro real.**

Testar Pix hoje exige conta em sandbox de PSP — cadastro, chaves, limites — ou
dinheiro real. O pix-mock resolve isso: um comando Docker e você cria
cobranças Pix, gera o BR Code (QR), simula pagamento/vencimento/estorno e
recebe webhooks assinados, tudo local e reproduzível.

> ⚠️ **Isto é um MOCK. Nenhum Pix real é processado aqui.** O QR gerado é um
> payload BR Code válido em formato, mas não corresponde a uma cobrança real
> em nenhum banco ou PSP. Pagamento real exige um PSP (Asaas, AbacatePay etc.).

## Rodar em 5 minutos

```bash
docker compose up
# o log mostra a X-Api-Key gerada neste boot (guarde-a)
```

Ou sem Docker (Node 20+):

```bash
npm install
npm start
# o log mostra a X-Api-Key gerada neste boot
```

Painel web: [http://localhost:3000/panel/](http://localhost:3000/panel/) —
cole a chave, crie cobranças, veja o QR e simule pagamento com 1 clique.
Contrato OpenAPI: [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json)
(snapshot versionado em [`openapi.json`](openapi.json), gerado a partir dos
esquemas Zod).

Para fixar a chave e o segredo (recomendado), copie `.env.example` para
`.env` e preencha `PIX_MOCK_API_KEY` e `PIX_MOCK_WEBHOOK_SECRET`.

## Exemplos curl

```bash
export API_KEY="sua-chave-gerada-no-boot"
export BASE="http://localhost:3000"

# 1. Criar cobrança de R$ 25,90
curl -s -X POST $BASE/v1/charges \
  -H "X-Api-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"amount_cents": 2590, "description": "Pedido #1234"}'
# -> {"id":"PM...","brcode":"00020126...","qr_png_url":"/v1/charges/PM.../qr.png",
#     "status":"pending","expires_at":"..."}

# 2. Ver o QR (PNG) — escaneie com o app do banco só para LER o payload
curl -s -o qr.png $BASE/v1/charges/PM.../qr.png -H "X-Api-Key: $API_KEY"

# 3. Simular pagamento
curl -s -X POST $BASE/v1/charges/PM.../simulate-pay \
  -H "X-Api-Key: $API_KEY" -H "Content-Type: application/json" -d '{}'

# 4. Simular estorno parcial de R$ 10,00
curl -s -X POST $BASE/v1/charges/PM.../simulate-refund \
  -H "X-Api-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"amount_cents": 1000, "reason": "cliente desistiu de parte"}'

# 5. Ver cobrança + eventos
curl -s $BASE/v1/charges/PM... -H "X-Api-Key: $API_KEY"

# 6. Listar cobranças pagas
curl -s "$BASE/v1/charges?status=paid" -H "X-Api-Key: $API_KEY"

# 7. Reenviar um webhook da DLQ
curl -s -X POST $BASE/v1/webhooks/retry/1 \
  -H "X-Api-Key: $API_KEY" -H "Content-Type: application/json" -d '{}'
```

## Webhook

Cadastre `webhook_url` ao criar a cobrança. A cada evento (`charge.created`,
`charge.paid`, `charge.refunded`, `charge.expired`) o mock faz um `POST`
assinado:

```
POST {webhook_url}
X-Pix-Mock-Signature: sha256=<hmac-sha256 do corpo>
X-Pix-Mock-Event: charge.paid
Content-Type: application/json

{"event":"charge.paid","charge_id":"PM...","amount_cents":2590,
 "paid_amount_cents":2590,"refunded_amount_cents":0,"status":"paid",
 "created_at":"..."}
```

Verifique a assinatura no receptor (o segredo é o `PIX_MOCK_WEBHOOK_SECRET`):

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verifica(segredo, corpo, assinatura) {
  const esperado = "sha256=" + createHmac("sha256", segredo).update(corpo).digest("hex");
  return timingSafeEqual(Buffer.from(esperado), Buffer.from(assinatura));
}
```

**Retry + DLQ:** resposta 2xx = entregue. Qualquer outro status, timeout
(5s) ou erro de rede agenda nova tentativa com backoff (1s, 5s, 25s). Após
esgotar as tentativas, a entrega vai para a DLQ (`GET /v1/dlq`) e pode ser
reenviada com `POST /v1/webhooks/retry/:id` ou pelo painel. A entrega é
assíncrona e nunca bloqueia a resposta da API.

## API (v1)

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/v1/charges` | Cria cobrança → BR Code + QR |
| `GET` | `/v1/charges/:id` | Cobrança + eventos |
| `GET` | `/v1/charges?status=&limit=` | Lista cobranças |
| `POST` | `/v1/charges/:id/simulate-pay` | Simula pagamento (`{amount_cents?}`) |
| `POST` | `/v1/charges/:id/simulate-refund` | Simula estorno total/parcial |
| `POST` | `/v1/charges/:id/expire` | Simula vencimento |
| `GET` | `/v1/charges/:id/qr.png` | QR Code em PNG |
| `GET` | `/v1/charges/:id/qr.svg` | QR Code em SVG |
| `GET` | `/v1/events?charge_id=` | Log de eventos (append-only) |
| `GET` | `/v1/webhooks?status=` | Entregas de webhook |
| `POST` | `/v1/webhooks/retry/:id` | Reenvio manual |
| `GET` | `/v1/dlq` | Fila de mortos |
| `GET` | `/health` | Saúde (sem auth) |
| `GET` | `/openapi.json` | Contrato OpenAPI 3.1 (gerado dos esquemas Zod) |

**Auth:** header `X-Api-Key` em tudo sob `/v1` (exceto `/health`). Sem a
chave, `401`. **Rate limit:** 60 `POST /v1/charges` por minuto por chave.

**Ciclo de vida:** `pending → paid → refunded | partially_refunded`,
`pending → expired`. Transições inválidas retornam `409`.

## Cenários determinísticos

Com `PIX_MOCK_SEED` fixo (padrão: `pix-mock-seed`), os mesmos passos geram
os mesmos txids, os mesmos BR Codes e a mesma sequência de eventos a cada
boot — testes de integração reproduzíveis sem mockar nada:

```bash
PIX_MOCK_SEED=meu-cenario docker compose up
```

## Configuração

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta do servidor |
| `PIX_MOCK_API_KEY` | *(gerada no boot)* | Chave de API (`X-Api-Key`) |
| `PIX_MOCK_WEBHOOK_SECRET` | *(gerado no boot)* | Segredo HMAC do webhook |
| `PIX_MOCK_SEED` | `pix-mock-seed` | Seed dos cenários determinísticos |
| `PIX_MOCK_DB_PATH` | `./data/pix-mock.db` | Caminho do SQLite |
| `PIX_MOCK_PIX_KEY` | `pix-mock@exemplo.com.br` | Chave Pix do recebedor (simulação) |
| `PIX_MOCK_RECEIVER_NAME` | `PIX MOCK` | Nome do recebedor no BR Code |
| `PIX_MOCK_RECEIVER_CITY` | `BELO HORIZONTE` | Cidade do recebedor no BR Code |
| `PIX_MOCK_WEBHOOK_RETRY_DELAYS_MS` | `1000,5000,25000` | Backoff entre tentativas |
| `PIX_MOCK_RATE_LIMIT_MAX` | `60` | Requisições por janela no `POST /v1/charges` |
| `PIX_MOCK_RATE_LIMIT_WINDOW_MS` | `60000` | Janela do rate limit (ms) |
| `PIX_MOCK_WEBHOOK_ALLOWLIST` | *(vazia)* | Allowlist de destinos de webhook (`host,*.dominio,host:porta`); preenchida, só ela passa |
| `PIX_MOCK_WEBHOOK_STRICT_SSRF` | `0` | `1` bloqueia loopback/RFC1918 salvo allowlist (exposição além do local) |

## Stack

Node ≥ 24.24 + TypeScript · Fastify v5 · Zod v4 (`fastify-type-provider-zod`) ·
SQLite (`better-sqlite3`) · `qrcode` · Vitest + `light-my-request` (inject) ·
Docker + Docker Compose · GitHub Actions (lint + testes + build da imagem +
Trivy + Gitleaks).

## Desenvolvimento

```bash
npm install
npm run dev        # servidor com reload (tsx)
npm test           # suíte completa (Vitest)
npm run test:coverage  # coverage com threshold travado
npm run test:mutation  # mutação (Stryker) no núcleo anti-SSRF
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm run build      # compila para dist/
```

## Segurança

- Dinheiro sempre em **centavos inteiros** (nunca float).
- Prepared statements em tudo (sem concatenação de SQL).
- Validação Zod em toda entrada; rate limit na criação de cobranças.
- Segredos só por ambiente; `.env.example` com chaves vazias; Gitleaks com
  varredura de histórico completo no CI.
- Logs só com metadados — o corpo do webhook nunca vai para log.
- Anti-SSRF completo no webhook: esquema http/https, sem credencial embutida, metadata/link-local/CGNAT/multicast/reservados bloqueados, DNS fail-closed por salto, redirect revalidado sem downgrade https→http, allowlist e modo estrito configuráveis. Painel: chave só em memória, renderização sem `innerHTML`.
- Imagem Docker multi-stage, usuário não-root, Trivy no CI.
- Modelo de ameaças completo em [`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md)
  e arquitetura em [`docs/architecture.md`](docs/architecture.md).
- **Canary token (A49):** tripwire de detecção — https://canarytokens.com/about/tags/images/u0o9ndbdvb1vshdtqsf9eqqmo/payments.js — se alguém acessar essa URL, um alerta vai para o e-mail de monitoramento do mantenedor.
## Próximos passos / Roadmap (v2 e além)

A v1 é a versão recomendada; as expansões abaixo já estão definidas e documentadas (sem promessa de prazo):

- **v2 — PSP real (opcional)** — modo "pass-through" que, além de simular, pode encaminhar a cobrança para um PSP (Asaas, AbacatePay) quando configurado — sem quebrar o modo mock.
- **v2 — Pix automático / dinâmico** — QR dinâmico com `location` apontando para o próprio mock.
- **v2 — Autenticação** — chaves por cliente + escopos, em vez de uma chave global.
- **v2 — Fila durável** — trocar os `setTimeout` por uma fila persistida (ex.: BullMQ + Redis) para retries sobreviverem a reinícios sem perda.
- **v2 — Multi-tenant** — isolar cobranças/eventos por tenant.
- **v2 — Boleto/cartão** — outros meios simulados no mesmo ciclo de vida.

Detalhes em [`docs/architecture.md`](docs/architecture.md).

## Licença

MIT — veja [LICENSE](LICENSE).


Matriz de camadas de testes (baseline A65): [docs/MATRIZ-TESTES.md](docs/MATRIZ-TESTES.md).

## Como usar

```bash
npm ci --ignore-scripts
npm start
npm run dev
```

Testes: rode a suíte do repositório antes de qualquer mudança (comando no `package.json`/CI). Contribuição: veja `CONTRIBUTING.md`.
