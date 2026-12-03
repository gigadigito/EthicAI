# CriptoVersus MCP — Fase 3

## Diagnóstico

O MCP já servia o portal com Express, assets em `src/public`, gerenciamento de
tokens pessoais via carteira Solana, cópia do endpoint e política pública em
`GET /access`. O protocolo usa `POST /mcp` com Streamable HTTP. Os metadados de
implementação vêm de `serverName` e `serverVersion`, expostos por `/health` e
pela resposta de `initialize`. A versão configurada no repositório e anunciada
pelo serviço público é `0.1.0`.

Na checagem pública de 3 de dezembro de 2026, `/robots.txt` respondeu HTTP 200,
`/sitemap.xml`, `/llms.txt` e `/server.json` retornaram 404, e a busca por
`com.criptoversus/mcp` no Registry retornou zero resultados. O repositório do
MCP não continha esses quatro arquivos antes da Fase 3. O portal já existente
foi reaproveitado com sua folha de estilos e o JavaScript da carteira.

## URLs preparadas

| URL | Uso |
| --- | --- |
| https://mcp.criptoversus.com/ | Guia de conexão e ferramentas, metadados SEO e gerenciamento de tokens |
| https://mcp.criptoversus.com/robots.txt | Preferências de rastreamento e local do sitemap |
| https://mcp.criptoversus.com/sitemap.xml | URL canônica e indexável do portal |
| https://mcp.criptoversus.com/llms.txt | Guia em inglês para agentes |
| https://mcp.criptoversus.com/server.json | Mesmo arquivo `src/public/server.json` preparado para publicação |
| https://mcp.criptoversus.com/mcp | Endpoint Streamable HTTP |

O portal e o guia descrevem a política efetiva com os valores já usados
pelo processo. Na checagem pública, `/access` anunciou 20 chamadas por dia UTC
por origem ou orçamento compartilhado, 300 globais, 6 chamadas de ferramentas
e 30 requisições por minuto, até 10 resultados públicos e 1.000 chamadas por
dia UTC como limite padrão de tokens pessoais. Os clientes consultam
`tools/list` para obter os schemas do nível de acesso em uso. Os limites podem
ser menores por disponibilidade dos orçamentos compartilhados.

O robots.txt é uma orientação de rastreamento. Os controles de acesso
continuam no servidor. O sitemap lista apenas a página canônica indexável.
O guia para agentes e o manifesto também são acessíveis por links no portal.

## MCP Registry oficial

O manifesto usa o [schema oficial de 2025-12-11](https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json)
recomendado pelo [guia de publicação](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/quickstart.mdx).
Ele descreve um servidor remoto sem pacote e apresenta o transporte
`streamable-http`. As duas ferramentas públicas funcionam sem cabeçalho de
autenticação quando o acesso público está habilitado. O namespace
`com.criptoversus/mcp` corresponde à comprovação de controle do domínio
`criptoversus.com`.

Execute as etapas de publicação somente após aprovação.

