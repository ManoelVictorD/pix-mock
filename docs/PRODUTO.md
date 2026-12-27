# Produto — pix-mock

Mock local de Pix — cobrança, BR Code, webhook assinado com retry e DLQ, cenários determinísticos. Sem conta em PSP, sem dinheiro real.

## Persona
Quem sente a dor que este projeto resolve, no contexto de uso real
descrito no README. Sem persona inventada além do uso documentado.

## Métrica de sucesso
A tarefa principal conclui sem erro e sem vazamento: suíte verde,
console limpo, demonstração abrindo e fluxo principal executável de
ponta a ponta por um usuário novo seguindo o "Como usar".

## Critérios de aceite
- Fluxo principal funciona como documentado, com estados de erro claros.
- Nenhum dado sai do dispositivo/serviço sem necessidade declarada
  (ver PRIVACY.md quando aplicável).
- Acessível por teclado, com foco visível e movimento reduzido.
- Regressão coberta por teste automatizado no CI.

## ESP-01 Produto: práticas vigentes (passada de 27/12/2026)

Registro de produto sem número inventado: hipótese aparece como hipótese, sem amostra, usuário ou métrica afirmada. Medição é local quando existir, sem telemetria de terceiros.

### Feature toggles com ciclo de vida

Fonte: Hodgson e Fowler, Feature Toggles. Todo toggle admitido tem tipo, dono, prazo ou condição de remoção e teste nos dois estados; experimento só liga com hipótese e métrica de guarda registradas antes.

| Toggle | Tipo | Dono | Remoção | Teste nos dois estados |
|---|---|---|---|---|
| PIX_MOCK_SEED fixando a semente dos cenários determinísticos | experimento | mantenedor | remover quando o cenário deixar de depender de semente por decisão registrada | mesma semente repetindo o cenário e semente trocada variando, testados |
| PIX_MOCK_WEBHOOK_STRICT_SSRF e lista de destinos permitidos do webhook | ops | mantenedor | sem remoção, são travas de destino revisadas a cada rota nova | destino permitido entregue e destino fora da lista recusado, testados |

### Árvore de oportunidade e solução (OST)

North Star (definição registrada, sem telemetria afirmada): fluxos Pix testados localmente de ponta a ponta, cobrança, BR Code, pagamento simulado, estorno e webhook assinado com retry e DLQ, sem conta em PSP e sem dinheiro real. Definição registrada sem telemetria coletada hoje; medição local quando existir, como hipótese de instrumentação futura, sem inventar dado.

Oportunidades a partir da dor real:
- testar Pix exige conta em sandbox de PSP com cadastro, chaves e limites
- webhook que falha em produção nunca foi exercitado no desenvolvimento
- cenário de estorno parcial só aparece com dinheiro real ou cliente real
- QR gerado na mão diverge do BR Code que o banco lê

Soluções comparadas:

| Solução | Decisão | Motivo |
|---|---|---|
| mock local com cobrança, BR Code, simulação e webhook assinado | adotada | um comando e o fluxo inteiro roda reproduzível |
| sandbox de PSP como único caminho de teste | descartada | cadastro e limite são a barreira que o mock remove |
| resposta fixa gravada sem estado de cobrança | descartada | pagamento, vencimento e estorno mudam estado de verdade |
| processar Pix real com chave do dono | descartada | mock declarado, nenhum Pix real é processado aqui |

Hipótese e teste de suposição com limiar antes de construir: webhook assinado com retry e DLQ exercitado localmente faz o time descobrir a falha de entrega antes do PSP real. Teste: criar cobrança, simular pagamento com destino fora do ar e reprocessar; limiar hipotético de nenhuma entrega perdida nem duplicada. Sem amostra coletada.

### Kano (hipótese, sem amostra)

Classificação hipotética nas classes obrigatória, desempenho, atrativa, indiferente e reversa, sem questionário aplicado e sem coeficiente inventado. Regra de decisão: obrigatória incompleta reprova lançamento; indiferente e reversa só permanecem ou são recusadas com a justificativa registrada.

| Funcionalidade | Classe Kano | Justificativa |
|---|---|---|
| mock declarado em toda superfície, nenhum Pix real processado | obrigatória | QR válido em formato não é cobrança em banco nenhum |
| webhook assinado com retry e DLQ reprocessável | obrigatória | falha de entrega silenciosa é a dor que o mock exercita |
| cenários determinísticos de pagamento, vencimento e estorno | desempenho | quanto mais reproduzível o cenário, mais confiável o teste |
| BR Code gerado no formato que o banco lê | desempenho | payload certo evita retrabalho na integração real |
| painel para criar cobrança e simular pagamento com um clique | atrativa | fluxo visível sem montar curl na mão |
| contrato OpenAPI gerado dos esquemas e versionado | atrativa | contrato e código não divergem em silêncio |
| tema visual do painel | indiferente | não muda cobrança nem webhook; justificativa registrada |
| exportar cobranças de exemplo em planilha | indiferente | a API resolve; mantida só se custo baixo |
| aceitar chave Pix real para cobrar de verdade | reversa | mock viraria PSP sem ser; recusada |
| entregar webhook sem assinatura para facilitar | reversa | treina integração insegura; recusada |

### CD3: custo de atraso dividido pela duração

Custo de atraso por semana em ordem de grandeza declarada como estimativa de produto deste repo, unidade relativa própria, sem dado financeiro medido e sem padrão numérico reaproveitado de outro repo. Duração até resultado utilizável em semanas, também estimada. Fila ordenada da maior para a menor razão; dependência obrigatória e item de data fixa não são substituídos pela razão.

