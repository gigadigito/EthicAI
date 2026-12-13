#!/usr/bin/env bash
set -euo pipefail

usage() {
  printf 'Uso: bash deploy/publish-stack.sh {web|api|worker|mcp} CONTAINER REVISAO_APROVADA [--apply|--rollback IMAGEM]\n' >&2
  exit 2
}

[[ $# -ge 3 && $# -le 5 ]] || usage
case "$1" in web|api|worker|mcp) stack=$1 ;; *) usage ;; esac
container=$2
revision=$3
mode=${4:-}
case "$mode" in
  ''|--apply) [[ $# -le 4 ]] || usage ;;
  --rollback) [[ $# == 5 && "$5" =~ ^local/criptoversus-${stack}:rollback-[0-9]{8}T[0-9]{6}Z$ ]] || usage ;;
  *) usage ;;
esac
checkout=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
overlay="$checkout/deploy/logging/$stack.compose.yml"
[[ -r "$overlay" ]] || exit 1
[[ -z ${COMPOSE_FILE:-} ]] || { printf 'Resolva COMPOSE_FILE externo antes de continuar.\n' >&2; exit 1; }

inspect() { timeout -k 5s 15s docker inspect --type container -f "$1" "$container"; }
project=$(inspect '{{index .Config.Labels "com.docker.compose.project"}}')
directory=$(inspect '{{index .Config.Labels "com.docker.compose.project.working_dir"}}')
service=$(inspect '{{index .Config.Labels "com.docker.compose.service"}}')
files=$(inspect '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
log_format='driver={{.HostConfig.LogConfig.Type}} max-size={{index .HostConfig.LogConfig.Config "max-size"}} max-file={{index .HostConfig.LogConfig.Config "max-file"}}'
[[ -d "$directory" && -n "$project" && "$service" == "criptoversus-$stack" && -n "$files" ]]
IFS=, read -r -a active_files <<< "$files"
rollback_override="$directory/.criptoversus-$stack-image-rollback.compose.yml"
compose=(docker compose --project-directory "$directory" -p "$project")
if [[ -n ${CRIPTO_COMPOSE_ENV_FILE:-} ]]; then
  [[ -r "$CRIPTO_COMPOSE_ENV_FILE" ]]
  compose+=(--env-file "$CRIPTO_COMPOSE_ENV_FILE")
fi
for file in "${active_files[@]}"; do
  if [[ "$file" == "$overlay" || "$file" == "$rollback_override" ]]; then continue; fi
  [[ "$file" == /* && -r "$file" ]]
  compose+=(-f "$file")
done
timeout -k 5s 30s "${compose[@]}" config --services | grep -Fx "$service" >/dev/null
compose+=(-f "$overlay")
timeout -k 5s 30s "${compose[@]}" config --quiet
head=$(git -C "$checkout" rev-parse HEAD)
[[ "$head" == "$revision" ]]
printf 'Projeto=%s serviço=%s revisão=%s\n' "$project" "$service" "$head"
[[ -n "$mode" ]] || exit 0

if [[ "$mode" == --rollback ]]; then
  timeout -k 5s 15s docker image inspect "$5" --format '{{.Id}}' >/dev/null
  printf 'services:\n  %s:\n    image: %s\n' "$service" "$5" > "$rollback_override"
  compose+=(-f "$rollback_override")
  timeout -k 5s 30s "${compose[@]}" config --quiet
  timeout -k 10s 3m "${compose[@]}" up -d --no-deps --no-build --pull never "$service"
  timeout -k 5s 15s "${compose[@]}" ps "$service"
  inspect "$log_format"
  exit 0
fi

image=$(inspect '{{.Image}}')
rollback="local/$service:rollback-$(date -u +%Y%m%dT%H%M%SZ)"
timeout -k 5s 15s docker image tag "$image" "$rollback"
printf 'Imagem de rollback=%s\n' "$rollback"
timeout -k 15s 30m "${compose[@]}" up -d --no-deps --build "$service"
timeout -k 5s 15s "${compose[@]}" ps "$service"
inspect "$log_format"
