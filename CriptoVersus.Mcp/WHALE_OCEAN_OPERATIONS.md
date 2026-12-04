# Whale Ocean MCP operations

The API and MCP flags default to disabled. The Worker continues to use its existing ingestion settings. Release API and MCP artifacts independently using the existing deployment workflows.

## API and public proxy

1. On the API host, configure the public proxy to return 404 for the entire `/internal/whale-ocean` namespace on each public host that can reach the API. For Nginx Proxy Manager, add the following directive to the existing server configuration and validate the generated Nginx configuration before reloading it. Check that HTTP, HTTPS, and alternative public API hostnames apply the same block.

   ```nginx
   location ~* ^/internal/whale-ocean(?:/|$) {
       return 404;
   }
   ```

2. Build and publish the API using the existing API workflow. Confirm that the API service is reachable from MCP over its existing internal API origin. Keep public proxy addresses out of the Whale Ocean peer allowlist.
3. In protected environment configuration set `WhaleOcean__InternalRead__Enabled=true`, inject `WhaleOcean__InternalRead__InternalApiKey`, and set `WhaleOcean__InternalRead__AllowedPeerAddresses__0` to the MCP socket peer address observed at the API. Use additional numbered entries only for authorized MCP replicas. Use exact addresses, reserve or update the address according to the existing network topology, and check it after container replacement. The API inspects the connection peer before forwarded headers are applied. Supply a dedicated random read key distinct from the Worker ingestion key and the Futures Multiverse credential.
4. Validate from the MCP network using a real match and the dedicated header `X-Whale-Ocean-Read-Key`. A valid call should return 200 with `Cache-Control: private, no-store`; an absent or wrong key on that same network should return 401. A disabled rollout or disallowed socket peer should return 404. The route is excluded from Swagger.

## Public edge verification

Before enabling the MCP tools in staging, verify the deployed proxy from an external network. Use the same known match ID that succeeds internally. Probe the public API hostnames and any public API port, with both the canonical path and proxy-normalized variants such as mixed case, doubled separators, and encoded path segments. Check the proxy access logs and API request logs by a test correlation ID to verify the proxy blocked the request before forwarding it. A 401 from the API fails this check.

For the application security fix, publish the API image independently and retain the existing configuration. Repeat the external checks against both NPM domains and the direct API port if it is already reachable from the test origin. Exercise `/internal//whale-ocean/matches/{matchId}/summary` explicitly. The application must return 404 with `Cache-Control: private, no-store` on the direct port for a disallowed peer, including with a forged forwarding header. Verify 401 with a missing or invalid key and 200 with the valid key from the allowed MCP peer. Reuse the stdin-based private probe below. The fix requires no MCP rebuild or topology change.

Perform a second staging probe with a **disposable staging-only read credential** to verify the 404 persists with valid authentication. Inject the header from protected process configuration, disable verbose client output and header logging, and rotate or discard the credential afterward. Verify an untrusted source sending forged forward headers still cannot reach the route. Record hostname, HTTP status, timestamp, and which layer rejected the probe. Never put a production read key in an external probe or in an evidence transcript.

## MCP publication

1. Build and publish using the existing MCP workflow. Set `MCP_WHALE_OCEAN_ENABLED=true` and inject the same dedicated key as `MCP_WHALE_OCEAN_INTERNAL_KEY` through protected runtime configuration. `CRIPTO_VERSUS_API_BASE_URL` must resolve to the private API service. Preserve the existing Docker networks.
2. Check `tools/list`, the Portuguese and English portal, and `/llms.txt`. With public access, Futures Multiverse, and Whale Ocean enabled, expect four public tools and eight tools with a personal token. Try calling `get_money_flow` without a bearer token and verify rejection. Repeat in open development mode.
3. Call both tools concurrently for one match and verify a single upstream request and equivalent text and structured JSON. Test a live match, a completed match, a match without capture, and a partial-coverage window. Confirm the cache expires after 10 seconds and that SQLite audit and GA4 events contain tool names and outcomes without credentials or market payloads.

## Performance verification

Use a staging database with representative retained history, busy symbols, and realistic coverage. Run `EXPLAIN (ANALYZE, BUFFERS)` against the parameterized query in `WhaleOceanSummaryQuery.AggregateAsync`, substituting a live match, an old completed match, and a high-density window. Compare cold and warm runs. Capture the index condition, rows visited and removed, sort memory, temporary I/O, and execution time. The expected access path uses the index on match, event time, and batch ID. Verify that a request returns at most two assets and that a burst for the same match yields one fill per MCP process. Measure API p95, database CPU, and API/MCP resident memory while the Worker is active. Repeat with different match IDs to exercise the API concurrency limit. Record measurements before rolling out to public MCP users.

