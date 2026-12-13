# Logging e estado das partidas na produção

**GO para homologação controlada. NO-GO para produção.** A análise usa a consulta somente leitura da VPS, os Composes identificados na intervenção e consultas aos endpoints públicos da Binance. Nenhuma operação de publicação ou escrita no banco foi executada.

## Divergência no MatchDetail

O PostgreSQL mostrou `Completed` às 02:27:15 UTC, com 18 rodadas do Candle Battle. Às 11:41 UTC a instância Web ainda calculava o relógio com uma cópia `Ongoing`. O log comprova o estado retido naquela instância. Ele não informa se o navegador estava conectado, se o refresh chegou ao API ou se um intermediário respondeu com uma cópia antiga.

As consultas de detalhe por ID e por par usam EF `AsNoTracking` diretamente no banco. O cliente Web faz HTTP sem cache local do DTO. Os caches do dashboard e sua invalidação são independentes dessas consultas. A notificação SignalR funciona como sinal para reler, e uma notificação perdida deve ser coberta pelo polling. Ainda falta confirmar o comportamento do proxy e a conectividade do circuito no horário do incidente.

A fase 2 já suspendia o polling em circuitos desconectados, retomava na reconexão e reduzia a frequência depois do prazo. Havia três lacunas. Eventos sucessivos do Hub cancelavam GETs em andamento. Um refresh de rota por símbolos podia retornar outra partida do mesmo par. E o componente tratava `IsFinished`, que também sinaliza prazo esgotado em um DTO `Ongoing`, como encerramento oficial em partes da interface.

O refresh agora agrega sinais concorrentes sem cancelar sua consulta em curso e relê o ID já selecionado, mesmo em rotas abertas por símbolos. O API marca os dois GETs de detalhe como `no-store`. A Web mantém recuperação enquanto o status oficial for `Pending` ou `Ongoing`, publica a transição assim que recebe `Completed` e suspende o polling e os refreshes acionados pelo Hub. Ela termina a atualização dos gráficos a partir dessa transição. A reconexão agenda uma releitura imediata quando ainda há estado ativo.

## Candle Battle e histórico Spot

`BinanceKlineClient` usa `api.binance.com/api/v3/klines` com o símbolo armazenado em `Currency.Symbol`. Consultas somente leitura a `exchangeInfo` devolveram os quatro pares como `TRADING`, com `isSpotTradingAllowed=true`. As consultas abaixo cobrem 200 minutos antes do encerramento informado e mostram o horário de abertura da primeira e da última vela retornada.

| Par | Data do intervalo | Velas de 5 min | Primeira – última abertura UTC |
|---|---|---:|---|
| MONUSDT | 02/12/2026 | 35 | 10:00–12:50 |
| RWUSDUSDT | 02/12/2026 | 40 | 09:35–12:50 |
| PREDICTUSDT | 11/12/2026 | 25 | 10:00–12:00 |
| APEUSDT | 11/12/2026 | 40 | 08:45–12:00 |

MONUSDT e PREDICTUSDT começaram a negociação Spot às 10:00 UTC nos próprios dias dos jogos. A primeira rodada com 20 velas anteriores de cinco minutos só pode abrir às 11:40 UTC. Isso impede que os duelos tenham uma sequência de 18 rodadas válidas dentro dos encerramentos observados. Se o `NextOpenUtc` persistido for anterior a 11:40 UTC e a vela da rodada estiver presente, o validador rejeitará a janela anterior exigida. O snapshot informado não traz o cursor nem a mensagem da exceção. Assim, a falta de histórico é verificável, mas sua correspondência com cada exceção original ainda precisa desses dois dados. [Listagem Spot de MON](https://www.binance.com/en-BH/support/announcement/detail/05eeda9d94484204b67d2fb8dd7ebd38) · [Listagem Spot de PREDICT](https://www.binance.com/en/support/announcement/detail/4fb175c80b8240c2aa9155c2d0ee3db2)

A FAQ de RWUSD descreve uma restrição à negociação Spot, enquanto os endpoints consultados devolveram o par com negociação habilitada e histórico no intervalo. Para estes casos, a resposta direta da fonte consumida pelo Worker sustenta a análise. [FAQ de RWUSD](https://www.binance.com/en-PH/support/faq/detail/62626eed1296460eaa5c0f8e70085389)

O backoff de minutos continua adequado para falhas temporárias. Para partidas oficialmente concluídas há pelo menos 24 horas, histórico inválido ou símbolo rejeitado especificamente pelo código Spot `-1121` podem colocar o histórico em suspensão operacional. O Worker persiste a suspensão no estado técnico já existente e reavalia após 24 horas, inclusive depois de reiniciar. Durante a suspensão, API e MCP continuam expondo `market-unavailable` e as consultas excluem o caso antes do limite da fila. Uma falha HTTP 400 genérica conserva o backoff anterior. O cursor e as rodadas permanecem sujeitos aos locks e à transação existentes. [Erros do API Spot](https://developers.binance.com/en/docs/products/spot/rest-api)

## Próxima validação

Passaram os 33 testes focados de API, os 167 testes do Worker e o teste do circuito Blazor. A regressão simula prazo esgotado com status ainda `Ongoing`, grava o encerramento, abre outra partida do mesmo par e verifica que a releitura pelo ID continua na partida original, agora `Completed`. Os testes do Worker verificam que a suspensão histórica sobrevive à perda do estado em memória e volta a ser elegível no prazo. O manifesto versionado da solução compilou e a validação local do Compose confirmou os quatro limites de retenção.

Em homologação, mantenha uma página aberta antes do encerramento e observe o GET por ID, a transição oficial e a parada do polling, primeiro com SignalR e depois com notificação atrasada e reconexão. Verifique se as respostas de detalhe atravessam o proxy com `Cache-Control: no-store` e compare apenas status, ID e os cabeçalhos de cache. Para os arquivos Spot antigos, compare `NextOpenUtc` com a janela de 20 velas e observe a reavaliação em estado controlado.

Veja a [baseline medida e as metas de geração](logging-audit.md) e o [procedimento de publicação e rollback com os Composes reais](logging-operations.md). Depois de publicação autorizada, repita a janela de geração com carga comparável, incluindo partidas ao vivo e geração de vídeos.
