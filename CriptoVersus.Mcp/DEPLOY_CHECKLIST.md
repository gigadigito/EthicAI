# CriptoVersus MCP — Procedimento de Publicação (Fase 1)

Procedimento manual e seguro para publicar **somente** o MCP na VPS.
Revisão de `DEPLOY_VPS.md` e `CMD_SUBIR.txt`. **Não executar sem autorização explícita.**

Premissas de segurança:

- Publicar exclusivamente o serviço `criptoversus-mcp`. Não tocar em API, Worker, Web ou PostgreSQL.
- Não alterar configuração do Nginx Proxy Manager, Cloudflare ou firewall.
- Não imprimir nem copiar segredos. O `.env` da VPS não deve ser lido ou alterado, exceto
  para adicionar variáveis novas com valores aprovados (todas têm defaults seguros — esta
  publicação funciona sem alterar o `.env`).
- Fazer rollback ao primeiro sinal de falha em qualquer verificação.

---

## 1. Pré-verificação (fora da VPS)

```bash
# Árvore limpa e commit identificado
git status --short
git log -1 --oneline        # registrar o hash do commit a publicar
git rev-parse HEAD          # registrar o SHA completo
```

- Confirmar que `CriptoVersus.Mcp/dist/` e `dist-test/` **não** estão versionados.
- Confirmar localmente antes do deploy:

```bash
cd CriptoVersus.Mcp
npm ci
npm run build
npm run lint
npm test
```

Registrar a contagem e o resultado de todos os testes.

---

## 2. Backup consistente do SQLite (WAL)

O SQLite pode ter WAL ativo (`-wal`, `-shm`). Nunca copiar apenas o arquivo `.sqlite`
com o container rodando.

### Opção A — backup online consistente (preferível, sem downtime)

```bash
cd /home/admin/stacks/criptoversus-mcp
sqlite3 data/criptoversus-mcp.sqlite ".backup 'data/backup/criptoversus-mcp-$(date +%Y%m%d-%H%M%S).sqlite'"
```

O comando `.backup` do `sqlite3` inclui o estado transacionado do WAL.

### Opção B — backup frio (com parada curta)

```bash
cd /home/admin/stacks/criptoversus-mcp
docker compose stop criptoversus-mcp
mkdir -p data/backup
cp data/criptoversus-mcp.sqlite data/criptoversus-mcp.sqlite-wal data/criptoversus-mcp.sqlite-shm data/backup/ 2>/dev/null || true
docker compose start criptoversus-mcp
```

Copiar o backup para fora da VPS antes de prosseguir.

---

## 3. Atualização do código e build

```bash
cd /home/admin/stacks/criptoversus-mcp
git fetch origin
git status --short          # registrar qualquer alteração local pré-existente
git merge --ff-only <SHA-APROVADO>   # preferir fast-forward; se não for possível,
                                     # usar: git switch --detach <SHA-APROVADO>
git log -1 --oneline        # confirmar o commit aplicado
docker compose build criptoversus-mcp
```

Não usar `git reset --hard`. Alterações locais não relacionadas fora de
`CriptoVersus.Mcp/` devem ser preservadas em qualquer cenário.

---

## 4. Publicação exclusiva do MCP

```bash
docker compose up -d criptoversus-mcp
docker compose ps           # status: Up
```

Nenhum outro serviço deve ser reiniciado.

---

## 5. Verificações pós-publicação

### 5.1 Health check

```bash
curl -sS https://mcp.criptoversus.com/health
# esperado: {"status":"ok","name":"criptoversus-mcp","version":"0.1.0"}
```

### 5.2 Autenticação com acesso público desativado

```bash
curl -sS -o /dev/null -w "%{http_code}\n" -X POST https://mcp.criptoversus.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
# esperado: 401
```

### 5.3 Autenticação com token de teste

Usar um token de teste gerado no portal (nunca o token admin em comandos visíveis):

```bash
curl -sS -X POST https://mcp.criptoversus.com/mcp \
  -H "Authorization: Bearer $TOKEN_TESTE" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
# esperado com os quatro pares opcionais desativados: 4 ferramentas base
```

### 5.4 Teste das quatro ferramentas

```bash
# get_live_matches
curl -sS -X POST https://mcp.criptoversus.com/mcp \
  -H "Authorization: Bearer $TOKEN_TESTE" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_live_matches","arguments":{"limit":5}}}'

# get_hot_matches
curl -sS -X POST https://mcp.criptoversus.com/mcp \
  -H "Authorization: Bearer $TOKEN_TESTE" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_hot_matches","arguments":{"minHotScore":0,"limit":5}}}'

# get_match_stats (usar matchId existente; inexistente retorna result.isError no MCP)
curl -sS -X POST https://mcp.criptoversus.com/mcp \
  -H "Authorization: Bearer $TOKEN_TESTE" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"get_match_stats","arguments":{"matchId":1}}}'

# get_rankings
curl -sS -X POST https://mcp.criptoversus.com/mcp \
  -H "Authorization: Bearer $TOKEN_TESTE" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"get_rankings","arguments":{"type":"teams","limit":5}}}'
```