Overlapping time intervals for the same symbol are excluded because persisted batches carry source and sequence but no individual aggregate trade IDs. The read path also excludes batches crossing the requested half-open window. If the candidate cap is exceeded, the whole aggregate is withheld. Monitor excluded/partial counts, unsupported symbols, null volumes, and stale data. Completeness describes observed batches and does not measure upstream capture of all Binance trades.

## Rollback

- **MCP:** Set `MCP_WHALE_OCEAN_ENABLED=false` and restart or roll back the MCP artifact. Verify that both tools disappear from listing, portal, and `/llms.txt`. The shared in-process cache is cleared on restart.
- **API:** Set `WhaleOcean__InternalRead__Enabled=false` and restart or roll back the API artifact. Verify internal reads return 404. Restore or revoke the private read credential independently of Worker ingestion. Keep the public proxy block in place.
- No schema migration or indexes are required. Existing Whale Ocean Web, Worker, and Futures Multiverse contracts continue using their existing routes and credentials.

## VPS command sequence

Run only after deployment approval. The MCP Compose service is `criptoversus-mcp` and joins `npm_network` and `criptoversus-api_default`. Its documented API origin is `http://criptoversus-api:8080`. The repository does not contain the API's production Compose file or Nginx Proxy Manager (NPM) configuration. Use the actual stack directories, Compose service name and existing configuration source from the running installation. Do not change networks, publish ports, or start a replacement stack.

### 1. Back up both images and configuration

Use Bash in a private terminal with tracing disabled. Set `API_DIR` and `MCP_DIR` to the existing stack directories, `API_SERVICE` to the name reported by `docker compose config --services` in the API stack, and `NPM_CONTAINER` to the running NPM container name. If the API uses an explicit Compose project, files or profiles, add the same options to `api_compose`. Place `BACKUP_ROOT` on protected, encrypted storage outside the Git checkouts.

~~~bash
set -euo pipefail
set +x
umask 077
: "${API_DIR:?}" "${MCP_DIR:?}" "${API_SERVICE:?}" "${NPM_CONTAINER:?}" "${BACKUP_ROOT:?}"
mcp_service=criptoversus-mcp
api_compose() { (cd "$API_DIR" && docker compose "$@"); }
mcp_compose() { (cd "$MCP_DIR" && docker compose "$@"); }
api_compose config --quiet
mcp_compose config --quiet
api_compose config --services | grep -Fx -- "$API_SERVICE"
mcp_compose config --services | grep -Fx -- "$mcp_service"

stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup=$(mktemp -d "$BACKUP_ROOT/whale-$stamp.XXXXXX")
api_cid=$(api_compose ps -q "$API_SERVICE")
mcp_cid=$(mcp_compose ps -q "$mcp_service")
test -n "$api_cid" && test -n "$mcp_cid"
api_backup="local/criptoversus-api:pre-whale-$stamp"
mcp_backup="local/criptoversus-mcp:pre-whale-$stamp"
docker image tag "$(docker inspect --format '{{.Image}}' "$api_cid")" "$api_backup"
docker image tag "$(docker inspect --format '{{.Image}}' "$mcp_cid")" "$mcp_backup"
docker image save -o "$backup/images.tar" "$api_backup" "$mcp_backup"
printf '%s\n' "$api_backup" > "$backup/api-image-ref"
printf '%s\n' "$mcp_backup" > "$backup/mcp-image-ref"
sha256sum "$backup/images.tar" > "$backup/images.sha256"
~~~

Save the active Compose files and overrides, protected environment/secret sources, and current NPM Proxy Host settings to the protected backup directory. Use `install -m 600 -- "$SOURCE_FILE" "$backup/$BACKUP_NAME"` for each file with a distinct backup name. For NPM, save the existing Advanced configuration and the persisted proxy settings using the existing NPM backup workflow. Keep both the NPM configuration and its database snapshot protected. Avoid a full `docker inspect` or non-quiet `docker compose config` when backing up because they can print resolved credentials. Keep the live MCP SQLite volume mounted across releases and rollbacks.

### 2. Generate the key and block the public path

~~~bash
key_file=$(mktemp "$backup/whale-read.XXXXXX")
openssl rand -hex 32 > "$key_file"
test "$(wc -c < "$key_file")" -eq 65
docker inspect --format '{{(index .NetworkSettings.Networks "criptoversus-api_default").IPAddress}}' "$mcp_cid"
~~~