| Item candidato | Custo de atraso por semana (estimativa) | Duração até utilizável (semanas, estimativa) | CD3 |
|---|---:|---:|---:|
| cenário de cobrança vencida com webhook de expiração | 10 | 1 | 10,00 |
| guia de migração do mock para o PSP real com diferenças nomeadas | 9 | 1,5 | 6,00 |
| reprocessamento da DLQ pelo painel com filtro por cobrança | 7 | 1,5 | 4,67 |
| exemplo de validação de assinatura em linguagem comum de integração | 4 | 1 | 4,00 |
| estorno total e parcial no mesmo cenário determinístico | 6 | 2 | 3,00 |

### Pré-mortem

Premissa: daqui a um ano o produto fracassou de forma espetacular e pública. Causas plausíveis específicas, cada uma convertida em mitigação, sinal de alerta precoce ou decisão registrada, com dono:

- Causa: usuário confunde o mock com PSP e espera dinheiro cair. Resposta: mitigação: mock declarado no README, no painel e na resposta; dono: mantenedor.
- Causa: webhook para destino interno vira SSRF na máquina de quem testa. Resposta: mitigação: lista de destinos permitidos e modo estrito declarados; dono: mantenedor.
- Causa: chave de API gerada no boot vaza em log compartilhado. Resposta: sinal precoce: chave fixa por ambiente recomendada; decisão: log nunca repete a chave depois do boot; dono: mantenedor.
- Causa: BR Code diverge do formato e o teste aprova o que o banco recusa. Resposta: sinal precoce: caso de payload conferido campo a campo; decisão: campo novo entra com caso; dono: mantenedor.
- Causa: retry vira tempestade contra o destino de teste. Resposta: mitigação: atrasos declarados e teto de tentativas com DLQ; dono: mantenedor.

### Mapeamento de suposições

Cada crença classificada em desejabilidade, viabilidade ou factibilidade e posicionada por importância e evidência observável. O quadrante importante e sem evidência é testado primeiro pelo teste mais barato nomeado; opinião sem observação conta como ausência de evidência.

| Suposição | Tipo | Importância | Evidência | Teste mais barato do quadrante importante sem evidência | Decisão registrada |
|---|---|---|---|---|---|
| time prefere mock local a cadastro em sandbox para começar | desejabilidade | alta | baixa | subir o mock e criar a primeira cobrança observando o caminho | perseverar se o começo for curto; pivotar o guia se travar |
| cenários determinísticos cobrem pagamento, vencimento e estorno | viabilidade | alta | média | rodar os três cenários com a mesma semente e comparar | cenário novo só onde o fluxo real travar |
| manutenção do BR Code cabe sem depender de PSP | factibilidade | média | média | revisar campo do payload e medir o esforço | perseverar se o ciclo for curto |
| DLQ reprocessável é entendida como nada se perde | desejabilidade | alta | baixa | derrubar o destino de exemplo e reprocessar | perseverar se recuperar sem duplicar |
| SQLite local basta para as cobranças do porte declarado | viabilidade | média | baixa | carga sintética local de cobranças medida | declarar o limite se saturar, sem inventar uso real |
| painel basta para quem não quer montar curl | factibilidade | média | média | criar cobrança e simular pagamento só no painel | perseverar se o fluxo fechar sem terminal |

### Mapa de impacto

Objetivo mensurável no centro, atores que podem ajudar ou bloquear, impacto como mudança de comportamento observável, entregável ligado a impacto nomeado e suposição testável, sem entrega órfã. Fonte: Gojko Adzic, Impact Mapping. Replanejamento registrado quando o impacto for atingido ou a entrega não mover o comportamento.

Objetivo: fluxos Pix testados localmente de ponta a ponta, cobrança, BR Code, pagamento simulado, estorno e webhook assinado com retry e DLQ, sem conta em PSP e sem dinheiro real.

| Ator | Impacto (comportamento observável) | Entregável | Suposição testável |
|---|---|---|---|
| desenvolvedor que integra Pix | testa cobrança e webhook antes de ter conta em PSP | mock local com painel e OpenAPI | a primeira cobrança fecha sem cadastro externo |
| time de qualidade | reproduz falha de entrega e estorno com a mesma semente | cenários determinísticos nomeados | o cenário repetido entrega o mesmo resultado |
| quem recebe o webhook | valida a assinatura antes de agir | exemplo de validação assinado | assinatura válida aceita e adulterada reprova |
| mantenedor | recusa atalho que aproxime o mock de dinheiro real | mock declarado em toda superfície | o limite dito evita confiança excessiva |

### Teste de porta falsa

Fonte: Testing Business Ideas, seção Fake Door. Protocolo registrado antes de qualquer exposição, sem resultado inventado: a porta ainda não foi exposta, nenhum clique, pedido ou amostra é afirmado aqui.

- Funcionalidade candidata: cenário de Pix Automático recorrente no mock, ainda não construído.
- Ponto de entrada e aviso honesto: ponto de entrada honesto no painel dizendo que a recorrência está em estudo, com pedido de aviso opcional e sem simular débito real nenhum. O clique leva a aviso de que ainda não existe, sem cobrar por algo inexistente.
- Hipótese registrada antes: hipótese: quem testa recorrência quer autorização e débito simulados no mesmo mock.
- Limiar de decisão definido antes da exposição: limiar definido antes da exposição: construir só se pelo menos 1 em cada 5 instâncias expostas pedir aviso na janela registrada, hipótese declarada sem tráfego medido hoje.
- Registro do resultado: campo a preencher ao fim da janela com expostos, cliques e pedidos de aviso contados localmente, decisão de construir ou não construir e data da decisão; enquanto a janela não rodar, o resultado é declarado como não executado.
- Retirada do artefato: a porta é retirada ao fim da janela registrada, qualquer que seja o resultado, e só volta como funcionalidade construída se o limiar prévio for atingido; dono da retirada: mantenedor.