1. Instale o binário oficial [mcp-publisher](https://github.com/modelcontextprotocol/registry/releases).
   No diretório `CriptoVersus.Mcp/src/public`, rode `mcp-publisher validate`.
   Confira se a versão do manifesto equivale à de `/health` e `initialize`.
   Após o deploy aprovado, confira também se `GET /server.json` retorna o mesmo
   arquivo e se `initialize` e `tools/list` anônimos funcionam no endpoint público.
2. Em ambiente de manutenção autorizado, fora do repositório, gere um par
   Ed25519 dedicado com OpenSSL 3, por exemplo
   `openssl genpkey -algorithm Ed25519 -out "$KEY_FILE"`, com `KEY_FILE` em
   um diretório privado com acesso restrito. Extraia os 32 bytes da
   chave pública em Base64 com
   `openssl pkey -in "$KEY_FILE" -pubout -outform DER | tail -c 32 | base64`.
3. No provedor DNS, crie no **apex** de `criptoversus.com` (normalmente `@`)
   um TXT no formato `v=MCPv1; k=ed25519; p=<chave-pública-em-base64>`.
   Confira a propagação com `dig +short TXT criptoversus.com`. Em uma
   rotação, coordene a remoção apenas do registro MCP anterior.
4. Passe a chave Ed25519 privada hexadecimal pelo ambiente temporário do
   comando. O exemplo abaixo pressupõe um shell POSIX e usa o mesmo
   `KEY_FILE` privado do passo anterior.
   [Autenticação DNS oficial](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/authentication.mdx#dns-authentication)

   ```sh
   MCP_PRIVATE_KEY="$(openssl pkey -in "$KEY_FILE" -noout -text |
     sed -n '/priv:/,/pub:/p' | sed '1d;$d' | tr -d ' :\n')" \
     mcp-publisher login dns --domain criptoversus.com
   ```

5. Em `CriptoVersus.Mcp/src/public`, rode `mcp-publisher publish` com o arquivo
   validado. Confirme o nome, a versão e o endpoint na
   [busca do Registry](https://registry.modelcontextprotocol.io/?q=com.criptoversus%2Fmcp).
   Encerre a sessão local com `mcp-publisher logout`. Mantenha material de
   assinatura fora do repositório e dos logs.

## Checklist dos diretórios

Use **CriptoVersus MCP**, portal **https://mcp.criptoversus.com/**, endpoint
**https://mcp.criptoversus.com/mcp**, tipo **Streamable HTTP**, idioma **English**
e categoria **Finance** ou **Cryptocurrency**, conforme disponível. Use o
modo anônimo para a verificação das duas ferramentas públicas. Declare que
um token pessoal libera estatísticas detalhadas e classificações.

**Descrição curta em inglês**

> Read-only live crypto battles, trending matchups, match statistics, and team rankings.

**Descrição para listagens com mais espaço**

> CriptoVersus turns cryptocurrency market performance into head-to-head
> matches. Explore live scores and trending matchups without an account.
> Connect with a personal bearer token for match statistics and team standings.
> All tools are read-only and describe match performance.

| Diretório | Importação do Registry | Procedimento após aprovação |
| --- | --- | --- |
| [MCP Registry oficial](https://registry.modelcontextprotocol.io/) | Fonte do manifesto público | Validar e publicar via `mcp-publisher` com DNS conforme acima. |
| [Glama](https://glama.ai/mcp/faq) | Sim, sincronização de conectores Streamable HTTP a cada hora | Aguardar a importação, localizar o conector e reivindicar a listagem. O formulário **Add Server → Hosted endpoint** é a alternativa manual quando necessário. |
| [PulseMCP](https://www.pulsemcp.com/submit) | O diretório promete importar registros quando retomar as submissões | Publicar no Registry e aguardar a retomada. A página de submissão informa que novas entradas e alterações estão pausadas. |
| [Smithery](https://www.smithery.ai/future) | Importação automática para a lista curada sem confirmação | Localizar a entrada pelo nome ou endpoint. Se ausente, pedir à curadoria da Smithery/Arcade, pelos [canais comunitários oficiais](https://docs.arcade.dev/en/resources/contact-us), a inclusão da URL direta com a descrição acima. O anúncio oficial informa o encerramento do proxy, das contas e da API em 31 de outubro de 2026. O fluxo antigo de publicação via CLI fica fora deste procedimento. |
| [MCP.so](https://mcp.so/submit?type=remote-server) | Importação automática sem confirmação | Procurar a entrada e seu endpoint antes de enviar. O formulário **Remote Server** solicita nome e URL e exibe apenas envio pago. Aguardar uma opção gratuita confirmada antes de cadastrar. |
| [Awesome MCP Servers](https://github.com/punkpeye/awesome-mcp-servers/blob/main/CONTRIBUTING.md) | Via revisão de PR | A lista principal direciona serviços remotos para [Awesome Remote MCP Servers](https://github.com/punkpeye/awesome-remote-mcp-servers/blob/main/CONTRIBUTING.md). Após a listagem na Glama, preparar o backlink no portal aprovado, obter o badge do conector existente e abrir PR na categoria adequada. Incluir o endpoint, o badge, o link do portal com o backlink e a descrição curta. O CI verifica o handshake e o badge. |

## Analytics e verificação

Use as contagens de eventos no GA4 por semana ou mês, com `traffic_type` de
produção. Segmente por `access_mode`, `tool_name` e `client_category` quando
disponíveis. Compare com o SQLite, fonte oficial, no mesmo intervalo UTC,
observando a retenção, descartes da fila de GA4 e atraso dos relatórios.

| Etapa | Eventos para acompanhar |
| --- | --- |
| Descoberta do protocolo | `mcp_initialize`, `mcp_tools_list` |
| Uso das ferramentas | `mcp_tool_success`, `mcp_tool_error` |
| Rejeições e limites | `mcp_auth_failed`, `mcp_tool_forbidden`, `mcp_quota_exceeded`, `mcp_rate_limited` |

As categorias vêm de declarações do cliente e são indicativas. Uma
credencial válida confirma o acesso, sem confirmar a identidade do agente
declarado. Contagens de eventos descrevem operações do MCP. O GA4 usa o
identificador técnico do servidor e não mede agentes únicos por sessões ou
usuários. Consultas GET aos arquivos de descoberta não consomem quotas de
ferramenta e não geram os eventos GA4 de protocolo. O crescimento de tráfego
de diretórios pode aparecer como inicializações e listagens, sem atribuição
direta a um diretório específico. Consulte [PHASE_2.md](PHASE_2.md).

Antes da publicação, valide os quatro documentos e o portal em HTTPS e
compare o robots.txt servido pelo proxy com o arquivo da aplicação, pois já
havia uma resposta nessa URL antes da implementação. Confirme os dois
catálogos de ferramentas com e sem token e confira as políticas reais em
`/access`. Indexação, importação e aprovação dependem de cada diretório.