Inject the key from `key_file` using the protected configuration source of each service. Use the same value for `WhaleOcean__InternalRead__InternalApiKey` and `MCP_WHALE_OCEAN_INTERNAL_KEY`. Set `WhaleOcean__InternalRead__AllowedPeerAddresses__0` to the actual MCP transport address and use subsequent numeric entries only for MCP replicas. Keep `WhaleOcean__InternalRead__Enabled=false` and `MCP_WHALE_OCEAN_ENABLED=false` initially. Retain the existing `CRIPTO_VERSUS_API_BASE_URL` on the internal network. Keep the key out of Compose CLI arguments, shell history and logs.

Apply the Nginx `location` block above in the Advanced configuration of every API-facing NPM Proxy Host. Validate after saving. If a preexisting location has higher precedence, adjust the matching server configuration and retest through the public edge. Do not rely on an API 404 as evidence of a proxy block.

~~~bash
docker exec "$NPM_CONTAINER" nginx -t
~~~

### 3. Publish and validate the API

Use the approved revision to build the root `Dockerfile` when the API stack builds from source. If the stack uses a registry image, select the approved API image in the existing Compose configuration, then run `api_compose pull "$API_SERVICE"` and `api_compose up -d --no-deps --no-build "$API_SERVICE"` instead. Publish with the API flag disabled, check normal health, then enable the API read flag in the protected config and recreate only the API.

~~~bash
api_compose config --quiet
api_compose up -d --no-deps --build "$API_SERVICE"
api_compose ps "$API_SERVICE"
# Set WhaleOcean__InternalRead__Enabled=true in protected configuration.
api_compose up -d --no-deps --no-build --force-recreate "$API_SERVICE"
api_compose ps "$API_SERVICE"
~~~

Validate from the existing MCP container over the internal route. The MCP flag can remain off. The key goes over stdin, and the probe prints only HTTP status, cache policy and elapsed milliseconds. Use a positive numeric `MATCH_ID` with known data.

~~~bash
: "${MATCH_ID:?}"
mcp_compose exec -T "$mcp_service" node -e '
const fs = require("node:fs");
const id = process.argv[1];
if (!/^[1-9]\d*$/.test(id)) process.exit(2);
const key = fs.readFileSync(0, "utf8").trim();
const url = new URL("/internal/whale-ocean/matches/" + id + "/summary", process.env.CRIPTO_VERSUS_API_BASE_URL);
(async () => {
  for (const [label, headers, expected] of [
    ["missing", {}, 401],
    ["incorrect", {"X-Whale-Ocean-Read-Key": "intentionally-invalid"}, 401],
    ["valid", {"X-Whale-Ocean-Read-Key": key}, 200]
  ]) {
    const start = performance.now();
    const response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(5000) });
    const cache = response.headers.get("cache-control");
    console.log(label, response.status, cache, Math.round(performance.now() - start) + "ms");
    await response.body?.cancel();
    if (response.status !== expected || !/private/.test(cache ?? "") || !/no-store/.test(cache ?? "")) process.exitCode = 1;
  }
})().catch(() => { console.error("Private API probe failed"); process.exitCode = 1; });
' "$MATCH_ID" < "$key_file"
~~~

Run the following probe from outside the VPS for each public API hostname. Keep `PUBLIC_API_ORIGIN` limited to the public origin and use the same match ID as the successful internal probe. Repeat with a disposable staging read credential via `curl --header @-` and generate the header on stdin using `printf 'X-Whale-Ocean-Read-Key: %s\n' "$(cat "$STAGING_KEY_FILE")"` in a pipeline. Never use the production read key on the public route. Correlate requests in the NPM access log and verify the upstream was not contacted. Check forwarded-header spoofing in staging with a deliberately supplied `X-Forwarded-For` and confirm rejection.

~~~bash
for route in internal/whale-ocean INTERNAL/Whale-Ocean internal//whale-ocean internal/%77hale-ocean; do
  probe_id="whale-edge-$(date -u +%s)-$RANDOM"
  result=$(curl --silent --show-error --max-time 10 --path-as-is --output /dev/null \
    --write-out '%{http_code}' "${PUBLIC_API_ORIGIN%/}/$route/matches/$MATCH_ID/summary?probe=$probe_id")
  printf '%s %s\n' "$probe_id" "$result"
  test "$result" = 404 || exit 1
done
~~~

### 4. Publish and enable MCP

