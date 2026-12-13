# Homologação da otimização de logging

**GO para homologação controlada. NO-GO para produção.** O comparativo isolado não encontrou novas falhas nas duas suítes. A mudança ainda precisa de validação no ambiente da VPS, sem publicação nesta etapa.

## Comparativo por revisão

| Suíte | Pai `c03fbf58` | Commit `5cc3ee72` | Novas falhas |
|---|---:|---:|---:|
| CriptoVersus.API.Tests | 583 passaram, 9 falharam | 583 passaram, 9 falharam | 0 |
| EthicAI.test | 393 passaram, 12 falharam | 394 passaram, 12 falharam | 0 |

Os testes foram compilados e executados em duas exportações independentes do índice Git, com configurações privadas excluídas dos dois lados e o mesmo cache NuGet local. Cada caso de falha foi comparado por nome no TRX. Os diagnósticos coincidiram, exceto pelos caminhos absolutos das duas exportações em três erros de arquivo ausente. O teste adicional de circuito passou em `5cc3ee72`. As 21 falhas reportadas são **preexistentes** neste comparativo, com causas abaixo. Nenhum teste existente foi desativado ou teve sua asserção enfraquecida.

| Suíte e casos | Quantidade | Classificação e evidência |
|---|---:|---|
| API, `CommunityMatchServiceTests`. Usuário autenticado, spot disponível com futures indisponível, símbolos invertidos, requisições concorrentes, requisição válida e quatro combinações de símbolos com/sem USDT. | 9 | Preexistentes. Problema do ambiente de teste. O provedor EF InMemory rejeitou as transações em ambos os commits. |
| EthicAI, `SystemBalanceWithdrawalServiceTests`. Retentativa após falha, saldo disponível, assinatura duplicada, assinatura inválida e ausência de saldo. | 5 | Preexistentes. Mesmo limite de transações do provedor InMemory. Em três casos a exceção ambiental ocorreu antes da exceção de negócio esperada. |
| EthicAI, `HomeNarrativeTests`. Referências a chaves, ausência de texto hardcoded, traduções e presença do componente na Home. | 4 | Preexistentes. Três casos esperam arquivos ausentes nos dois commits. O quarto espera markup que a Home não contém em nenhuma das duas revisões. |
| EthicAI, `MatchRouteRedirectResolverTests.RootLandingRedirectIsTemporaryPrivateAndMarksThePresentationAsSeen`. | 1 | Preexistente. Divergência na asserção do redirecionamento, reproduzida nas duas revisões. |
| EthicAI, `TvBattleScoreEvaluatorTests.CandleBattle_ScoreIndependentFromMatchScore` e `PriceBattle_UsesOnlyRelativePriceCrossovers_NotMatchScore`. | 2 | Preexistentes. Divergências de pontuação reproduzidas nas mesmas asserções antes e depois. |

## Auditoria do commit

O `git show --stat 5cc3ee72` e o diff de `c03fbf58..5cc3ee72` mostram 38 arquivos. Os pontos de entrada da alteração estão no próprio commit:

| Mudança | Integração verificada |
|---|---|
| Relógio e polling | `MatchDetail.razor` renderiza `cv-match-clock`, importa `matchDetailClock.mjs` e sincroniza o instante UTC. Os dois timers antigos e seus pontos de log saíram. O componente usa o `MatchDetailCircuit` registrado no `Program.cs` Web para interromper I/O ao desconectar e reativar no retorno. Navegação e descarte cancelam os carregamentos. O polling usa 5 s e passa a 15 s depois do limite. |
| Candle Battle | O Worker dedicado resolve `CandleBattlesRoundService`; o `Program.cs` injeta o estado singleton de cooldown por processo. A consulta exclui partidas em cooldown antes de aplicar o limite. Os locks e a transação que avançam o cursor e persistem rodadas continuam no serviço. |
| PostgreSQL e MarketFlow | `WorkerDatabaseHost` é chamado pela configuração de cada DbContext, reaproveitando a resolução por 60 s. `MarketFlowStreamService` exige duas leituras para uma remoção, aceita inclusões na primeira leitura e aguarda a conexão anterior. |
| Logs e Docker | Os três `.NET Program.cs` definem defaults por categoria em Production. Hot paths Web, API, BLL e Worker passam detalhes rotineiros a Debug. Os quatro overlays e o Compose do MCP estão no commit. A fase 2 adiciona o comando comum de publicação que injeta o overlay a cada chamada. |

## Validações adicionais e limites

- **Cronômetro.** Chromium headless verificou UTC, ressincronização, troca de elemento, salto dos ticks e parada em 90 minutos. O teste automatizado exercitou também cancelamento e um único timer após ressincronizações. O teste do circuito passou. O teste em Chromium usou o elemento do relógio com HTML de fixture. Ainda faltam navegação e reconexão com um circuito real sob carga, uma aba realmente suspensa e uma captura Browserless ponta a ponta. A âncora usa o horário do servidor ao enviar a mensagem e está sujeita ao atraso de entrega.
- **Worker.** A suíte de 166 testes passou. A validação de DNS usa duas respostas simuladas do mesmo hostname e comprova a troca do endereço para novos contextos no vencimento do TTL. Falta verificar recriação e reconexão do PostgreSQL real. Partidas distintas têm cooldown independente; sucesso reseta o atraso, e reiniciar o Worker volta a habilitar as partidas. Histórico inválido e símbolos rejeitados são classificados no serviço, com o motor inalterado. Falta reproduzir os casos do incidente com o histórico real e testar a recuperação transacional integrada.
- **MarketFlow.** O teste verificou uma remoção em duas leituras e que o transporte anterior terminou antes de abrir outro. Atraso adicional de remoção equivale a uma janela de refresh, normalmente 15 s. Inclusões continuam imediatas na leitura em que aparecem. A validação local usou transporte simulado, sem medir entrega real do Binance.
- **Publicação.** Os dois scripts passaram na verificação de sintaxe Bash. O fixture de publicação confirmou os quatro overlays, preflight sem recriação, publicação de um único serviço e rollback pela imagem local. Docker e Git foram simulados nesse teste. O Compose efetivo e os argumentos externos reais continuam pendentes.

## Operação

O [script de diagnóstico](../deploy/diagnose-logging.sh) executa inspeções limitadas e o [SQL somente leitura](sql/logging-audit-match-state.sql). Use um `PGSERVICE` de leitura já configurado na VPS. Se a sessão não tiver tal perfil, a coleta Docker continua e o SQL fica pendente. O script não imprime valores de variáveis de captura, strings de conexão nem argumentos dos processos. Revise a saída antes de compartilhá-la. As duas amostras de inode e bytes, separadas por 60 s, só formam um delta completo se os segmentos observados não tiverem sido descartados por rotação.

O [procedimento de publicação e rollback](logging-operations.md) indica o checkout e o comando exato de cada serviço. Para produção, ainda são necessários o diagnóstico dos três casos, a verificação dos Composes e do Browserless reais, a homologação dos fluxos de replay e n8n e uma janela de medição comparável. Nenhum comando de publicação foi executado.
