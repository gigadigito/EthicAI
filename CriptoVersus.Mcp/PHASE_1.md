# CriptoVersus MCP — Relatório da Fase 1

## Diagnóstico e arquitetura

A Fase 0 já usa Express, Streamable HTTP sem sessão, autenticação Solana local, tokens individuais e administrativo, cache com deduplicação de requisições simultâneas e contadores SQLite. O lockfile fixa o SDK oficial em **1.29.0**, cujo protocolo mais recente declarado é **2025-11-25**. A revisão posterior apresentada na página principal fica fora da compatibilidade validada nesta fase. [Especificação MCP](https://modelcontextprotocol.io/specification/) · [Transporte 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

Public e Developer usam POST /mcp. O SDK responde em JSON e processa a notificação de inicialização. GET retorna 405 para indicar que este serviço não abre um SSE independente. Um Origin presente deve corresponder ao MCP_PUBLIC_BASE_URL. Clientes nativos podem omiti-lo. O catálogo central controla as ferramentas registradas para listagem e execução. Credenciais inválidas mantêm a rejeição com 401, sujeita aos limites contra floods.

| Ferramenta | Public, quando habilitado | Developer | Premium, reservado |
|---|---|---|---|
| get_live_matches | Sim | Sim | Sim |
| get_hot_matches | Sim | Sim | Sim |
| get_match_stats | — | Sim | Sim |
| get_rankings | — | Sim | Sim |

Public usa os GET existentes de /api/matches com status Ongoing e /api/social/hot-matches. Developer mantém também os GET de detalhe, eventos de pontuação e ranking de equipes. Premium reserva um nível de permissão. O portal em inglês e português consulta a flag real, mostra os limites ativos e permite copiar o endpoint. As fronteiras de rede e os serviços Web, API e Worker continuam conforme a arquitetura existente.

As configurações, exemplos com SDK anônimo e autenticado e comandos da CLI de emissão, listagem e revogação estão no [README](README.md).

## SQLite e auditoria

Uma migração transacional adiciona a coluna nullable mcp_tokens.expires_at. Tokens Solana preexistentes preservam o hash e têm expiração NULL. Tokens da CLI usam SHA-256 com domínio próprio. Isso impede seu reconhecimento pela Fase 0 em rollback. O SQLite mantém os arquivos auxiliares necessários à recuperação.

Uma transação imediata verifica e debita os contadores UTC de origem e global em tool_usage_daily. Discovery e chamadas desconhecidas ou proibidas não criam linhas de consumo público. A manutenção remove dias antigos conforme a retenção. Falha no débito impede a execução, enquanto a escrita de auditoria opera em melhor esforço. Os eventos informam modalidade, identificação declarada, classificação indicativa, duração e resultado conforme aplicável. Uma futura integração GA4 pode consumir eventos normalizados e agregados, excluindo campos declarados livres, credenciais e pseudônimos de origem.

## Origem, capacidade e riscos remanescentes

Com zero hops confiáveis, todos os clientes públicos compartilham o orçamento de origem. Uma única origem pode esgotá-lo até o próximo reset. Antes de atribuir limites individuais, valide em ambiente controlado a cadeia Cloudflare → Nginx Proxy Manager → MCP, restrinja o acesso direto ao proxy de origem e limite os pares na rede Docker. Higienize e reconstrua o encaminhamento usando dados de saltos confiáveis. Confirme que cabeçalhos do consumidor não alteram o endereço selecionado antes de ajustar o número de hops e configurar um segredo HMAC estável. A cota global se aplica em ambos os modos. A topologia real segue pendente de validação.

A CPU terá trabalho adicional de transporte, validação e escrita SQLite. A RAM adicional cobre contadores de minuto e espera no semáforo público. Duas consultas públicas simultâneas por padrão ocupam o semáforo total, limitado a oito por padrão. O limite de 300 admissões públicas por dia permite até 301 linhas novas de consumo diário, contando o total global. A auditoria conserva retenção, corte periódico de linhas e rotação Docker. SQLite reutiliza páginas sem necessariamente reduzir o arquivo. Estas são estimativas e limites de projeto. As medições de CPU, RAM e latência no destino seguem pendentes.

A configuração é para um container, pois os limites de minuto, cache e semáforos são locais. Réplicas exigiriam coordenação. Os testes com o SDK usam um MCP real e um upstream HTTP local controlado. A validação do proxy, dos dados de produção e de clientes distribuídos de terceiros faz parte do rollout.

## Verificação

| Checagem | Resultado |
|---|---|
| npm run build | Aprovado |
| npm run lint | Aprovado |
| npm test | 61 aprovados, incluindo os 52 existentes e 9 novos |
| SDK oficial 1.29.0 | Inicialização e notificação, ping, listagem, execução das duas ferramentas Public, bloqueio da chamada direta de estatísticas e rejeição por quota. Tokens Solana e administrativo listaram as quatro ferramentas |
| SQLite e CLI | Migração a partir da Fase 0, preservação de token Solana, emissão sem carteira, expiração, revogação e leitura das quotas em nova instância |
| Portal | Sintaxe JavaScript e endpoint de estado verificados localmente. Revisão visual em navegador pendente |
| git status e git diff --check | Alterações limitadas ao MCP e à documentação de arquitetura e operação |

## Publicação, ativação e rollback

A [checklist](DEPLOY_CHECKLIST.md) cobre backup consistente, publicação inicial com Public desabilitado e recriação do container sem build para alternar a flag. Para rollback imediato, desabilite a flag. Para rollback de código, restaure a imagem anterior mantendo o SQLite quando íntegro. Restaure o backup apenas para recuperação do banco, considerando a perda de emissões, revogações e consumo desde o snapshot. Operações na VPS e publicação dependem de revisão.

## Proposta de OAuth

Adotar um servidor de autorização OAuth 2.1 mantido e usar o MCP como resource server. Preservar o fluxo anônimo e avaliar uma rota protegida ou upgrade explícito para clientes que iniciam descoberta OAuth após 401. Um cliente que recebe sucesso anônimo no initialize não inicia OAuth automaticamente nesse ponto.

Publicar Protected Resource Metadata (RFC 9728) com resource canônico e authorization_servers somente após ter um provedor operacional. Anunciar a URL efetiva em WWW-Authenticate para 401 e indicar escopos necessários em desafios de autorização insuficiente conforme a revisão MCP escolhida. O provedor deve publicar Authorization Server Metadata (RFC 8414 ou descoberta OIDC), usar Authorization Code com PKCE S256 para clientes públicos e validar redirecionamentos cadastrados.

Vincular o token ao resource do MCP. Validar emissor, assinatura ou introspecção, expiração, audience e escopos de leitura. Mapear escopos para o catálogo e aplicar quotas por identidade e plano. Usar access tokens de curta duração, rotação de refresh tokens e revogação por introspecção ou mecanismo equivalente. O MCP valida o token e usa seu próprio canal para a API. Testar descoberta, PKCE, troca de recurso, 401/403, expiração e revogação com clientes reais antes de anunciar suporte. [Autorização MCP 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

## Arquivos

- Transporte, planos e ferramentas em src/app.ts, src/config.ts, src/mcp/, src/tools/, src/http/criptoversusClient.ts e src/utils/rateLimit.ts.
- Credenciais, persistência e auditoria em src/auth/tokenAuth.ts, src/tokenCli.ts, src/db/ e src/audit/.
- Portal e estado público em src/public/ e src/routes/webRoutes.ts.
- Comandos e verificação em package.json, test/publicAccess.test.ts e test/helpers/testApp.ts.
- Configuração e operação em .env.example, README.md, DEPLOY_CHECKLIST.md, DEPLOY_VPS.md, ARCHITECTURE.md e CMD_SUBIR.txt.
