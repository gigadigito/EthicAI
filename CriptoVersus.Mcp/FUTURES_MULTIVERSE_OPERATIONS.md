# Futures Multiverse MCP — operação na VPS

## Configuração e ativação

| Configuração | Serviço | Uso |
|---|---|---|
| `MCP_FUTURES_MULTIVERSE_ENABLED` | MCP | Padrão `false`. Use `true` para registrar as ferramentas. |
| `MCP_FUTURES_MULTIVERSE_INTERNAL_KEY` | MCP | Mesmo valor protegido que a API resolve para `FuturesMultiverse:InternalApiKey`, ou `FuturesMultiverse__InternalApiKey` quando fornecido pelo ambiente .NET. A Web já usa essa configuração como cliente interno. |
| `FuturesMultiverse:Enabled` | API e Worker | Deve estar ativa na API para responder e no Worker para gerar novas previsões. No ambiente .NET, use `FuturesMultiverse__Enabled`. |
| `MCP_PUBLIC_ENABLED` | MCP | Preserve o valor atual. Quando `true`, o resumo é também anônimo. A distribuição continua exigindo token MCP. |
| `MCP_FUTURES_MULTIVERSE_STALE_AFTER_SECONDS` | MCP | Opcional, padrão 180. Atingir o horário alvo também torna uma previsão ao vivo desatualizada. |

O MCP usa `GET /api/v1/futures-multiverse/{matchId}` na origem interna de `CRIPTO_VERSUS_API_BASE_URL`, com o header `X-Futures-Multiverse-Key`. Preserve essa origem. A API aplica a política `FuturesMultiverseInternalOnly`. Reutilize a chave existente se o MCP for um consumidor autorizado dentro do mesmo perímetro. Caso o escopo operacional não permita compartilhá-la, mantenha a flag desligada. Injete a chave pela configuração protegida do serviço. Evite imprimir o ambiente, os headers ou o resultado de `docker compose config` sem `--quiet`.

O Compose do repositório já injeta o ambiente de `criptoversus-mcp` via `env_file: .env` e já liga esse serviço à rede interna da API. Confirme a configuração equivalente no stack da VPS. Preserve redes, origem, volume SQLite e portas. O Compose versionado não precisa de alterações.

1. Registre a revisão ou imagem atual do MCP. Confirme que a rota interna da API já está operacional, que a geração está habilitada no Worker e que há uma partida com previsão persistida.
2. No diretório do Compose do MCP na VPS, disponibilize a revisão aprovada com a flag ainda desligada. Recrie somente o MCP e confirme sua saúde.

   ```bash
   docker compose config --quiet
   docker compose up -d --no-deps --build criptoversus-mcp
   docker compose ps criptoversus-mcp
   curl -fsS -o /dev/null https://mcp.criptoversus.com/health
   ```

3. Injete a credencial existente e altere `MCP_FUTURES_MULTIVERSE_ENABLED=true` no ambiente protegido do MCP. Aplique o ambiente e rode a homologação abaixo.

   ```bash
   docker compose up -d --no-deps --force-recreate criptoversus-mcp
   docker compose ps criptoversus-mcp
   curl -fsS -o /dev/null https://mcp.criptoversus.com/health
   ```

4. Para rollback, defina `MCP_FUTURES_MULTIVERSE_ENABLED=false` e recrie somente o MCP com o comando do passo 3. Remova a chave do ambiente desse serviço se ela não for mais necessária. Confirme quatro ferramentas autenticadas e, com acesso público habilitado, duas anônimas. Para reverter também a imagem, restaure a referência registrada no passo 1 pelo procedimento do stack, preservando o volume e as redes. O rollback dispensa alterações na API, no Worker e no banco.

## Homologação e desempenho

Um miss no MCP consulta a API. Se também houver miss na API, ela lê o snapshot, valida os agregados e reconstrói **12 trajetórias ilustrativas de 18 passos**. Há custo adicional de CPU e transferência no trecho API → MCP, sem repetir os 10.000 cenários. O MCP descarta as trajetórias antes de armazenar o snapshot e compartilha o cache por partida entre as ferramentas durante 10 segundos. O primeiro teste mede um miss do MCP, que ainda pode encontrar um hit na API.

