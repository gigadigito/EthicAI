# Homologação final e publicação do logging

O candidato funcional é `f04d2911`. A série inclui `5cc3ee72` (otimização), `0d625a31` (homologação comparativa e publicador) e `f04d2911` (estado oficial, recuperação histórica e limites observados na VPS). A homologação final não acrescenta alterações funcionais.

## Validação local e parecer

**GO para homologação final. Publicação em produção pendente.** A árvore isolada do candidato compilou. Passaram 587 de 596 testes de API, 394 de 406 de EthicAI, todos os 167 do Worker e todos os 104 do MCP. A comparação dos nomes com os TRX anteriores à mudança reproduziu exatamente as mesmas 9 falhas de API e 12 de EthicAI, sem novas falhas. Passaram também as suítes Web de Arena Pressure (163), Candle Battle (150), captura Candle Battle (16), Whale Ocean (45), Futures Multiverse (6), Futurebol, TV e os sete testes focados de relógio e tempo de captura.

Chromium headless verificou sincronização UTC, troca de partida no DOM, ressincronização e parada no limite. A regressão API/Web verifica `Ongoing → Completed` com outra partida dos mesmos símbolos e a política de parar o refresh pelo status oficial. Os testes de recuperação verificam elegibilidade após 24 horas, isolamento entre partidas e a representação pública da suspensão. A persistência real das rodadas e a ordem das transações na VPS ainda dependem da verificação operacional.

Os quatro overlays foram renderizados em bases de teste e os comandos de publicação e rollback passaram em um fixture com Docker e Git simulados. A sintaxe dos blocos Bash foi validada. FFmpeg gerou e decodificou localmente um fixture audiovisual de 120 s, H.264/AAC, 1280×720, 30 FPS e 3.600 quadros. A captura real dos replays usa Browserless e ainda precisa passar no ambiente alvo. Faltam também observar a corrida de notificações e a reconexão em um circuito real, confirmar o proxy e a ingestão de arquivos no n8n e medir geração sob carga comparável. Nenhuma publicação foi executada.

## Ordem e verificações

Publique **API → Worker → Web → MCP**, um serviço de cada vez e com verificação entre eles. O API novo converte o estado técnico de suspensão do Worker para o estado público já conhecido. Web e MCP continuam consumindo os mesmos contratos. O API usa `no-store` somente nos dois GETs de detalhe de partida, `/api/matches/{id}` e `/api/matches/by-symbols`. O polling mantém uma única consulta agendada ou em andamento por componente e termina com o estado oficial. O intervalo de recuperação é de 5 s durante a partida e 15 s depois de esgotado o tempo. Em homologação, compare as contagens de GETs por circuito ativo durante um ciclo completo de partida e algumas janelas após o encerramento. O dashboard e os GETs de replay continuam com suas políticas próprias.

