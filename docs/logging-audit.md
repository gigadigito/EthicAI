# Auditoria de logging e consumo do CriptoVersus

**Parecer de publicação — NO-GO.** A leitura do PostgreSQL e os Composes efetivos foram confirmados na VPS. A fase 3 complementa o MatchDetail e a recuperação de histórico. Faltam validar a atualização pelo circuito e pelo proxy implantados, a recuperação no Worker e os fluxos reais de captura. A entrega não inclui publicação. Veja [diagnóstico de produção](logging-phase3.md).

## Baseline de produção de 13/12/2026

Amostra de 60 segundos, das 12:21:24 às 12:22:24 UTC, coletada antes de publicar as otimizações.

| Container | Bytes iniciais | Bytes finais | Geração observada | Meta inicial |
|---|---:|---:|---:|---:|
| Web | 751.097.763 | 751.972.984 | 875.221 bytes/min | −90%, cerca de 87.522 bytes/min |
| Worker | 1.897.687.357 | 1.897.830.251 | 142.894 bytes/min | −80%, cerca de 28.579 bytes/min |
| Combinado | | | 1.018.115 bytes/min | −88,6%, cerca de 116.101 bytes/min |

A extrapolação linear da janela é de **43,98 GB decimais gerados em 30 dias**. A rotação limita a retenção do disco a aproximadamente **60 MiB por container** Web e Worker. Repetir a medição após autorização e publicação, com carga comparável, incluindo partidas ao vivo e geração de vídeos. Medir separadamente os bytes gerados e os bytes retidos. Preservar erros, alertas e auditorias relevantes.

Depois que os leitores abandonados foram encerrados, o daemon ficou entre 0,5% e 1,5% de CPU, com até 90,4% de ociosidade do host, load average de 0,15, cerca de 850 MiB de RAM disponível, 2,5 GB de swap em uso e 0% de steal. A saturação não reapareceu na medição feita cerca de 36 minutos após a intervenção. A demanda atual segue com a infraestrutura existente.

## Causas e correções

| Área | Evidência e mudança |
|---|---|
| MatchDetail | O código anterior mantinha um timer de 50 ms e outro de 250 ms por instância. Ambos solicitavam renderização e registravam ticks. O segundo ignorava o intervalo do polling quando o tempo acabava. O cronômetro visual agora usa a projeção UTC do servidor no navegador e para no limite ou na remoção do elemento. SignalR continua atualizando o estado. O polling Blazor usa cinco segundos durante a partida e 15 segundos após o prazo, enquanto o circuito estiver conectado. A navegação e o descarte cancelam o polling e as operações de carregamento. O placar durante o fechamento só ganha apresentação de vencedor quando há resultado oficial. |
| Partida com prazo excedido | O código atual do Worker encerra por tempo no início de `ProcessOngoingAsync`, antes dos filtros por snapshot de mercado, e executa a liquidação em outra etapa. A evidência do incidente comprova o prazo visual esgotado e o status recebido como `Ongoing`. Para estabelecer a causa é preciso verificar a linha persistida, a revisão ativa, a duração efetiva, o heartbeat, a chegada à etapa `process-ongoing` e se a API devolvia estado defasado. |
| Candle Battle | O log anterior descartava o contexto do `ArgumentException`. Símbolo inválido e histórico de força incompleto ou descontínuo são caminhos possíveis. A confirmação agora identifica essas condições e registra o motivo e, quando aplicável, a abertura da rodada. O cooldown por partida cresce de 10 s a 2 min para falhas transitórias e de 1 a 15 min para dados inválidos ou requisição rejeitada. A seleção aplica o cooldown antes do limite de 100 partidas. O cursor, os resultados e a identidade das rodadas continuam protegidos pela transação e pelo lock PostgreSQL existentes. Dentro de um processo há um único ciclo de confirmação por vez. Entre réplicas, o lock protege a persistência e a consulta externa ainda pode ser duplicada. O cooldown em memória reinicia junto com o processo. |
| PostgreSQL | A resolução DNS estava dentro da configuração de cada contexto scoped do Worker. O Worker agora compartilha por processo o resultado e a string normalizada por 60 s e mantém as opções existentes de pool e retry. O Npgsql reutiliza o pool implícito pela string estável. Uma alteração do IP é detectada na próxima resolução, acionada pela primeira criação de contexto depois da janela. Durante falha DNS, essa primeira criação ainda pode aguardar o orçamento de resolução. O API usa fábrica de contextos. Nas rotas Web examinadas, as consultas passam pelo API. |
| MarketFlow | A lista era normalizada, ordenada e comparada por conteúdo, mas uma única contração já cancelava a conexão. Inclusões continuam imediatas. Remoções precisam se repetir em duas leituras bem-sucedidas, e a reconexão usa a última leitura em vez de consultar a fonte de novo. A conexão anterior é aguardada na troca ou no desligamento. A janela, as sequências e a deduplicação permanecem com a implementação existente. |
| Logging | Web e API registram sucessos de TV/HTTP, cache, joins e eventos rotineiros do Hub em `Debug`. O cliente conserva diagnósticos de fallback e timeout. Worker e BLL reduzem detalhes de ganhos, preços, snapshots e ciclos sem rodada, mantendo transições, falhas e eventos de pontuação. MCP conserva a auditoria estruturada. Em Production, os defaults de categorias silenciam o sucesso rotineiro de EF e HttpClient e permitem ajustes pontuais por configuração. |

