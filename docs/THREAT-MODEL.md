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
| Abuso de recurso (DoS local) | Criação de cobranças em massa ou webhooks para URL lenta travando o mock. | Rate limit no `POST /v1/charges` (60/min por chave); timeout de 5s por tentativa de webhook; entrega assíncrona (nunca bloqueia a API); limite de 100 itens por listagem. |
| XSS no painel | Descrição de cobrança com HTML/JS renderizada no painel. | O painel escapa todo valor vindo da API (`esc()` em `src/panel/app.js`) antes de entrar no `innerHTML`; ids e BR Codes são gerados pelo servidor com alfabeto restrito. |
| Log com dado sensível | Corpo de webhook ou chave em log. | Logs só com metadados (método, rota, status, erro sem corpo). O corpo do webhook nunca é logado. |
| Dependência vulnerável | Lib com CVE (ex.: `qrcode`, `fastify`). | Dependabot (npm + Actions), `npm audit` e Trivy (imagem) no CI. |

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
