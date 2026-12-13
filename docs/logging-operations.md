# Operação de logging do CriptoVersus

## Diagnóstico remoto

Use leituras limitadas. Encerre observadores ao terminar e confira os PIDs registrados durante a intervenção. Encerre apenas processos de diagnóstico iniciados pela própria intervenção.

```bash
timeout -k 5s 15s docker logs --tail 100 "$container"
timeout -k 5s 30s docker compose logs --tail 300
timeout -k 5s 15s docker stats --no-stream
timeout -k 5s 60s docker logs -f --tail 100 "$container"  # Só quando precisar acompanhar
ps -o pid=,ppid=,etime=,comm= -p "$diagnostic_pid"
```

Execute o [SQL parametrizado](sql/logging-audit-match-state.sql) com a sessão PostgreSQL de leitura já autorizada. Passe os três IDs do incidente como variáveis psql `clock_match_id`, `candle_match_a` e `candle_match_b`. Cruze o horário da leitura com os heartbeats, a revisão executada e a configuração efetiva de duração do Worker. Para o Candle Battle, compare o cursor com o período recebido da exchange e verifique se as 20 velas anteriores são confirmadas, válidas e consecutivas. O SQL fornece o estado persistido e a posição do cursor.

## Medição

Colete pelo menos três janelas de 60 segundos antes e depois sob carga semelhante. Use o mesmo conjunto de partidas, clientes Web, chamadas MCP e capturas. Anote revisão, horário UTC, idade dos containers e eventos externos. Tire amostras de `docker stats --no-stream` no começo e no fim para CPU, memória e Block I/O. Registre `vmstat 1 60` com limite de 65 s para CPU, swap e I/O do host. Compare também o CPU do daemon nas mesmas janelas.

```bash
timeout -k 5s 15s docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.BlockIO}}'
timeout -k 5s 65s vmstat 1 60
timeout -k 5s 15s docker inspect --format '{{json .HostConfig.LogConfig}}' "$container"
```

Para medir logs sem reler grandes volumes via daemon, amostre apenas metadados dos segmentos `json-file`. Use `docker inspect --format '{{.LogPath}}'` para obter o caminho em uma variável e `stat` para registrar tamanho e inode dos segmentos existentes, sem abrir os arquivos. Repita após 60 s. Se houver rotação, some os bytes escritos nos segmentos observáveis por inode. Descarte janelas em que um segmento tenha sido removido, pois o total ficaria incompleto. Registre bytes/min por serviço. Em amostras curtas de logs, compare ciclos, recuperações sem progresso, persistências, reconexões e falhas. Use a telemetria de aplicação disponível para comparar contagens por categoria. Não trate uma amostra limitada por `--tail` como contagem total.

## Política por ambiente

Web, API e Worker preservam o nível normal da aplicação e os registros operacionais de transição, falha e auditoria. A aplicação usa `Debug` para detalhes de polling, sucessos HTTP, snapshots e etapas regulares. Em Production, na ausência de configuração explícita para a categoria, comandos EF e tráfego rotineiro dos clientes HTTP começam em `Warning`. Em Development, habilite `Debug` ou `Trace` só nas categorias necessárias. A configuração de logging usa os provedores padrão do host.

Exemplos de chaves para configuração temporária incluem `Logging__LogLevel__System.Net.Http.HttpClient`, `Logging__LogLevel__Microsoft.EntityFrameworkCore.Database.Command`, `Logging__LogLevel__CriptoVersus.Web.Services.CriptoVersusApiClient` e `Logging__LogLevel__CriptoVersus.Worker.CandleBattlesWorker`. Variáveis de ambiente exigem recriação do container para atualizar o processo. Remova a sobreposição após a coleta. Preserve a auditoria estruturada do MCP.

## Publicação por stack

Execute somente após autorização e depois de confirmar os nomes efetivos de serviço, diretórios e arquivos no host. Os overlays preservam a topologia da stack e só configuram o driver `json-file`, com três segmentos de 20 MiB. Mantenha o overlay como último arquivo na automação ou no comando de toda publicação posterior. Veja a [ordem de mesclagem do Compose](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/).