## Impacto medido e estimado

| Indicador | Antes | Depois |
|---|---:|---:|
| CPU de `dockerd` | 175–180% com leitores bloqueados | Cerca de 1,5% após encerrar os leitores, medição anterior às mudanças de código |
| CPU ociosa da VPS | Sem amostra comparável | 84–91% na medição pós-intervenção anterior |
| Logs de Web e Worker | 715 MB em 44 h e 1,89 GB em 11 dias | Teto configurado de cerca de 120 MiB somados após recriação, ainda sem amostra do host |
| Logs de ticks no MatchDetail | Dois caminhos, com frequência nominal de até 24 linhas/s por instância ativa | Os dois pontos de log e os dois timers no servidor foram removidos |
| Logs de confirmação sem rodada | Uma linha informativa por tentativa, cerca de 12/min na cadência observada | Diagnóstico por ciclo em `Debug`; falhas e retomadas operacionais têm cadência própria |
| Logs, CPU, memória, swap e I/O comparáveis | Os dados fornecidos são medições pontuais | A medir com o procedimento operacional |

Os tamanhos e idades anteriores implicavam cerca de 16,8 GB por 30 dias, enquanto a janela de 60 segundos acima observou uma taxa maior. Use a janela medida como baseline desta homologação. A política confirmada totaliza cerca de 210 MiB de retenção nos quatro serviços, com 60 MiB cada para Web, Worker e API e 30 MiB no MCP.

## Arquivos e verificação

- Cronômetro, polling e ciclo de vida em `CriptoVersus/Components/Pages/Internet/MatchDetail.razor`, `CriptoVersus/Services/MatchDetailCircuit.cs`, `CriptoVersus/wwwroot/js/matchDetailClock.mjs` e no cliente HTTP.
- Recuperação e logging do Worker em `CriptoVersus.Worker/CandleBattlesWorker.cs`, `CriptoVersus.Worker/Worker.cs`, `CriptoVersus.Worker/WorkerDatabaseHost.cs`, `CriptoVersus.Worker/MarketFlow/MarketFlowStreamService.cs` e nos serviços Candle Battle em `Businnes/NFTFutebol`.
- Política nos três `Program.cs`, diagnósticos de TV, clientes Web e controllers/hub do API. Rotação no Compose do MCP e nos quatro overlays em `deploy/logging`.
- Regressões locais no teste JavaScript do relógio, no simulador de eventos do circuito Blazor e nos testes de cooldown do Worker. Os testes exercitam limite, cancelamento no navegador, troca de elemento, estado de conectividade e retomada com reset do backoff.
- Passaram as suítes JavaScript de Arena Pressure (163), Candle Battle (150), captura Candle Battle (16), Futures Multiverse (6), Whale Ocean (45), Futurebol e TV, além do teste do cronômetro. O build TypeScript e os 104 testes do MCP passaram. Os quatro overlays e o Compose versionado do MCP foram validados contra configurações locais descartáveis.
- A solução com o manifesto versionado compilou. A solução do workspace inclui alterações locais do Intelligence MCP e falhou por dependências ausentes desse projeto. O Worker passou nos 163 testes. O API passou em 583 de 592 testes, com nove falhas de partidas comunitárias, incluindo transações rejeitadas pelo provedor EF InMemory. `EthicAI.test` passou em 394 de 406, com falhas em narrativa da home, redirecionamento, pontuação de TV e saques. Essas suítes não sustentam um parecer de regressão zero.
- A validação de Browserless cobriu lógica, opções e contratos de captura em testes. Faltam uma captura real e a execução controlada dos workflows n8n. As métricas e os casos do incidente exigem acesso operacional à VPS.

O [procedimento operacional](logging-operations.md) contém SQL somente leitura, amostragem, comandos por stack e rollback por imagem preservada. O rollout deve ser autorizado depois da validação com API, Worker e Web integrados e da confirmação dos arquivos efetivamente usados pela VPS.
