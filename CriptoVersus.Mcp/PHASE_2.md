# CriptoVersus MCP — Fase 2

## Arquitetura

O auditor grava os eventos no SQLite e registra os logs estruturados. Com a
exportação habilitada, o mesmo evento alimenta um mapeamento explícito que
enfileira somente valores normalizados. Um timer envia os lotes com o `fetch`
nativo do Node.js para o Measurement Protocol. Os eventos operacionais vão
diretamente ao logger. O SQLite continua sendo a fonte oficial e o exportador
consome somente eventos novos do processo servidor.

| Evento de auditoria | Evento GA4 | Resultado |
| --- | --- | --- |
| `mcp_initialize` | `mcp_initialize` | `success` |
| `mcp_tools_list` | `mcp_tools_list` | `success` |
| `tool_execution_succeeded` | `mcp_tool_success` | `success` |
| `tool_execution_failed` | `mcp_tool_error` | `error` |
| `auth_failure`, `wallet_auth_failed` | `mcp_auth_failed` | `denied` |
| `tool_forbidden` | `mcp_tool_forbidden` | `denied` |
| `quota_exceeded`, `public_quota_exceeded`, `public_global_quota_exceeded` | `mcp_quota_exceeded` | `limited` |
| `rate_limited` | `mcp_rate_limited` | `limited` |
| `token_created` | `mcp_token_created` | `success` |
| `token_revoked` | `mcp_token_revoked` | `success` |

Inicialização e descoberta refletem o registro da operação na auditoria.
Resultados de ferramentas vêm dos eventos específicos de execução e incluem
falhas MCP com HTTP 200 e `isError: true`. Eventos auxiliares de requisição,
upstream e cache ficam no fluxo de auditoria local. A CLI de administração roda
em outro processo, com auditoria local. Os eventos de token exportados são os
do servidor HTTP.

## Configuração

| Variável | Padrão | Valores |
| --- | --- | --- |
| `MCP_GA4_ENABLED` | `false` | `true` ou `false` |
| `MCP_GA4_MEASUREMENT_ID` | vazio | Measurement ID do fluxo web MCP, com prefixo `G-` |
| `MCP_GA4_API_SECRET` | vazio | Valor privado do Measurement Protocol para o mesmo fluxo |
| `MCP_GA4_BATCH_SIZE` | `20` | Inteiro de 1 a 25 |
| `MCP_GA4_FLUSH_INTERVAL_SECONDS` | `30` | Inteiro de 1 a 3.600 |
| `MCP_GA4_TIMEOUT_MS` | `3000` | Inteiro de 1 a 10.000 |
| `MCP_GA4_MAX_QUEUE_SIZE` | `500` | Inteiro de 1 a 10.000 |
| `MCP_GA4_CLIENT_ID` | vazio | Identificador técnico estável, no formato `<número>.<número>`, como `1234567890.1234567891` (exemplo), com até 64 caracteres |

O `client_id` representa a telemetria do servidor. Use um valor constante por
ambiente, independente dos consumidores. Gere dois componentes numéricos uma vez e preserve o valor entre reinicializações. Uma configuração inválida gera
`ga4_configuration_invalid` e deixa a exportação inativa. A classificação é
indicativa e usa declarações do cliente. Somente categorias fixas são
transmitidas. Credenciais, IPs e hashes, carteiras, IDs de requisição, texto
livre e conteúdo MCP ficam fora do payload.

## Definições personalizadas no GA4

Em **Administrador → Definições personalizadas**, cadastre dimensões de escopo
**Evento** com os seguintes parâmetros.

| Parâmetro | Valores |
| --- | --- |
| `access_mode` | `public`, `developer`, `admin`, `premium`, `unknown` |
| `tool_name` | Nome do catálogo, quando conhecido |
| `client_category` | `moonglade`, `agent_evidence_scanner`, `mcp_ad_measurement`, `mcp_discovery_measurement`, `chatgpt`, `claude`, `gemini`, `generic_mcp_client`, `unknown` |
| `client_family` | Família declarada, normalizada conforme a tabela abaixo |
| `client_role` | Finalidade indicativa da família, conforme a tabela abaixo |
| `result` | `success`, `error`, `denied`, `limited` |
| `cache_status` | `hit`, `miss`, `unknown` em resultados de ferramentas |
| `error_category` | `tool_error`, `tool_exception`, `protocol_rejected`, `authentication`, `forbidden`, `quota`, `rate_limit` |
| `traffic_type` | `production` ou `test` conforme `NODE_ENV`, `unknown` nos demais casos |
| `traffic_source_type` | `mcp_protocol` nos eventos do Measurement Protocol. O portal opcional usa `web_portal`. |