Esperado: respostas JSON-RPC com `result` (ou `isError` com mensagem clara quando a API
não tiver dados); nunca stack traces.

### 5.5 Verificação das migrations (SQLite local)

```bash
docker compose exec criptoversus-mcp node -e "
const db = require('better-sqlite3')('/data/criptoversus-mcp.sqlite');
console.log(db.prepare(\"SELECT name FROM sqlite_master WHERE type='table' ORDER BY name\").all());
"
# esperado: inclui auth_challenges, audit_events, mcp_tokens, tool_usage_daily, wallet_sessions
```

### 5.6 Verificação dos logs

```bash
docker logs --since 10m criptoversus-mcp | grep '"event":"server_started"'
docker logs --since 10m criptoversus-mcp | grep '"event":"mcp_request_completed"'
docker logs --since 10m criptoversus-mcp | grep '"event":"tool_execution_succeeded"'
# eventos de credenciais (identificadores internos apenas):
docker logs --since 1h criptoversus-mcp | grep -E '"event":"(wallet_auth_succeeded|wallet_auth_failed|token_created|token_revoked)"'
# conferir que NENHUMA linha contém tokens, assinaturas ou endereços de carteira:
docker logs --since 10m criptoversus-mcp | grep -iE 'cv_mcp_|cv_session_|Bearer ' && echo "VAZAMENTO" || echo "ok"
```

Cada evento de requisição traz `ipHash` (hash truncado do IP resolvido — nunca o endereço
em claro), útil para verificar a cadeia de proxies e analisar abuso.

### 5.7 Cadeia de proxies (Cloudflare → Nginx Proxy Manager → MCP)

Executar os comandos de verificação documentados no `README.md` (seção
"Verifying the chain"): confirmar que o container não publica porta no host, testar se o
origem NPM é alcançável diretamente pela Internet e validar com `X-Forwarded-For` forjado
que o `ipHash` nunca acompanha o valor falsificado enquanto `MCP_TRUST_PROXY_HOPS=0`.

### 5.8 Rate limiting e quota (sanidade)

Repetir `tools/list` acima do limite em sequência e confirmar `HTTP 429` com `Retry-After`
e evento `rate_limited` nos logs.

---

## 5.9 Publicação e ativação da Fase 1

1. Publicar primeiro com `MCP_PUBLIC_ENABLED=false` no arquivo de ambiente protegido. Preservar o volume SQLite e manter `MCP_TRUST_PROXY_HOPS=0` enquanto a cadeia de origem estiver pendente.
2. Confirmar `/access` com Public desabilitado, POST anônimo com 401 e as quatro ferramentas usando um token individual e um cliente MCP Streamable HTTP. Emitir, listar e revogar um token descartável pela CLI em terminal protegido. Conferir a auditoria.
3. Após revisão, definir `MCP_PUBLIC_ENABLED=true` e executar `docker compose up -d --no-build --force-recreate criptoversus-mcp`. A recriação recarrega o arquivo de ambiente. Reiniciar o mesmo container mantém as variáveis anteriores.
4. Conferir `/access` e o portal, conectar o SDK/Inspector sem Authorization, listar e chamar as duas ferramentas e confirmar o bloqueio de uma chamada direta a `get_match_stats`. Conferir HTTP 401 com credencial inválida, HTTP 403 com Origin estrangeiro e o limite público registrado na auditoria. Confirmar o fluxo Developer em paralelo.
5. Para desativação imediata, definir `MCP_PUBLIC_ENABLED=false` e repetir a recriação sem build. Confirmar 401 no POST anônimo e o estado desabilitado no portal. As quotas persistidas permanecem até a retenção.

## 6. Rollback (sem descartar alterações locais não relacionadas)

Ao primeiro sinal de falha em qualquer verificação acima, restaurar **apenas** o conteúdo
do MCP a partir do SHA anterior registrado na etapa 1, preservando o restante da árvore:

```bash
cd /home/admin/stacks/criptoversus-mcp
git restore --source=<SHA-ANTERIOR> --worktree -- CriptoVersus.Mcp/
git log -1 --oneline        # o histórico permanece intacto (sem reset)
docker compose build criptoversus-mcp
docker compose up -d criptoversus-mcp
# repetir health check + teste de autenticação
```

Alternativa equivalente: `git switch --detach <SHA-ANTERIOR>` quando não houver alterações
locais não commitadas em `CriptoVersus.Mcp/`. Evitar `git reset --hard` — ele descarta
alterações locais não relacionadas.

Se necessário, restaurar o SQLite (parar o container antes):

```bash
docker compose stop criptoversus-mcp
cp data/backup/criptoversus-mcp-<DATA>.sqlite data/criptoversus-mcp.sqlite
rm -f data/criptoversus-mcp.sqlite-wal data/criptoversus-mcp.sqlite-shm
docker compose start criptoversus-mcp
```

O rollback da imagem pode conservar o SQLite migrado. A coluna nullable `mcp_tokens.expires_at` preserva tokens Solana. O hash com domínio próprio impede o reconhecimento de tokens da CLI pelo runtime anterior, inclusive tokens expirados. Com a imagem da Fase 1 restaurada, esses tokens voltam a obedecer seus metadados. Restaure backup somente se houver problema no SQLite e após avaliar a perda de emissões, revogações e consumo posteriores ao snapshot.

