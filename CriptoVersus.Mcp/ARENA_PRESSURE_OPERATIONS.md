# Arena Pressure MCP operations

The API and MCP switches default to false. Publish API and MCP separately. The Web's use of the shared calculation library is part of its normal release and has no runtime dependency on either new version. Keep Worker, schema, existing Docker networks, port 8080 and other integrations on their current configurations.

## Protected configuration

| Component | Environment variable | Purpose |
| --- | --- | --- |
| API | `ArenaPressure__InternalRead__Enabled` | Enable the internal read. Default false. |
| API | `ArenaPressure__InternalRead__InternalApiKey` | Dedicated read key. |
| API | `ArenaPressure__InternalRead__AllowedPeerAddresses__0` | Exact address of the MCP transport peer at the API. Number subsequent entries for authorized replicas. |
| MCP | `MCP_ARENA_PRESSURE_ENABLED` | Enable both tools. Default false. |
| MCP | `MCP_ARENA_PRESSURE_INTERNAL_KEY` | Same dedicated key injected through protected configuration. |
| MCP | `CRIPTO_VERSUS_API_BASE_URL` | Existing private API origin, normally `http://criptoversus-api:8080`. |

Generate the key into a protected secret store or file. Keep it distinct from Whale Ocean, Futures Multiverse and Worker ingestion credentials. Send it only as `X-Arena-Pressure-Read-Key` on the private API route. MCP clients authenticate to the MCP server with their separate bearer tokens.

~~~bash
umask 077
key_file=$(mktemp)
openssl rand -hex 32 > "$key_file"
~~~

## Publish and verify

1. Back up the current API and MCP image references and protected configuration using the existing stack workflows. Publish the API from the approved revision with its switch initially false. Recreate only the API with `docker compose up -d --no-deps --no-build --force-recreate "$API_SERVICE"` after selecting or building the new image in the API stack.
2. Verify available API health and the private route returning 404 while disabled. Set the API flag to true in protected configuration and recreate only the API. From the allowed MCP peer, call `GET /internal/arena-pressure/matches/{matchId}/summary`. Expect 401 for missing or incorrect credentials, 200 for the valid key and a known match, and `Cache-Control: private, no-store`. The API omits this route from Swagger.
3. In staging, verify the public edge and any already reachable direct API address with the canonical path, mixed case, doubled slashes and percent-encoded letters such as `%61rena-pressure`. A disallowed transport peer must receive 404 even with a forged forwarding header and a disposable staging key. Do not use the production key in an external probe. Record which layer blocked the request. This release makes no infrastructure changes.
4. Build and publish only `criptoversus-mcp` using its existing Docker Compose project. Check if its transport address changed and reconcile the protected API allowlist before activating the MCP flag. Set `MCP_ARENA_PRESSURE_ENABLED=true` and recreate just MCP using `docker compose up -d --no-deps --no-build --force-recreate criptoversus-mcp`. With the other optional tools and the public plan enabled, verify 5 anonymous and 10 authenticated tools on discovery, along with the PT/EN portal and `/llms.txt`.
5. Try both MCP tools for a live match and a completed match. Verify that an anonymous call to `get_market_dominance` is rejected. Run concurrent calls for the same match and verify one API fill per MCP process, then verify expiration after 10 seconds. Check SQLite audit and GA4 metadata for tool outcomes without keys or payloads.

Use this private probe from the existing MCP container while its new feature is still disabled. It reads the key on stdin and emits only status and cache policy:

~~~bash
docker compose exec -T criptoversus-mcp node -e '
const id = process.argv[1];
if (!/^[1-9]\d*$/.test(id)) process.exit(2);
const path = "/internal/arena-pressure/matches/" + id + "/summary";
const url = new URL(path, process.env.CRIPTO_VERSUS_API_BASE_URL);
const key = require("node:fs").readFileSync(0, "utf8").trim();
(async () => {
  for (const [label, headers, expected] of [
    ["missing", {}, 401],
    ["invalid", {"X-Arena-Pressure-Read-Key": "intentionally-invalid"}, 401],
    ["valid", {"X-Arena-Pressure-Read-Key": key}, 200]
  ]) {
    const response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(5000) });
    const cache = response.headers.get("cache-control");
    console.log(label, response.status, cache);
    if (response.status !== expected || !/private/.test(cache ?? "") || !/no-store/.test(cache ?? "")) process.exitCode = 1;
    await response.body?.cancel();
  }
})().catch(() => { console.error("Private API probe failed"); process.exitCode = 1; });
' "$MATCH_ID" < "$key_file"
~~~

## Measure and roll back

The live read selects one match. A completed match adds a statement with two limited latest-row branches, using the existing index on match, team and capture time. In staging, use an execution plan on a long completed match to confirm the index and limit for each branch. Compare API p95, PostgreSQL reads, and API/MCP CPU and resident memory at idle and under representative concurrent calls. Distinguish API fills from MCP cache hits. The API limits concurrent Arena Pressure reads to two. MCP reads at most 8 KiB per upstream response.

For an MCP rollback, set `MCP_ARENA_PRESSURE_ENABLED=false` and recreate only MCP, or restore its backed-up image with the flag disabled. Preserve SQLite. For API rollback, disable `ArenaPressure__InternalRead__Enabled` and recreate only the API, or restore the previous API image. Verify private 404 and remove the dedicated credential if retiring the integration. No Web rollback or schema change is required.