| Stack | Diretório conhecido da stack | Checkout esperado | Overlay |
|---|---|---|---|
| API | `/home/admin/stacks/criptoversus-api` | `src` | `api.compose.yml` |
| Worker | `/home/admin/stacks/criptoversus-worker` | `EthicAI` | `worker.compose.yml` |
| Web | `/home/admin/stacks/criptoversus-web` | `src` | `web.compose.yml` |
| MCP | `/home/admin/stacks/criptoversus-mcp` | confirmar raiz com `git rev-parse --show-toplevel` no diretório do serviço | `mcp.compose.yml` |

No checkout confirmado, execute `timeout -k 5s 120s git pull --ff-only origin main`. Confirme que o checkout contém a revisão aprovada. O Compose versionado do MCP já contém a rotação. Se a VPS usa um Compose externo para o MCP, inclua o overlay da mesma forma que nas outras stacks. Repita a sequência abaixo para cada uma, com os três valores da tabela e o nome real do container.

```bash
set -euo pipefail
cd "$stack"
project=$(timeout -k 5s 15s docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$container")
project_dir=$(timeout -k 5s 15s docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$container")
service=$(timeout -k 5s 15s docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$container")
config_files=$(timeout -k 5s 15s docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$container")
test -n "$project"
test -d "$project_dir"
test -n "$config_files"
IFS=, read -r -a base_files <<< "$config_files"
base=(docker compose --project-directory "$project_dir" -p "$project")
for file in "${base_files[@]}"; do
  [[ "$file" == "$overlay" ]] || base+=(-f "$file")
done
deployed=("${base[@]}" -f "$overlay")

# Confirme projeto, serviço e caminhos antes de executar os comandos seguintes.
timeout -k 5s 30s "${base[@]}" config --services | grep -Fx "$service"
test "$service" = "criptoversus-$(basename "$overlay" .compose.yml)"
timeout -k 5s 30s "${deployed[@]}" config --quiet
image_id=$(timeout -k 5s 15s docker inspect -f '{{.Image}}' "$container")
rollback_image="local/$service:rollback-$(date -u +%Y%m%d%H%M%S)"
timeout -k 5s 15s docker image tag "$image_id" "$rollback_image"
timeout -k 15s 30m "${deployed[@]}" up -d --no-deps --build "$service"
timeout -k 5s 15s "${deployed[@]}" ps "$service"
timeout -k 5s 15s docker inspect --format '{{json .HostConfig.LogConfig}}' "$container"
timeout -k 5s 15s docker logs --tail 100 "$container"
```

O caminho de `overlay` é absoluto, no checkout aprovado, sob `deploy/logging`. Pare se o serviço base divergir da chave no overlay. Se houver `--env-file`, profiles ou um diretório de projeto próprios da stack, reaproveite os argumentos existentes. Use a saída de validação silenciosa para evitar expor variáveis resolvidas. Verifique saúde e fluxo ponta a ponta antes de avançar. A recriação é por serviço e aplica a rotação ao container novo.

### Rollback

Guarde a revisão anterior, a tag `rollback_image` e os arquivos Compose originais. Para reverter só a aplicação e conservar a rotação, acrescente a imagem salva como último override. Para reverter também a política de logs, use os arquivos originais com a imagem salva, a partir da revisão anterior quando o Compose original for versionado.

```bash
rollback_file=$(mktemp --suffix=.compose.yml)
printf 'services:\n  %s:\n    image: %s\n' "$service" "$rollback_image" > "$rollback_file"
timeout -k 5s 30s "${deployed[@]}" -f "$rollback_file" config --quiet
timeout -k 10s 3m "${deployed[@]}" -f "$rollback_file" up -d --no-deps --no-build --pull never "$service"
timeout -k 5s 15s "${deployed[@]}" ps "$service"
```

### Outros serviços

- PostgreSQL. Avalie a mesma rotação no driver Docker, mantendo os registros de erro e revisando a retenção usada pela operação de banco.
- n8n. Combine rotação do container com a política própria de histórico de execuções. Valide workflows representativos depois da mudança.
- Browserless. Avalie 20 MiB por segmento após medir uma captura longa e preserve evidência de falhas de mídia.
- Nginx Proxy Manager. Confirme onde access logs e error logs são gravados. O driver Docker cobre stdout/stderr. Logs em volumes seguem a rotação da aplicação.
