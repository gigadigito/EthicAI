# Referência de integração do CriptoVersus MCP

[Referência principal em inglês](INTEGRATION.md) · [Exemplos sintéticos JSON-RPC das 12 ferramentas](TOOL_EXAMPLES.md)

## Conexão e autenticação

Use Streamable HTTP em `https://mcp.criptoversus.com/mcp`. Envie uma mensagem JSON-RPC 2.0 por POST HTTPS com `Content-Type: application/json` e `Accept: application/json, text/event-stream`. Negocie `initialize` com o cliente e use `tools/list` e `tools/call`. O transporte é sem estado e devolve JSON nas chamadas. Envie a credencial em cada requisição e use `arguments: {}` quando quiser os valores padrão. O endpoint não oferece streaming por GET. Se enviar `Origin`, use a origem pública configurada.

- **Public.** Omita o cabeçalho `Authorization`. O acesso anônimo é configurável e vem desabilitado por padrão no código.
- **Developer.** Envie `Authorization: Bearer <MCP_TOKEN>` por HTTPS, usando o armazenamento seguro do cliente. Bearer inválido, expirado ou revogado recebe HTTP 401, inclusive com o acesso público ativo.
- **Carteira.** No [portal](https://mcp.criptoversus.com/), assine o desafio com uma carteira Solana. Para integrar o gerenciamento, faça POST `{walletAddress}` para `/auth/challenge`. O retorno traz `message`, `nonce` e `expiresAt`. Assine a mensagem UTF-8 exata com Ed25519 e envie POST `{walletAddress,message,signature}` a `/auth/verify`, com assinatura Base58. O desafio dura cinco minutos, tem uso único e a verificação devolve `sessionToken` de 24 horas.
- **Gerenciamento.** Envie o bearer de sessão em GET `/tokens` para metadados e em POST `/tokens`, com `name` string opcional de até 200 caracteres, para criar. A criação retorna HTTP 201 com `token`, `name`, `createdAt` e `dailyLimit`. DELETE `/tokens/:id` revoga um ID inteiro positivo da própria carteira e retorna HTTP 204. O token MCP da carteira é exibido uma vez e esse fluxo não define expiração programada. Tokens pessoais provisionados pelo operador expiram em 90 dias por padrão e são gerenciados por ele. A revogação invalida chamadas posteriores. O servidor armazena hashes.
- **Premium.** Nível reservado no código, sem emissão comercial no fluxo atual.

O manifesto identifica `com.criptoversus/mcp` e o endpoint Streamable HTTP. Para integração com clientes compatíveis, agentes e plataformas de automação, use o catálogo da instância via `tools/list`. Uma entrada em catálogo ou Registry não comprova certificação nem parceria.

## Ferramentas e acesso

| Ferramenta | Public quando ativo | Developer | Recurso |
| --- | --- | --- | --- |
| `get_live_matches` | Sim | Sim | Base |
| `get_hot_matches` | Sim | Sim | Base |
| `get_multiverse_forecast` | Sim | Sim | Futures Multiverse |
| `get_whale_activity` | Sim | Sim | Whale Ocean |
| `get_arena_pressure` | Sim | Sim | Arena Pressure |
| `get_candle_battle` | Sim | Sim | Candle Battle |
| `get_match_stats` | — | Sim | Base |
| `get_rankings` | — | Sim | Base |
| `get_universe_distribution` | — | Sim | Futures Multiverse |
| `get_money_flow` | — | Sim | Whale Ocean |
| `get_market_dominance` | — | Sim | Arena Pressure |
| `get_candle_battle_rounds` | — | Sim | Candle Battle, bearer pessoal |

Todos os recursos são de leitura. Os quatro pares opcionais dependem das flags correspondentes no MCP e do suporte da API. As flags vêm desabilitadas por padrão. As chamadas especializadas exigem `matchId` inteiro positivo. O schema dos pares opcionais limita esse ID a 2.147.483.647. Resultados válidos incluem `result.structuredContent` e o JSON equivalente em uma entrada de texto de `result.content`. Todas as ferramentas retornam `cachedAt` e `cacheHit`. Quando presentes, `publicUrls` contém `en`, `pt` e `zh`, e `publicUrl` aponta para a variante inglesa.

## Contratos por ferramenta

### get_live_matches

Descobre partidas em andamento a partir de `GET /api/matches?status=Ongoing&take=…`. Aceita `limit` inteiro de 1 ao teto do plano, padrão mínimo entre 10 e o teto. Sem paginação. TTL padrão de 15 s por limite efetivo.

`matches[]` inclui `matchId`, `homeSymbol`, `awaySymbol`, `score` em pontos no formato casa x visitante, `status: "Ongoing"`, `elapsedMinutes`, o alias `minute`, `remainingMinutes`, `startTimeUtc`, `scheduledEndTimeUtc`, `scoreUpdatedAtUtc`, `pctA/B` em percentual e links. Datas e percentuais podem ser nulos. Array vazio representa uma consulta válida sem partidas elegíveis. Falha da API retorna erro de ferramenta.

### get_hot_matches

Cria uma lista curta na ordem de `GET /api/social/hot-matches`. Aceita `limit` inteiro de 1 ao teto do plano, padrão mínimo entre 5 e o teto, e `minHotScore` numérico inclusivo de 0 a 100, padrão 50. Use 0 para a busca mais ampla do feed. TTL padrão de 30 s para o feed compartilhado.

`matches[]` inclui `matchId`, símbolos das equipes, `score`, `status`, `minute` em minutos decorridos, `hotScore` (índice de atividade sem unidade, 0–100), `reason` do feed e links. O índice combina sinais como placar, proximidade, apostas, equilíbrio do pool e atividade recente. Uma lista vazia pode refletir o filtro. Falhas do feed retornam erro de ferramenta.

### get_match_stats

Consulta uma partida por `matchId` via `GET /api/matches/{id}` e `GET /api/matches/{id}/score-events`. TTL padrão de 15 s por partida e 300 s para `Completed` ou `Cancelled`.

- `match` informa ID, símbolos, IDs das equipes, `score`, `scoreA/B`, estado e `isFinished`, tempos UTC de início, fim, fim previsto e atualização do placar, minutos decorridos e restantes, `pctA/B` em percentual e `quoteVolumeA/B` na moeda de cotação. Também inclui regra de pontuação, contadores `candleBattleLeftWins/RightWins`, ID e símbolo do vencedor, motivo de encerramento e links. Datas, IDs, percentuais e volumes podem vir nulos conforme o campo.
- `pool` agrupa `totalPoolAmount` e `totalAmountTeamA/B` em SOL, `totalWalletCount` e `walletCountTeamA/B` em contagens, e `hasBetsOnBothSides`.
- `scoreEvents` tem `total`, `byRuleType`, `byTeam` e `recent` com até 20 entradas finais da lista recebida. Cada entrada contém `eventSequence`, `teamSymbol`, `ruleType`, `eventType`, `points`, `eventTimeUtc` e `description`.

Partida ausente ou falha em uma das leituras gera erro de ferramenta. Histórico vazio é válido. Para rounds confirmados do arcade, use Rounds.

### get_rankings

Compara equipes em partidas concluídas. Aceita `type` string opcional, padrão `teams`, único valor aceito após normalização, e `limit` inteiro de 1–100, padrão 20. `assets` e `agents` geram erro de ferramenta. A fonte é a página 1 de `GET /api/stats/teams`; o MCP pede ao menos dez entradas à API e recorta o limite. Não há parâmetro de página. TTL padrão de 60 s por limite.

Retorna `type: "teams"`, `totalItems` anterior ao recorte e `rankings[]` com posição, ID, símbolo, símbolo e nome de exibição, partidas, vitórias, derrotas, empates, taxa percentual de vitórias, média e total de pontos de arena, sequência, momentum e data UTC da última partida, que pode ser nula. Uma resposta incompleta da API pode deixar `draws` em 0 e `currentStreak` vazio. Falhas da API retornam erro de ferramenta.

### get_multiverse_forecast

Consulta o último cenário Monte Carlo persistido por `matchId` na leitura protegida `GET /api/v1/futures-multiverse/{id}`. Compartilha TTL fixo de 10 s por partida com Distribution.

A saída traz ID, ativos, estado, `isFinished`, links, `disclaimer`, `availability`, `freshness` e `forecast`. Em `forecast`, o modelo e a versão descrevem a simulação, `horizonMinutes`, `historicalWindowMinutes` e `candleIntervalMinutes` estão em minutos, e `minimumAdvantagePercentagePoints` é a diferença mínima de retorno para vitória simulada. `totalUniverses` conta cenários. `sourceType` é `live` ou `backtest`; `generatedAtUtc` e `targetAtUtc` distinguem geração e alvo. `probabilityA`, `probabilityB` e `probabilityDraw` são frações de 0 a 1. `no_forecast_yet` e `no_historical_forecast` retornam previsão e freshness nulos. Backtests e partidas encerradas são históricos. Em partidas em andamento, atingir o alvo ou exceder a idade configurada (180 s por padrão) torna o snapshot obsoleto. Ausência da partida ou falha de leitura/validação gera erro de ferramenta.

### get_universe_distribution

Usa a mesma fonte, entrada, disponibilidade e cache do Forecast. Acrescenta à previsão contagens de vitórias e empates, amostras alinhadas, média projetada de retorno e volatilidade do horizonte em percentuais, e correlação de −1 a 1. `charts` agrega histogramas de retorno e spread, até 24 faixas cada, e estatísticas por ativo e para a diferença A menos B. As distribuições têm média, desvio padrão, mínimo, P05, P50, P95 e máximo. O spread é medido em pontos percentuais, mesmo nos campos das distribuições com sufixo `Percent`. Previsões antigas podem trazer `charts: null`. Os dados são cenários simulados e servem à análise descritiva do modelo.

### get_whale_activity

Usa `matchId` e a leitura protegida do resumo Whale Ocean. TTL fixo de 10 s, compartilhado com Money Flow por partida. Retorna ID, `windowKind`, início inclusivo e fim exclusivo em UTC, `generatedAtUtc`, links, `freshness`, `interpretation`, `oceanControl` em percentuais de pontos visuais e `assets` com um ou dois ativos. Por ativo, informa símbolo, hora do último evento, contagens de eventos, lotes excluídos e parciais, cobertura financeira e de classificação, pontos visuais, dominância financeira quando disponível e contagens combinadas `large`, `shark`, `whale`. Campos de observação e cobertura podem estar nulos. A janela tem até 30 s e utiliza lotes retidos integralmente dentro dela. `final` é a última janela histórica. Em outras janelas, ausência de horário de evento significa `unavailable`; evento com mais de 15 s torna a leitura `stale`. Falhas ou snapshots inválidos retornam erro de ferramenta.

### get_money_flow

Usa a mesma entrada, janela, origem, cache e campos comuns de Whale Activity. Por ativo, entrega `categories.buy/sell`, com contagens `small`, `medium`, `large`, `shark` e `whale` no lugar de `largeTradeCounts`. `takerBuyQuote`, `takerSellQuote` e `netQuote` são decimais exatos codificados como strings em `quoteCurrency`. O líquido é compra menos venda. `takerBuyShare` e `takerSellShare` são frações 0–1. Cobertura financeira parcial pode trazer montantes, enquanto participações e dominância exigem cobertura financeira completa entre observações retidas. Compare montantes na mesma moeda de cotação.

### get_arena_pressure

Consulta `matchId` na leitura protegida Arena Pressure. TTL fixo de 10 s por partida, compartilhado com Market Dominance. Retorna ID, estado, `phase` (`live`, `reconstructed_final`, `unavailable`), `coverage` (`both_assets`, `partial`, `unavailable`), tempos UTC de geração, avaliação, observação e atualização do placar, links, `inputMode: "match_only"`, `interpretation`, `freshness`, lado dominante e diferença em pontos percentuais. Cada ativo informa símbolo, pressão visual (35–65 quando presente, total de 100 entre os dois), observação e origem (`currency_ticker` ou `match_metric_snapshot`). Parte dos dados pode ser nula. Uma observação pode bastar para a fórmula de fallback. Sem observações, a cobertura é indisponível. Em andamento, observações com mais de 120 s tornam a leitura obsoleta. Após conclusão, a pressão é reconstruída a partir de snapshots disponíveis até o fim. Falha ou snapshot inválido retorna erro de ferramenta.

### get_market_dominance

Mesma entrada, origem, TTL e condições de disponibilidade da pressão. Cada ativo acrescenta `variationPercent`, `quoteVolume24h` como string decimal do volume móvel de 24 horas e `quoteCurrency` (`USDT` quando presente). `components` contém `scoreA/B` em pontos de arena, símbolos do líder e do detentor do momentum, `competitiveness` e `effectiveHotScore` (índices de 38 a 96). Os componentes podem ser nulos. O cálculo usa somente os dados da partida com fallback de atividade e pode diferir da visualização Web enriquecida.

### get_candle_battle

Consulta resumo protegido dos rounds persistidos e do estado do feed por `matchId`. TTL fixo de 10 s por partida, separado do histórico. O resultado inclui ID, estado, símbolos esquerdo e direito, `scoreLeft/Right` em pontos de rounds confirmados, `result`, `winnerSymbol`, `final`, `feedStatus`, `phase`, rounds completos e esperados (0–18), round atual, cobertura, relógios, freshness, fonte `candle_battles_round_and_state` e links. Campos `*Ms` representam timestamps Unix em milissegundos e `*Seconds` representam duração. Resultado final exige estado persistido concluído e rounds contíguos completos em partida terminal. Resultados terminais são históricos e podem estar incompletos. Fora desse estado, feed sem observação fica indisponível e feed observado atrasado fica obsoleto; a API marca estado incompleto como atrasado após 120 s. Snapshot válido pode retornar resultado nulo. Falhas de leitura ou validação retornam erro de ferramenta.

### get_candle_battle_rounds

Exige token pessoal de carteira ou provisionado. Aceita `matchId`, `offset` inteiro 0–18 (padrão 0) e `limit` inteiro 1–50 (padrão 20). O MCP consulta e armazena por 10 s o histórico protegido, com até 18 rounds confirmados, e pagina localmente. Retorna campos do resumo e `offset`, `limit`, `nextOffset` e `rounds[]`. O próximo offset pode ser nulo e a página pode estar vazia.

Cada round inclui número, início, fim e confirmação em Unix ms, vencedor, `state: "confirmed"`, pontos 0 ou 1 de cada lado e placares acumulados, versão da regra e retornos percentuais dos candles. O vencedor recebe um ponto; empate rende zero pontos. Dados ausentes ou inconsistentes no upstream podem gerar erro de ferramenta.

As listas de campos, unidades e nulabilidade estão expandidas na [referência principal](INTEGRATION.md#tool-contracts), e os pares de requisição e resposta estão nos [exemplos](TOOL_EXAMPLES.md).

## Fluxos e glossário

1. **Descoberta.** Consulte Live para partidas em andamento ou Hot para destaques. Passe `matches[].matchId` para uma ferramenta especializada disponível em `tools/list`. **Match** é um confronto da arena; **Team** representa um ativo; **Market symbol** identifica seu ticker, como `BTCUSDT`; **Score** representa pontos segundo as regras da arena.
2. **Pressão e fluxo.** Comece por **Arena Pressure**, repartição gamificada, e **Whale Activity**, contagem de eventos agregados Binance Spot numa janela de até 30 s. **Ocean Control** é a proporção de pontos visuais por ativo, com pesos 1, 3, 8, 20 e 60 para as categorias de tamanho. Use **Money Flow** para volumes agressores nessa janela, na moeda de cotação, e **Market Dominance** para as entradas da pressão visual, que podem incluir volume móvel de 24 horas. Quantidade de eventos, montantes financeiros e entidades renderizadas têm unidades diferentes.
3. **Candle Battle.** Consulte a visão do arcade e confirme `final`. Um **Round** compara retornos de candles de cinco minutos e atribui um ponto ao vencedor. Use Rounds e siga `nextOffset` para os detalhes confirmados. Match Stats fornece placar geral, contadores de vitórias de candles e eventos de pontuação. Cada dado pertence à sua regra de pontuação.
4. **Futures Multiverse.** Leia modelo, horizonte, probabilidades simuladas e freshness. Use **Universe Distribution** para conferir contagens e dispersão. Cada universo é um cenário amostrado. Backtest é uma execução histórica do modelo. Probabilidades simuladas não garantem movimentos de mercado e não constituem recomendações financeiras.
5. **Estatísticas e rankings.** Use Match Stats para um confronto e Rankings para o histórico agregado. No código da API, partidas contam participações concluídas. O vencedor persistido determina vitória e derrota, com fallback para o placar concluído quando ausente. Empate equivale a nenhum vencedor resolvido. **Current Streak** conta resultados consecutivos iguais desde o mais recente, com `W`, `L` ou `D` seguido da contagem. **Momentum** é um rótulo da arena que usa taxa de vitórias, pontuação média e total, participações e atividade recente (datas UTC desde hoje menos 29 dias). O hotfix `b6bdb89f` preenche empates e sequência no ranking e no detalhe de equipe. A versão em produção e os campos efetivamente retornados pela API ainda precisam de confirmação.

## Cache, disponibilidade e limites

`cachedAt` é a hora do cache, distinta da hora de observação ou geração. `cacheHit: true` pode indicar cache já populado ou compartilhamento de uma leitura concorrente. `false` indica que a chamada buscou os dados. Os TTLs constam acima. O cache em memória tem 200 entradas por padrão. Apenas Multiverse traz `sourceType` e `forecast.generatedAtUtc`. Whale e Arena têm `generatedAtUtc` na raiz. Candle Battle usa `generatedAtMs`, `source`, `phase` e `coverage`. Os quatro contratos base não incluem um campo geral `freshness`. Ausência de dados significa falta de evidência na resposta, e pode haver atividade fora da cobertura observada.

| Escopo | Padrão configurável no código |
| --- | --- |
| Quota diária Public | 20 chamadas admitidas por bucket de origem e 300 globais |
| Quota diária Developer | 1.000 chamadas admitidas por token |
| Janela fixa Public | 30 requisições e 6 pedidos de ferramenta por minuto por bucket |
| Rate limit geral | 600 requisições por 60 s |
| Rate limit por origem | 60 por 60 s para chamadas sem credencial ou com falha de credencial |
| Rate limit autenticado | 120 por credencial por 60 s |
| Gerenciamento de carteira | 20 em `/auth` e 30 em `/tokens` por origem por 60 s |
| Concorrência na API | 8 leituras no total, até 2 públicas, espera padrão de 5 s por aquisição e timeout de requisição de 10 s |
| Resultados | Live e Hot Public têm teto padrão 10 (ajustável 1–50); Developer tem teto 50; Rankings, 100; Rounds, 18 confirmados |

A quota reinicia à meia-noite UTC. O acesso público pode compartilhar um bucket ou usar contabilidade pseudônima por origem. Rate limiting pode incidir sobre descoberta. Chamadas admitidas reservam quota antes de validar argumentos e consultar o cache, inclusive com HIT. Os valores do código não representam a configuração de produção. O portal lê limites ativos selecionados em GET `/access`.

## Respostas de erro

| Condição | Resposta |
| --- | --- |
| Bearer necessário ausente, inválido, expirado ou revogado | HTTP 401 e `{error: string}`. Expiração e revogação usam a mesma rejeição de credencial inválida |
| Origin inválido | HTTP 403 |
| Quota diária ou rate limiting | HTTP 429 com `Retry-After` em segundos. Rate limiting também pode informar `X-RateLimit-Limit` e `X-RateLimit-Remaining` |
| Método HTTP diferente de POST | HTTP 405 com `Allow: POST`, após passar pelos middlewares anteriores |
| Lote JSON-RPC | HTTP 400 e `{error: string}` |
| Headers de mídia ou mensagem inválidos | O SDK pode responder HTTP 406 ou 415 com JSON-RPC `-32000`, ou HTTP 400 com `-32700` para mensagem inválida. O parser HTTP pode rejeitar JSON malformado antes |
| Método JSON-RPC desconhecido | Erro JSON-RPC `-32601` do SDK |
| Ferramenta fora do catálogo da credencial ou argumentos inválidos | Normalmente HTTP 200 com `result.isError: true` e mensagem. O SDK encapsula o erro interno `-32602` no resultado da ferramenta |
| Partida inexistente, timeout, capacidade esgotada, falha temporária ou snapshot rejeitado | Resultado MCP com `isError: true`, normalmente HTTP 200. O status da API interna não é repassado como status da chamada MCP |
| Informação ausente ou parcial em resposta válida | `structuredContent` com lista vazia, campo nulo, cobertura ou disponibilidade conforme a ferramenta |

Leia primeiro o HTTP, depois `error` JSON-RPC, em seguida `result.isError` e por fim a cobertura. Respeite `Retry-After`.

## Idiomas e privacidade

A interface do portal oferece português e inglês. Métodos, schemas e descrições MCP usam inglês. Textos de feeds podem vir no idioma da fonte. Links Web oferecem `en`, `pt`, `zh`. Por exemplo, `BTCUSDT` contra `ETHUSDT` gera `/en/match/42/btc-vs-eth`; `币安人生USDT` contra `BTCUSDT` gera `/pt/partida/42/%E5%B8%81%E5%AE%89%E4%BA%BA%E7%94%9F-vs-btc`. O slug remove sufixos de cotação conhecidos e codifica o segmento. Preserve UTF-8 no JSON e use os links retornados diretamente. Schemas especializados que usam o validador de símbolo admitem letras e dígitos decimais do BMP, de 2 a 30 caracteres. Consulte ferramentas por ID numérico.

O GA4 opcional recebe `client_category`, `client_family` e `client_role` normalizados por requisição, além de eventos canônicos de execução com `cache_status` (`hit`, `miss`, `unknown`). User-Agent e `clientInfo` trazem declarações indicativas. Um nome reconhecido de indexador ou monitor não confirma consumo comercial. O GA4 recebe somente parâmetros permitidos, sem dados brutos de identificação. A auditoria SQLite usa o schema existente; as novas dimensões ficam nos logs estruturados e no GA4. O `client_id` compartilhado limita a interpretação de usuários únicos. A presença das novas dimensões em relatórios de produção aguarda confirmação. [Documentação de telemetria](PHASE_2.md)
