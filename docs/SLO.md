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

## Alerta de queima em múltiplas janelas, 2026-12-30

Sobre o alvo já declarado (disponibilidade de 99,5%, orçamento de 0,5% em 30 dias), a queima é calculada por
`scripts/taxa-de-queima.mjs` e só alerta com limiar cruzado na janela
longa e na curta ao mesmo tempo, janela curta perto de um doze avos da
longa: queima de 14,4 ou mais em 1 h com 5 min consome 2% do orçamento
em uma hora e chama na hora; 6 ou mais em 6 h com 30 min consome 5% em
seis horas e também chama; 1 ou mais em 3 dias com 6 h consome 10% em
três dias e vira tarefa priorizada, não chamado. Precisão: o par de
janelas corta alerta por rajada curta que já passou. Cobertura: queima
lenta sustentada entra pela janela de 3 dias. Detecção: a janela curta
de 5 min limita o atraso do chamado rápido a poucos minutos após a
sonda de um minuto. Rearme: o alerta só fecha quando a janela curta
volta abaixo do limiar, nunca por silêncio da sonda, e período sem sonda
continua declarado não comprovado.

## Quando chamar uma pessoa (ESP-20, 2026-12-31)

Mock que acorda gente perdeu o sentido: este serviço só chama uma
pessoa se estiver exposto fora do loopback sem a chave fixada, ou se
alguém estiver usando o ambiente de simulação achando que é Pix de
verdade, situações em que a ação imediata é fechar o acesso e avisar
quem integrou. Webhook que não entregou, cenário que falhou e fila de
retry cheia são o comportamento esperado de um simulador e ficam em
log para o horário comercial, sem transformar defeito de teste em
incidente de plantão.