~~~bash
mcp_compose config --quiet
mcp_compose up -d --no-deps --build "$mcp_service"
mcp_compose ps "$mcp_service"
# Check the MCP IP again and update the API allowlist if it moved.
# Repeat the private API probe, then set MCP_WHALE_OCEAN_ENABLED=true in protected configuration.
mcp_compose up -d --no-deps --no-build --force-recreate "$mcp_service"
mcp_compose ps "$mcp_service"
~~~

The second recreation can also change the MCP IP. Recheck it and update the allowlist and recreate the API if needed. Use the public MCP URL with a Streamable HTTP client to test discovery and both calls. Supply the personal token through the client's protected configuration. Confirm anonymous `get_money_flow` is denied and authenticated `get_money_flow` succeeds. Keep the existing `MCP_PUBLIC_ENABLED` and `MCP_FUTURES_MULTIVERSE_ENABLED` settings unless their rollout is separately approved. With both enabled, verify 4 public tools and 8 with a token.

For direct checks with `curl` and `jq`, set `PUBLIC_MCP_ENDPOINT` to the existing HTTPS endpoint ending in `/mcp` and `MCP_TOKEN_FILE` to a protected file containing a test personal token. With all features enabled, run:

~~~bash
mcp_rpc() {
  local access=$1 payload=$2
  {
    if [ "$access" = token ]; then printf 'Authorization: Bearer %s\n' "$(cat "$MCP_TOKEN_FILE")"; fi
  } | curl --silent --show-error --max-time 10 --header @- \
    --header 'Content-Type: application/json' --header 'Accept: application/json, text/event-stream' \
    --data "$payload" "$PUBLIC_MCP_ENDPOINT"
}
list='{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
mcp_rpc public "$list" | jq -e '.result.tools | length == 4'
mcp_rpc token "$list" | jq -e '.result.tools | length == 8'
whale_call() {
  jq -cn --arg name "$1" --argjson matchId "$MATCH_ID" \
    '{jsonrpc:"2.0",id:2,method:"tools/call",params:{name:$name,arguments:{matchId:$matchId}}}'
}
mcp_rpc public "$(whale_call get_whale_activity)" \
  | jq -e '.result.structuredContent.assets | length > 0 and all(.[]; has("takerBuyQuote") | not)'
mcp_rpc public "$(whale_call get_money_flow)" | jq -e 'has("error") or .result.isError == true'
mcp_rpc token "$(whale_call get_money_flow)" \
  | jq -e '.result.structuredContent.assets | length > 0 and all(.[]; has("takerBuyQuote"))'
~~~

### 5. Measure and roll back independently

~~~bash
api_cid=$(api_compose ps -q "$API_SERVICE")
mcp_cid=$(mcp_compose ps -q "$mcp_service")
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' "$api_cid" "$mcp_cid"
docker stats --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' "$api_cid" "$mcp_cid"
~~~

Compare idle and loaded CPU and memory. Record private API and authenticated/public MCP latency separately, including cold fills and shared cache hits. Sample realistic traffic within the existing quotas and record p50, p95, error rate and database plan. Stop the continuous stats command with Ctrl+C.

For a flag-only rollback, set the relevant flag to `false` in protected configuration and rerun that service's `up -d --no-deps --no-build --force-recreate` command. If an image rollback is needed, load the backup if the local tags are absent, and create an image override for the affected stack only:

~~~bash
sha256sum --check "$backup/images.sha256"
docker image load -i "$backup/images.tar"
printf 'services:\n  %s:\n    image: %s\n' "$API_SERVICE" "$(cat "$backup/api-image-ref")" > "$backup/api-rollback.yml"
printf 'services:\n  %s:\n    image: %s\n' "$mcp_service" "$(cat "$backup/mcp-image-ref")" > "$backup/mcp-rollback.yml"
# In each affected stack, append its rollback file after the existing -f files.
# With one active Compose file per stack, run only the relevant command.
(cd "$API_DIR" && docker compose -f "$API_COMPOSE_FILE" -f "$backup/api-rollback.yml" \
  up -d --no-deps --no-build --pull never --force-recreate "$API_SERVICE")
(cd "$MCP_DIR" && docker compose -f "$MCP_COMPOSE_FILE" -f "$backup/mcp-rollback.yml" \
  up -d --no-deps --no-build --pull never --force-recreate "$mcp_service")
~~~

Restore only the affected service's protected configuration as needed. Keep the NPM deny rule. After an MCP rollback, verify that the Whale Ocean tools disappear; after an API rollback, verify that the private route returns 404. Do not restore SQLite merely to revert the image or feature flag.