Cadastre `duration_ms` como métrica personalizada de duração em milissegundos.
Use a métrica nativa **Contagem de eventos** para volumes. Revise os filtros de
dados da propriedade, pois o GA4 também usa `traffic_type` para filtrar tráfego
interno. [Filtros de tráfego interno](https://support.google.com/analytics/answer/10104470)

## Famílias de clientes MCP

A família vem de um produto reconhecido no User-Agent ou do nome em
`clientInfo`. Um produto conhecido no User-Agent tem precedência. Um SDK
genérico cede ao nome reconhecido em `clientInfo`. Versões ficam fora das
dimensões. Em requisições posteriores à inicialização, a classificação usa o
User-Agent e o `clientInfo` ou a declaração em
`params._meta["io.modelcontextprotocol/clientInfo"]` da própria requisição.
A classificação é indicativa e autodeclarada. Uma credencial válida comprova
a autenticação da requisição. A categoria ampla de auditoria e o parâmetro
`client_category` mantêm seus vocabulários para compatibilidade.

| `client_role` | `client_family` |
| --- | --- |
| `registry` | `glama`, `talaria_catalog`, `mcp_index` |
| `health_monitor` | `mcpbeat`, `kitscout` |
| `discovery_probe` | `glimind_probe`, `alalanet_prober`, `glama_mcp_inspector`, `ainet_probe`, `posthog_mcp_registry_probe`, `addrbook_probe`, `toolvetprobe`, `everymcp_probe`, `faceabot`, `moonglade`, `mcp_discovery_measurement` |
| `reliability_monitor` | `lastseen_migration_watch`, `mcpwatch` |
| `vulnerability_scanner` | `vulnerability_scanner` |
| `search_crawler` | `oai_searchbot`, `googlebot` |
| `ai_client` | `coda_agent_runtime`, `chatgpt`, `claude`, `gemini`, `cursor`, `openai`, `opencode`, `cline`, `windsurf`, `continue`, `goose`, `zed`, `cherry`, `librechat`, `5ire` |
| `generic_client` | `generic_mcp_client` |
| `unknown` | `ranksharkbot`, `toolquorum`, `sealkeeperbot`, `mcptry`, `legion_tlog`, `brickblue`, `stackduke_mcp_scanner`, `mcp2_research`, `agent_evidence_scanner`, `mcp_ad_measurement`, `unknown` |

As novas dimensões aparecem nos logs estruturados e nos eventos GA4. A presença de `client_family` e `client_role` nos relatórios da propriedade de produção aguarda confirmação. Rótulos de indexador, monitor ou agente descrevem declarações de tráfego. A classificação comercial de consumidores exige evidência independente. O
SQLite continua com o schema atual e guarda os campos de auditoria existentes,
como `ua_category`. O `client_id` do exportador é compartilhado pelo
servidor. As métricas de usuários únicos do GA4, portanto, não medem
necessariamente consumidores MCP únicos.

Cruze as dimensões de evento com `access_mode`, `tool_name`, `result`,
`traffic_type` e `cache_status`. O resultado canônico da ferramenta contém
`cache_status` como `hit` ou `miss` quando a ferramenta informa `cacheHit`,
ou `unknown` quando esse dado está indisponível. Os eventos locais
`tool_cache_hit` e `tool_cache_miss` servem para diagnóstico.

## Ativação, validação e desativação

1. Localize o fluxo web MCP na propriedade e configure as variáveis de ambiente
   privadas do serviço. Use o Measurement ID do fluxo e a credencial criada
   nele em **Measurement Protocol API secrets**. Mantenha esses valores fora
   do Git e evite registrar a URL de envio.
2. Antes de habilitar a exportação, faça manualmente um POST com um payload
   sintético para `https://www.google-analytics.com/debug/mp/collect`. Passe
   `measurement_id` e `api_secret` a partir do ambiente privado, use
   `Content-Type: application/json` e adicione
   `"validation_behavior": "ENFORCE_RECOMMENDATIONS"` ao corpo. Use, por exemplo,
   `client_id` com o valor técnico e um item em `events` com
   `name: "mcp_tools_list"`, `params: { "access_mode": "public", "client_category": "unknown", "result": "success", "traffic_type": "test" }`.
   Confira se `validationMessages` está vazio. O endpoint de debug valida
   o esquema e seus eventos ficam fora dos relatórios. Confirme a credencial
   e o Measurement ID na configuração do fluxo. [Validação do Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4/validating-events?client_type=gtag)
3. Defina `MCP_GA4_ENABLED=true` e recrie o contêiner com o ambiente atualizado.
   Após um teste MCP autorizado, procure `ga4_initialized` e `ga4_batch_sent`.
   Confira posteriormente a contagem pelo nome do evento nos relatórios ou
   explorações da propriedade. HTTP 2xx indica recebimento HTTP. O
   processamento é confirmado pelos dados da propriedade.
   [Referência do Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4/reference?client_type=gtag)
4. Para desativar, defina `MCP_GA4_ENABLED=false` e recrie o contêiner com a
   mesma imagem. A inicialização desabilitada dispensa timer e chamadas
   externas.

## Limites e impacto esperado na VPS

A fila mantém até 500 eventos por padrão, mais até 20 em trânsito. O padrão
permite até um POST a cada 30 segundos e cerca de 40 eventos por minuto em
regime contínuo. O lote fica limitado a 25 eventos e existe um único envio
ativo. A fila cheia descarta novos eventos. Lotes que falham são descartados
sem reenvio. O encerramento interrompe o timer, cancela o envio ativo e
contabiliza a fila descartada. O processo de envio trabalha em memória e usa
apenas HTTPS de saída para o host do Google.

Os logs `ga4_batch_sent`, `ga4_batch_failed` e `ga4_events_dropped` permitem
comparar recebimentos HTTP, falhas e descartes. Os descartes são agregados
por intervalo e cumulativos por processo. As contagens do GA4 podem divergir
do SQLite por descartes, reinícios e processamento do Google. O horário
atribuído pelo GA4 pode refletir o envio do lote.

A integração mede eventos do servidor, sem sessões, visualizações ou
engajamento fabricados. Os relatórios de Tempo real e aquisição têm alcance
limitado para esse uso. Use a contagem de eventos por categoria e resultado.
Métricas de usuários ativos e sessões não medem bots distintos.