---

## 7. Observações

- A rotação de logs (`json-file`, 10 MB × 3) passa a valer a partir do próximo
  `docker compose up` com o compose atualizado.
- `MCP_TRUST_PROXY_HOPS` permanece `0` nesta publicação. Não habilitar confiança em
  cabeçalhos encaminhados antes de validar a cadeia na infraestrutura (ver README).
  A ausência de porta Docker publicada não garante, isoladamente, que o Nginx Proxy
  Manager de origem não seja alcançável diretamente pela Internet.
- Nenhuma variável nova é obrigatória: todos os valores têm defaults seguros.
- Artefatos gerados (`CriptoVersus.Mcp/dist/`, `dist-test/`) não são mais versionados;
  a imagem Docker compila o TypeScript no estágio `build` a partir de um checkout limpo.

## Telemetria GA4 opcional

- [ ] Validar o esquema de um lote sintético com `/debug/mp/collect`, conforme [PHASE_2.md](PHASE_2.md).
- [ ] Cadastrar dimensões e métricas na propriedade GA4. Na fase 4.6.5, cadastrar `client_family` e `client_role` no escopo Evento e confirmar sua presença em relatórios após processamento de tráfego legítimo.
- [ ] Se a exportação for aprovada, configurar o fluxo MCP no ambiente privado do
  serviço e recriar o contêiner preservando suas duas redes.
- [ ] Verificar `ga4_initialized`, os contadores locais de envio e descarte e,
  depois do processamento, a presença de eventos nos relatórios.
- [ ] Para desativar, definir `MCP_GA4_ENABLED=false` e recriar o contêiner.

## Candle Battles (Fase 4.5)

- [ ] Fazer backup dos artefatos e configurações da API e do MCP e do SQLite do MCP.
- [ ] Publicar a API e depois o MCP com as respectivas flags desabilitadas.
- [ ] Validar as duas rotas em staging com chave descartável, peer autorizado e não autorizado, caminhos variantes e cabeçalhos encaminhados falsificados.
- [ ] Verificar o bloqueio externo de `/internal/candle-battle` e reconfirmar o IP de transporte após recriar o MCP.
- [ ] Ativar API antes do MCP. Confirmar 6 ferramentas públicas e 12 com token pessoal quando todos os opcionais estiverem ativos.
- [ ] Conferir partida ao vivo, encerrada, incompleta, paginação, auditoria por ferramenta, quotas e uso de CPU, RAM e PostgreSQL.
- [ ] Confirmar o procedimento de rollback em [Candle Battle operations](CANDLE_BATTLE_OPERATIONS.md).

## Contratos e documentação (Fase 4.6.6)

- [ ] Conferir o [guia em inglês](INTEGRATION.md), o [guia em português](INTEGRATION.pt-BR.md) e os [exemplos JSON-RPC](TOOL_EXAMPLES.md) com o catálogo retornado por `tools/list` para cada credencial em homologação.
- [ ] Separar a verificação da versão implantada do MCP da confirmação do hotfix de ranking na API. O código local do hotfix é evidência de implementação.
- [ ] Confirmar flags e limites do ambiente alvo antes de anunciar disponibilidade. O manifesto do Registry identifica o endpoint e o transporte. As ferramentas habilitadas são descobertas com `tools/list`.

### Matriz de operação e fontes revisadas

Com todos os opcionais ativos, a instância anuncia até 6 ferramentas anônimas
quando Public está habilitado, 12 para token pessoal e 11 para Admin. O
registro em `src/mcp/serverFactory.ts` admite Admin nas ferramentas base, de
resumo e nos três agregados protegidos. `get_candle_battle_rounds` admite
somente tokens pessoais de carteira e provisionados. Quota diária Admin padrão
no código de 10.000 chamadas, separada da quota Developer.

| Fonte protegida | Consumidores MCP |
| --- | --- |
| `GET /api/v1/futures-multiverse/{matchId}` | Forecast e Distribution, apenas último snapshot |
| `GET /internal/whale-ocean/matches/{matchId}/summary` | Whale Activity e Money Flow |
| `GET /internal/arena-pressure/matches/{matchId}/summary` | Arena Pressure e Market Dominance |
| `GET /internal/candle-battle/matches/{matchId}/summary` e `/rounds` | Candle Battle e histórico confirmado |

O guia anterior cobria principalmente as quatro ferramentas base. A matriz do
README omitira Candle Battle, e a verificação antiga tratava o 404 upstream
de Match Stats como erro HTTP externo. O guia em inglês centraliza contratos
e unidades, enquanto o portal e o guia de agentes usam as flags da instância
para exibir ferramentas. O manifesto estático descreve o endpoint. O ranking
declara `type` como string no schema registrado e aplica `teams` no handler,
mantendo o erro específico para tipos legados. Mudanças futuras para expressar
esse valor como enum no schema alterariam onde o erro é produzido. O contrato
atual está documentado como implementado.
