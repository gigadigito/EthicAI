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

Execute somente após autorização. Web e Worker passam de `json-file` sem rotação para três segmentos de 20 MiB. API conserva três segmentos de 20 MiB e MCP conserva três de 10 MiB. O overlay versionado é aplicado por último em cada publicação, mantendo rede e volumes definidos pelos Composes ativos. Veja a [ordem de mesclagem do Compose](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/).

| Stack | Compose confirmado na VPS | Checkout esperado | Overlay |
|---|---|---|---|
| API | `/home/admin/stacks/criptoversus-api/docker-compose.yml` | `src` | `api.compose.yml` |
| Worker | `/home/admin/stacks/criptoversus-worker/docker-compose.yml` | `EthicAI` | `worker.compose.yml` |
| Web | `/home/admin/stacks/criptoversus-web/docker-compose.yml` | `src` | `web.compose.yml` |
| MCP | `/home/admin/stacks/criptoversus-mcp/CriptoVersus.Mcp/docker-compose.yml` | confirmar raiz com `git rev-parse --show-toplevel` no diretório do serviço | `mcp.compose.yml` |

Use `deploy/publish-stack.sh` nas publicações convencionais dos quatro serviços. O script lê as labels do container em execução, preserva o nome e diretório do projeto e os arquivos Compose na ordem ativa, e anexa sempre o overlay versionado. O modo padrão valida sem recriar containers. Confirme antes se a stack depende de um arquivo de interpolação fornecido por `--env-file`; nesse caso, aponte `CRIPTO_COMPOSE_ENV_FILE` para o mesmo arquivo existente. Se a stack depender de outros parâmetros externos, valide-os na VPS antes do primeiro uso. O script exige que `REVISAO_APROVADA` seja o SHA completo em checkout.

```bash
(
  cd /home/admin/stacks/criptoversus-api/src &&
  timeout -k 5s 120s git pull --ff-only origin main &&
  bash deploy/publish-stack.sh api criptoversus-api "$REVISAO_APROVADA"
)
(
  cd /home/admin/stacks/criptoversus-worker/EthicAI &&
  timeout -k 5s 120s git pull --ff-only origin main &&
  bash deploy/publish-stack.sh worker criptoversus-worker "$REVISAO_APROVADA"
)
(
  cd /home/admin/stacks/criptoversus-web/src &&
  timeout -k 5s 120s git pull --ff-only origin main &&
  bash deploy/publish-stack.sh web criptoversus-web "$REVISAO_APROVADA"
)
(
  checkout=$(git -C /home/admin/stacks/criptoversus-mcp/CriptoVersus.Mcp rev-parse --show-toplevel) &&
  cd "$checkout" &&
  timeout -k 5s 120s git pull --ff-only origin main &&
  bash deploy/publish-stack.sh mcp criptoversus-mcp "$REVISAO_APROVADA"
)
```

Somente depois de aprovação, repita o comando `bash deploy/publish-stack.sh` do serviço selecionado com `--apply` no fim. O script preserva a imagem anterior com uma tag de rollback antes de recriar apenas o serviço. Registre essa tag, teste o serviço antes de avançar para a próxima stack e confira a rotação no resultado de `docker inspect`. O Compose do MCP versionado já aplica a mesma política mesmo quando usado diretamente. Os Composes externos de Web, API e Worker dependem do entrypoint acima ou de sua incorporação na automação externa. Um `docker compose up` executado diretamente nesses diretórios pode ignorar o overlay.

### Rollback

No mesmo checkout da revisão aprovada e com a tag registrada, execute `bash deploy/publish-stack.sh STACK CONTAINER "$REVISAO_APROVADA" --rollback "$IMAGEM_ROLLBACK"`. O script usa a imagem local por tag e conserva o overlay de logging. O arquivo de override de imagem permanece referenciável na stack após a recriação e é retirado da composição pela publicação seguinte. No caso do MCP, siga também a política existente de backup SQLite. Verifique a saúde do serviço e use somente os diagnósticos com timeout descritos acima.

### Outros serviços

- PostgreSQL. Avalie a mesma rotação no driver Docker, mantendo os registros de erro e revisando a retenção usada pela operação de banco.
- n8n. Combine rotação do container com a política própria de histórico de execuções. Valide workflows representativos depois da mudança.
- Browserless. Avalie 20 MiB por segmento após medir uma captura longa e preserve evidência de falhas de mídia.
- Nginx Proxy Manager. Confirme onde access logs e error logs são gravados. O driver Docker cobre stdout/stderr. Logs em volumes seguem a rotação da aplicação.
