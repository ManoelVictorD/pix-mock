# SLO do pix-mock

Serviço medido: o mock local de Pix auto-hospedado (Docker,
`GET /v1/health`), usado em teste de integração: cobrança, BR Code,
simulação de pagamento e webhook assinado com retry e DLQ. É
ferramenta de desenvolvimento, então o SLO protege o tempo de quem
testa, não dinheiro real, que aqui não existe.

## Alvos (SLO)

- **Disponibilidade: 99,5%** das sondas de `GET /v1/health` a cada
  minuto enquanto o mock está de pé para a suíte ou para o time, em
  janela móvel de 30 dias de uso.
- **Webhook nunca some em silêncio: 100,0%** das entregas terminam
  entregues dentro do retry (tentativa imediata e repetições com
  backoff de 1 s, 5 s e 25 s) ou visíveis na DLQ para reenvio manual
  pela API ou pelo painel. Dentro disso, **99,0%** devem entregar sem
  precisar da DLQ quando o receptor está saudável.
- **Latência local:** p95 de até 500 ms para criar cobrança e gerar o
  BR Code na mesma máquina ou rede local.

## Error budget

Error budget de disponibilidade: 0,5% da janela, cerca de 3,6 h de
mock fora do ar em 30 dias de uso. Entrega perdida sem DLQ não tem
orçamento: é defeito bloqueante, porque ensina o sistema testado a
confiar num comportamento que o Pix real não tem. Metade do orçamento
queimada em 7 dias congela cenário novo até estabilizar; defeito da
versão publicada segue o procedimento de ROLLBACK de
`docs/ROLLBACK.md`: reverter para a imagem da release anterior boa,
subir, criar uma cobrança de teste e conferir o webhook assinado.

## Medição e revisão

Sonda sobre `/v1/health` e registro de entregas e DLQ do próprio mock.
Sem registro do período, o SLO é declarado não comprovado. Revisão a
cada release maior ou quando um cenário novo de Pix entrar.
