#!/usr/bin/env bash
set -uo pipefail
if [[ $# != 3 || ! "$1" =~ ^[0-9]+$ || ! "$2" =~ ^[0-9]+$ || ! "$3" =~ ^[0-9]+$ ]]; then
  printf 'Uso: bash deploy/diagnose-logging.sh ID_RELOGIO ID_CANDLE_A ID_CANDLE_B\n' >&2
  exit 2
fi
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P) || exit 1
containers=(criptoversus-web criptoversus-api criptoversus-worker criptoversus-mcp)

printf '\n=== Compose e logging ativos ===\n'
for container in "${containers[@]}"; do
  printf '\n[%s]\n' "$container"
  timeout -k 5s 15s docker inspect --type container --format 'project={{index .Config.Labels "com.docker.compose.project"}} service={{index .Config.Labels "com.docker.compose.service"}} dir={{index .Config.Labels "com.docker.compose.project.working_dir"}} files={{index .Config.Labels "com.docker.compose.project.config_files"}} driver={{.HostConfig.LogConfig.Type}} max-size={{index .HostConfig.LogConfig.Config "max-size"}} max-file={{index .HostConfig.LogConfig.Config "max-file"}}' "$container"
done

printf '\n=== PostgreSQL somente leitura ===\n'
if command -v psql >/dev/null && [[ -n ${PGSERVICE:-} ]]; then
  PGCONNECT_TIMEOUT=5 PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000 -c lock_timeout=1000' timeout -k 5s 20s psql -X --no-password -v ON_ERROR_STOP=1 -v "clock_match_id=$1" -v "candle_match_a=$2" -v "candle_match_b=$3" -f "$root/docs/sql/logging-audit-match-state.sql" 2>/dev/null ||
    printf 'SQL indisponÃ­vel; confira a sessÃ£o de leitura local.\n'
else
  printf 'SQL pendente; execute em sessÃ£o psql previamente configurada com PGSERVICE de leitura.\n'
fi

printf '\n=== Recursos ===\n'
timeout -k 5s 15s docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.BlockIO}}' "${containers[@]}"
timeout -k 5s 10s free -m
timeout -k 5s 15s vmstat 1 5
for metric in cpu memory io; do
  if [[ -r "/proc/pressure/$metric" ]]; then
    printf '%s\n' "$metric"
    cat "/proc/pressure/$metric"
  fi
done
timeout -k 5s 10s ps -C dockerd -o pid=,pcpu=,rss=,etime=

printf '\n=== Leitores Docker do host (PID PPID idade tipo) ===\n'
timeout -k 5s 10s ps -eo pid=,ppid=,etimes=,comm=,args= | awk '
  $4 ~ /^(docker|docker-compose)$/ && $0 ~ /(^| )(logs|stats)( |$)/ {
    print $1, $2, $3, $4
  }'

printf '\n=== PrÃ©-condiÃ§Ãµes de captura Arena Pressure / Candle Battle ===\n'
timeout -k 5s 15s docker inspect --type container -f '{{range .Config.Env}}{{if eq . "ArenaPressureCapture__Enabled=true"}}web_capture_flag=present{{println}}{{end}}{{if and (gt (len .) 32) (eq (slice . 0 32) "ArenaPressureCapture__AccessKey=")}}web_capture_key=present{{println}}{{end}}{{end}}' criptoversus-web 2>/dev/null
browserless=${CRIPTO_BROWSERLESS_CONTAINER:-browserless}
timeout -k 5s 15s docker inspect --type container -f 'browserless_running={{.State.Running}} {{if .State.Health}}browserless_health={{.State.Health.Status}}{{end}}' "$browserless" 2>/dev/null || printf 'Browserless: container nÃ£o localizado pelo nome informado.\n'
for key in ARENA_PRESSURE_BROWSERLESS_URL ARENA_PRESSURE_CAPTURE_BASE_URL ARENA_PRESSURE_CAPTURE_KEY; do
  if [[ -n ${!key:-} ]]; then printf '%s=presente\n' "$key"; else printf '%s=indisponÃ­vel nesta sessÃ£o\n' "$key"; fi
done

if command -v node >/dev/null && [[ -n ${ARENA_PRESSURE_BROWSERLESS_URL:-} ]]; then
  timeout -k 5s 10s node --input-type=module <<'NODE'
try {
    const endpoint = new URL(process.env.ARENA_PRESSURE_BROWSERLESS_URL);
    if (!["http:", "https:"].includes(endpoint.protocol)) throw new Error();
    endpoint.pathname = endpoint.pathname.replace(/\/$/, "") + "/pressure";
    const response = await fetch(endpoint, { redirect: "error", signal: AbortSignal.timeout(5_000) });
    console.log("browserless_pressure_status=" + response.status);
    await response.body?.cancel();
} catch {
    console.log("browserless_pressure_status=indisponivel");
}
NODE
fi

log_sample() {
  printf '\nAmostra UTC %s\n' "$(date -u +%FT%TZ)"
  for container in "${containers[@]}"; do
    driver=$(timeout -k 5s 15s docker inspect -f '{{.HostConfig.LogConfig.Type}}' "$container" 2>/dev/null) || continue
    [[ "$driver" == json-file ]] || continue
    log=$(timeout -k 5s 15s docker inspect -f '{{.LogPath}}' "$container" 2>/dev/null) || continue
    [[ "$log" == /* && -n "$log" ]] || continue
    printf '%s (inode bytes)\n' "$container"
    for segment in "$log" "$log".[0-9]*; do
      [[ -f "$segment" ]] && timeout -k 5s 5s stat -c '%i %s' -- "$segment"
    done
  done
}
printf '\n=== Crescimento dos logs (duas amostras, apenas metadados) ===\n'
log_sample
sleep 60
log_sample
