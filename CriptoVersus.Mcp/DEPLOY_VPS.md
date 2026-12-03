# Deploy manual na VPS

Este projeto foi preparado para deploy manual posterior.

Nenhum comando desta entrega acessa ou altera a sua VPS automaticamente.

> **Publicacao da Fase 1:** seguir o procedimento completo em
> [`DEPLOY_CHECKLIST.md`](DEPLOY_CHECKLIST.md) — verificacao do Git, backup
> consistente do SQLite (WAL), build, validacao das quatro ferramentas,
> verificacao de auditoria, ativacao da flag e rollback. Os passos abaixo continuam validos como
> referencia rapida da estrutura do stack.

## 1. Copiar ou atualizar o codigo

Opcao A, copiar apenas a pasta do MCP:

```bash
cd /home/admin/stacks
mkdir -p criptoversus-mcp
cd criptoversus-mcp
```

Depois copie o conteudo de `CriptoVersus.Mcp/`.

Opcao B, usar o repositorio inteiro:

```bash
cd /home/admin/stacks
cd <repositorio>/CriptoVersus.Mcp
```

## 2. Preparar `.env`

```bash
cp .env.example .env
nano .env
```

Defina pelo menos:

```env
CRIPTO_VERSUS_API_BASE_URL=http://criptoversus-api:8080
MCP_PUBLIC_BASE_URL=https://mcp.criptoversus.com
MCP_AUTH_TOKEN=SEU_TOKEN_INDIVIDUAL
MCP_TOKEN_DB_PATH=/data/criptoversus-mcp.sqlite
MCP_TOKEN_PREFIX=cv_mcp_
MCP_TOKEN_DEFAULT_DAILY_LIMIT=1000
PORT=8787
NODE_ENV=production
```

## 3. Subir o container

```bash
docker compose up -d --build
docker compose logs -f --tail 100 criptoversus-mcp
docker ps
```

## 4. Persistencia

O `docker-compose.yml` monta:

```text
./data:/data
```

O banco SQLite de tokens fica em:

```text
/data/criptoversus-mcp.sqlite
```

## 5. Validacao manual

Health:

```bash
curl http://127.0.0.1:8787/health
```

Resposta esperada:

```json
{
  "status": "ok",
  "name": "criptoversus-mcp",
  "version": "0.1.0"
}
```

Teste com um token individual descartável:

```bash
curl -X POST "http://127.0.0.1:8787/mcp" \
  -H "Authorization: Bearer SEU_TOKEN_INDIVIDUAL" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\",\"params\":{}}"
```

## 6. Nginx Proxy Manager

Configurar:

- Domain: `mcp.criptoversus.com`
- Forward Host: `criptoversus-mcp`
- Forward Port: `8787`
- WebSocket Support: `ON`
- SSL: `Let's Encrypt`
- Force SSL: `ON`

## 7. Fluxo esperado em producao

- usuario acessa `https://mcp.criptoversus.com/`
- conecta Phantom
- assina o challenge
- gera um token `cv_mcp_*`
- usa esse token em Claude, Cursor ou OpenHands
- pode listar e revogar o token depois

## Acesso Public

O primeiro rollout da Fase 1 usa `MCP_PUBLIC_ENABLED=false`. Use a etapa 5.9 de [DEPLOY_CHECKLIST.md](DEPLOY_CHECKLIST.md) para ativar e desativar sem build. Mantenha a porta MCP somente na rede Docker existente e preserve o acesso da API a partir do MCP. O primeiro rollout compartilha limites entre origens públicas até que a cadeia de proxies seja validada.