Execute em Bash com `curl` e `jq`. Use um token MCP existente, lido sem eco e enviado pelo stdin do curl. O script imprime tempos, bytes e campos de homologação, sem imprimir o token nem a resposta completa.

```bash
(
  set -euo pipefail
  set +x
  umask 077
  endpoint=https://mcp.criptoversus.com/mcp
  read -rp 'ID da partida com snapshot: ' match_id
  [[ "$match_id" =~ ^[1-9][0-9]*$ ]]
  read -rsp 'Token MCP existente: ' mcp_token
  printf '\n'
  tmp_dir=$(mktemp -d)
  trap 'rm -rf -- "$tmp_dir"; unset mcp_token' EXIT

  rpc() {
    local profile=$1 label=$2 body=$3
    {
      if [[ "$profile" == token ]]; then
        printf 'Authorization: Bearer %s\n' "$mcp_token"
      fi
      printf '%s\n' 'Content-Type: application/json' \
        'Accept: application/json, text/event-stream' 'MCP-Protocol-Version: 2025-03-26'
    } | curl -sS --max-time 20 --header @- --data-binary "$body" \
      --output "$tmp_dir/$label.json" \
      --write-out "$label HTTP=%{http_code} TTFB=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n" "$endpoint"
  }

  tool_body() {
    jq -cn --arg name "$1" --argjson id "$match_id" \
      '{jsonrpc:"2.0",id:2,method:"tools/call",params:{name:$name,arguments:{matchId:$id}}}'
  }

  list='{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
  rpc anon anon_list "$list"
  rpc token token_list "$list"
  jq '[.result.tools[]?.name]' "$tmp_dir/anon_list.json" "$tmp_dir/token_list.json"
  jq -e '(.result.tools | length) == 6' "$tmp_dir/token_list.json" >/dev/null
  if jq -e '.result.tools != null' "$tmp_dir/anon_list.json" >/dev/null; then
    jq -e '[.result.tools[].name] | length == 3 and index("get_universe_distribution") == null' \
      "$tmp_dir/anon_list.json" >/dev/null
    rpc anon denied "$(tool_body get_universe_distribution)"
    jq -e '(.result.isError == true or .error != null) and .result.structuredContent == null' \
      "$tmp_dir/denied.json" >/dev/null
    forecast_profile=anon
  else
    forecast_profile=token
  fi

  sleep 11
  rpc "$forecast_profile" cold "$(tool_body get_multiverse_forecast)"
  rpc "$forecast_profile" warm "$(tool_body get_multiverse_forecast)"
  rpc token shared "$(tool_body get_universe_distribution)"
  jq -s -e '
    map(.result.structuredContent) as [$cold, $warm, $shared] |
    $cold.availability == "available" and
    $cold.cacheHit == false and $warm.cacheHit == true and $shared.cacheHit == true and
    $cold.cachedAt == $warm.cachedAt and $warm.cachedAt == $shared.cachedAt and
    ($shared.forecast | (.winsA + .winsB + .draws) == .totalUniverses)
  ' "$tmp_dir/cold.json" "$tmp_dir/warm.json" "$tmp_dir/shared.json" >/dev/null
  jq '.result.structuredContent | {availability, freshness, cacheHit, cachedAt}' \
    "$tmp_dir/cold.json" "$tmp_dir/warm.json" "$tmp_dir/shared.json"
)
```

Compare `total` e `bytes` entre as respostas para obter o tempo e o tamanho do corpo HTTP. O mesmo `cachedAt` com `cacheHit: true` na distribuição confirma o cache compartilhado. Se a primeira chamada já encontrar um hit, repita após expirar ou escolha uma partida com menos tráfego.

Em outro terminal, obtenha o ID do container da API com `docker compose ps -q <serviço-da-API>` no stack correspondente. Execute o bloco abaixo antes e durante a homologação e encerre a amostragem contínua com Ctrl+C.

```bash
mcp_container=$(docker compose ps -q criptoversus-mcp)
test -n "$mcp_container"
read -rp 'ID do container da API: ' api_container
test -n "$api_container"
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' "$mcp_container" "$api_container"
docker stats --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' "$mcp_container" "$api_container"
```

Compare a linha de base com as amostras sob carga. Picos curtos podem ficar abaixo da resolução de amostragem do Docker.