Verifique os quatro Composes ativos antes de aplicar. A coleta anterior confirmou `/home/admin/stacks/{criptoversus-api,criptoversus-worker,criptoversus-web}/docker-compose.yml` e `/home/admin/stacks/criptoversus-mcp/CriptoVersus.Mcp/docker-compose.yml`. O publicador reconstrói a composição a partir das labels do container, preserva a ordem dos arquivos e anexa somente o overlay de logging. Use o mesmo arquivo de interpolação via `CRIPTO_COMPOSE_ENV_FILE` se a stack já depende de `--env-file`. Confira os nomes dos serviços, os limites e a topologia antes de cada etapa. [Docker Compose up](https://docs.docker.com/reference/cli/docker/compose/up/)

| Serviço | Driver | Limite |
|---|---|---|
| API | json-file | 20m × 3 |
| Worker | json-file | 20m × 3 |
| Web | json-file | 20m × 3 |
| MCP | json-file | 10m × 3 |

## Comandos na VPS, após autorização

Defina `REVISAO_APROVADA` como o SHA completo já revisado e disponibilizado no remoto de cada checkout. Os commits locais isolados precisam passar pelo fluxo normal de integração antes de ficarem disponíveis na VPS. Os comandos sem `--apply` fazem o preflight da composição e conferem o SHA. Aplique e valide uma linha por vez. Antes do MCP, siga também o backup SQLite da [checklist MCP](../CriptoVersus.Mcp/DEPLOY_CHECKLIST.md).

```bash
set -euo pipefail
: "${REVISAO_APROVADA:?Defina a revisão aprovada}"
api=/home/admin/stacks/criptoversus-api/src
worker=/home/admin/stacks/criptoversus-worker/EthicAI
web=/home/admin/stacks/criptoversus-web/src
mcp=$(git -C /home/admin/stacks/criptoversus-mcp/CriptoVersus.Mcp rev-parse --show-toplevel)

preflight() (
  cd "$1"
  timeout -k 5s 120s git pull --ff-only origin main
  bash deploy/publish-stack.sh "$2" "criptoversus-$2" "$REVISAO_APROVADA"
)
stack() (
  cd "$1"
  bash deploy/publish-stack.sh "$2" "criptoversus-$2" "$REVISAO_APROVADA" "${@:3}"
)

for name in api worker web mcp; do
  preflight "${!name}" "$name"
done

# Após autorização, execute cada linha separadamente e valide antes de continuar.
# stack "$api"    api    --apply
# stack "$worker" worker --apply
# stack "$web"    web    --apply
# stack "$mcp"    mcp    --apply
```

O publicador imprime e preserva a tag de rollback antes de recriar o serviço. Registre cada tag. Se precisar reverter, execute apenas a linha do serviço afetado, com a tag registrada. Para reversão múltipla, avance na ordem inversa e verifique a compatibilidade antes do API. Um Worker já atualizado pode ter persistido `recovery-suspended`. Reverta primeiro o Worker e mantenha o API com a tradução desse estado, enquanto houver registros suspensos, para preservar o contrato público. Verifique isso via SQL somente leitura antes de considerar reverter o API.

```bash
# stack "$mcp"    mcp    --rollback "$IMAGEM_ROLLBACK_MCP"
# stack "$web"    web    --rollback "$IMAGEM_ROLLBACK_WEB"
# stack "$worker" worker --rollback "$IMAGEM_ROLLBACK_WORKER"
# stack "$api"    api    --rollback "$IMAGEM_ROLLBACK_API"

# Com PGSERVICE apontando para o perfil de leitura existente
: "${PGSERVICE:?Use o perfil PostgreSQL de leitura existente}"
PGCONNECT_TIMEOUT=5 PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000' \
  timeout -k 5s 15s psql -X -w -v ON_ERROR_STOP=1 \
  -c 'SELECT count(*) AS suspended FROM candle_battles_state WHERE "Status" = '"'"'recovery-suspended'"'"';'
```

## Verificações operacionais

Defina `CV_API_ORIGIN`, `CV_WEB_ORIGIN` e `CV_MCP_ORIGIN` como as origens HTTPS efetivas, sem barra final. Use `CV_MATCH_ID` de uma partida oficial já encerrada e os dois símbolos que vieram do API. Se o acesso anônimo ao MCP estiver fechado, carregue `CV_MCP_SMOKE_TOKEN` por meio do mecanismo seguro já usado na VPS. Os comandos imprimem apenas propriedades selecionadas e não retornam cabeçalhos de autenticação nem variáveis do container.

```bash
for service in api worker web mcp; do
  container="criptoversus-$service"
  timeout -k 5s 15s docker inspect --type container -f \
    'running={{.State.Running}} restarts={{.RestartCount}} {{if .State.Health}}health={{.State.Health.Status}} {{end}}driver={{.HostConfig.LogConfig.Type}} size={{index .HostConfig.LogConfig.Config "max-size"}} files={{index .HostConfig.LogConfig.Config "max-file"}}' \
    "$container"
  timeout -k 5s 15s docker inspect --type container -f \
    '{{range $network, $_ := .NetworkSettings.Networks}}{{println $network}}{{end}}{{range .Mounts}}{{printf "%s %s %s\n" .Type .Name .Destination}}{{end}}' "$container"
done
curl --max-time 10 -fsS "$CV_WEB_ORIGIN/healthz"
curl --max-time 10 -fsS "$CV_MCP_ORIGIN/health" | jq '{status,version}'
curl --max-time 15 -fsS "$CV_API_ORIGIN/api/Dashboard/snapshot?top=1&pending=0&ongoing=1" |
  jq -e '{isStale, worker: (.worker | {status,isAlive,lastHeartbeatUtc,lastCycleEndUtc,lastSuccessUtc,isDegraded})}
    | select(.worker.isAlive and (.isStale|not))'

probe_match() {
  local headers body result=0
  headers=$(mktemp)
  body=$(mktemp)
  if curl --max-time 15 -fsS -D "$headers" -o "$body" "$@" &&
    grep -Ei '^(HTTP/|Cache-Control:|Age:|X-Cache:|CF-Cache-Status:)' "$headers" &&
    grep -Eiq '^Cache-Control:.*no-store' "$headers" &&
    jq -e '{matchId,status,isFinished,scoreA,scoreB,endTime,winnerTeamId}' "$body"; then
    :
  else
    result=$?
  fi
  rm -f -- "$headers" "$body"
  return "$result"
}
probe_match "$CV_API_ORIGIN/api/matches/$CV_MATCH_ID?includeParticipants=false"
probe_match -G "$CV_API_ORIGIN/api/matches/by-symbols" \
  --data-urlencode "symbolA=$CV_SYMBOL_A" --data-urlencode "symbolB=$CV_SYMBOL_B"

timeout -k 5s 25s node --input-type=module <<'NODE'
const endpoint = new URL('/mcp', process.env.CV_MCP_ORIGIN);
if (endpoint.protocol !== 'https:') throw new Error('Use o ingresso HTTPS do MCP.');
const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
if (process.env.CV_MCP_SMOKE_TOKEN) headers.Authorization = 'Bearer ' + process.env.CV_MCP_SMOKE_TOKEN;
async function rpc(id, method, params) {
    const res = await fetch(endpoint, {
        method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
    });
    if (!res.ok) throw new Error(method + ' HTTP ' + res.status);
    const body = await res.json();
    if (body.error || body.result?.isError) throw new Error(method + ' falhou');
    return body.result;
}
const listing = await rpc(1, 'tools/list', {});
if (!listing.tools.some(tool => tool.name === 'get_hot_matches')) throw new Error('Ferramenta ausente no catálogo deste perfil');
await rpc(2, 'tools/call', {name: 'get_hot_matches', arguments: {limit: 1}});
console.log('MCP tools/list e get_hot_matches OK');
NODE

# Use os três IDs registrados na investigação e o perfil PostgreSQL de leitura.
# Execute na raiz do checkout que contém o script.
bash deploy/diagnose-logging.sh "$CV_MATCH_ID" "$CV_CANDLE_ID_1" "$CV_CANDLE_ID_2"
timeout -k 5s 65s vmstat 1 60
daemon_pids=$(timeout -k 5s 10s pgrep -x dockerd | paste -sd, -)
if [[ -n "$daemon_pids" ]]; then
  timeout -k 5s 12s top -b -d 1 -n 6 -p "$daemon_pids"
fi
timeout -k 5s 15s docker logs --tail 100 criptoversus-worker
```

Compare imagem, saúde, redes e volumes com a coleta prévia. Observe o avanço de `lastCycleEndUtc` e `lastSuccessUtc` por pelo menos dois ciclos. No SQL e nos logs com timeout, confira `Completed`, rodadas já persistidas e a suspensão dos históricos antigos, sem forçar modificações de estado. O script de diagnóstico coleta CPU do daemon, CPU, memória, swap e pressão do host, duas amostras do tamanho dos logs e processos de leitura. Ao final, confira os processos que iniciou e não deixe seguidores de log em execução.

Em homologação, acompanhe uma partida `Ongoing` até `Completed` e compare o GET por ID com a interface em `/match/{SlugA}-vs-{SlugB}/{MatchId}`. Desconecte e reconecte o circuito em torno do fechamento, mantendo outra partida do mesmo par disponível se houver uma fixture controlada. A rota aberta deve continuar no mesmo ID, exibir o fechamento do API e parar de consultar dados vivos. Faça a verificação uma vez com notificações concorrentes durante uma consulta lenta no ambiente de teste, sem injetar notificações na produção. A resposta pelo proxy deve ter `no-store` nas duas rotas de detalhe; repita no mesmo URL depois da transição, sem parâmetro para burlar cache. Abra os replays em `/{Culture}/tv/pressure/{MatchId}/{Slug}` e `/{Culture}/tv/candle/{MatchId}/{Slug}` e compare com o resultado oficial e a sequência de rodadas já persistidas.

Para eficiência, repita janelas de 60 segundos com a mesma carga de partidas, espectadores e captura, anotando a revisão, o intervalo UTC e a atividade em curso. Compare a **geração** com 875.221 bytes/min na Web, 142.894 no Worker e 1.018.115 somados. Metas iniciais de geração são aproximadamente 87.522, 28.579 e 116.101 bytes/min. A retenção de aproximadamente 60 MiB na Web e no Worker é uma medida separada. Descarte amostras em que uma rotação tenha apagado segmentos antes da segunda leitura. Preserve erros, alertas e auditorias.

## Captura real de 120 segundos em homologação

Use partidas oficialmente encerradas com histórico completo e as variáveis de Browserless e do origin de captura já fornecidas pelo ambiente de homologação. Reserve uma janela e use o serviço Browserless existente. Faça as capturas em série. Escolha um diretório novo fora de qualquer pasta observada por fluxos de postagem. Execute diretamente os CLIs de captura. [Arena Pressure](arena-pressure-video-capture.md) · [Candle Battle](candle-battle-video-homologation.md)

```bash
# Execute no diretório CriptoVersus do checkout habilitado para captura.
set -euo pipefail
umask 077
: "${ARENA_PRESSURE_BROWSERLESS_URL:?}" "${ARENA_PRESSURE_CAPTURE_BASE_URL:?}" "${ARENA_PRESSURE_CAPTURE_KEY:?}"
: "${CV_ARENA_MATCH_ID:?}" "${CV_CANDLE_MATCH_ID:?}"
capture_root=$(mktemp -d "${TMPDIR:-/tmp}/cv-logging-video.XXXXXXXX")
printf 'Artefatos privados em %s\n' "$capture_root"
timeout -k 10s 25m node tools/arena-pressure/capture-full-match.mjs \
  --match-id "$CV_ARENA_MATCH_ID" --base-url "$ARENA_PRESSURE_CAPTURE_BASE_URL" \
  --target-duration 120 --width 1280 --height 720 --output "$capture_root/arena"
timeout -k 10s 25m node tools/candle-battles/capture-full-candle-battle.mjs \
  --match-id "$CV_CANDLE_MATCH_ID" --round-window 100 --finale-window 20 \
  --output "$capture_root/candle"
for game in arena candle; do
  videos=("$capture_root/$game"/*.mp4)
  [[ ${#videos[@]} -eq 1 && -s "${videos[0]}" ]]
  timeout -k 5s 120s ffprobe -v error -count_frames -select_streams v:0 \
    -show_entries stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_read_frames \
    -show_entries format=duration -of json "${videos[0]}" |
    jq -e '.streams[0] | select(.codec_name=="h264" and .width==1280 and .height==720 and
      .pix_fmt=="yuv420p" and .r_frame_rate=="30/1" and
      ((.nb_read_frames|tonumber)-3600|fabs)<=1)'
  timeout -k 5s 30s ffprobe -v error -show_entries format=duration -of json "${videos[0]}" |
    jq -e '((.format.duration|tonumber)-120|fabs)<=0.12'
  timeout -k 5s 120s ffmpeg -nostdin -v error -xerror -i "${videos[0]}" -f null -
  sha256sum -- "${videos[0]}"
done
```

Reproduza os dois arquivos localmente e confira abertura, meio, final e placar oficial. Os dois CLIs de captura segmentada geram MP4 sem faixa de áudio, conforme a opção `-an` nos encoders existentes. O AAC do fixture local comprova o suporte do FFmpeg. A captura de áudio dos jogos permanece fora da validação desses CLIs.

Para validar a ingestão no n8n, use um workflow descartável e inativo com **Manual Trigger → Read File(s) From Disk**, apontando para uma cópia privada do MP4 em um diretório que o n8n já pode ler. Confira no resultado o binário `video/mp4` dos dois arquivos. Execute manualmente, um arquivo por vez. Mantenha fora do workflow quaisquer gatilhos automáticos, nós de reserva, upload, postagem, confirmação e webhooks de publicação. Se não existir um caminho privado autorizado para leitura, deixe esta etapa pendente. [Manual Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.manualworkflowtrigger/) · [Leitura de arquivos no n8n](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.readwritefile/)
