# JSON-RPC tool examples / Exemplos de ferramentas JSON-RPC

[English reference](INTEGRATION.md) · [Referência em português](INTEGRATION.pt-BR.md)

All IDs, values and timestamps are synthetic. Each request is a full POST body. The first response shows the full envelope; subsequent responses are excerpts of `result.structuredContent`.

Todos os IDs, valores e horários são sintéticos. Cada requisição é um corpo POST completo. A primeira resposta mostra o envelope completo; as seguintes são recortes de `result.structuredContent`.

Developer calls use `Authorization: Bearer <MCP_TOKEN>`. / Chamadas Developer usam `Authorization: Bearer <MCP_TOKEN>`.

## get_live_matches

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "get_live_matches", "arguments": {"limit": 5}}}
```

**Response / Resposta**

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"matches\":[{\"matchId\":42,\"homeSymbol\":\"BTCUSDT\",\"awaySymbol\":\"ETHUSDT\",\"score\":\"1 x 0\",\"status\":\"Ongoing\",\"minute\":5,\"elapsedMinutes\":5,\"remainingMinutes\":85,\"startTimeUtc\":\"2026-12-01T12:00:00Z\",\"scheduledEndTimeUtc\":\"2026-12-01T13:30:00Z\",\"scoreUpdatedAtUtc\":\"2026-12-01T12:04:56Z\",\"pctA\":0.8,\"pctB\":-0.1,\"publicUrl\":\"https://www.criptoversus.example/en/match/42/btc-vs-eth\",\"publicUrls\":{\"en\":\"https://www.criptoversus.example/en/match/42/btc-vs-eth\",\"pt\":\"https://www.criptoversus.example/pt/partida/42/btc-vs-eth\",\"zh\":\"https://www.criptoversus.example/zh/match/42/btc-vs-eth\"}}],\"cachedAt\":\"2026-12-01T12:05:02.000Z\",\"cacheHit\":false}"
      }
    ],
    "structuredContent": {
      "matches": [
        {
          "matchId": 42,
          "homeSymbol": "BTCUSDT",
          "awaySymbol": "ETHUSDT",
          "score": "1 x 0",
          "status": "Ongoing",
          "minute": 5,
          "elapsedMinutes": 5,
          "remainingMinutes": 85,
          "startTimeUtc": "2026-12-01T12:00:00Z",
          "scheduledEndTimeUtc": "2026-12-01T13:30:00Z",
          "scoreUpdatedAtUtc": "2026-12-01T12:04:56Z",
          "pctA": 0.8,
          "pctB": -0.1,
          "publicUrl": "https://www.criptoversus.example/en/match/42/btc-vs-eth",
          "publicUrls": {
            "en": "https://www.criptoversus.example/en/match/42/btc-vs-eth",
            "pt": "https://www.criptoversus.example/pt/partida/42/btc-vs-eth",
            "zh": "https://www.criptoversus.example/zh/match/42/btc-vs-eth"
          }
        }
      ],
      "cachedAt": "2026-12-01T12:05:02.000Z",
      "cacheHit": false
    }
  }
}
```

## get_hot_matches

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "get_hot_matches", "arguments": {"limit": 5, "minHotScore": 60}}}
```

**Response / Resposta**

```json
{
  "matches": [
    {
      "matchId": 42,
      "homeSymbol": "BTCUSDT",
      "awaySymbol": "ETHUSDT",
      "score": "1 x 0",
      "status": "Ongoing",
      "minute": 5,
      "hotScore": 72,
      "reason": "Gol recente"
    }
  ],
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": false
}
```

## get_multiverse_forecast

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get_multiverse_forecast", "arguments": {"matchId": 42}}}
```

**Response / Resposta**

```json
{
  "matchId": 42,
  "availability": "available",
  "freshness": "current",
  "forecast": {
    "sourceType": "live",
    "totalUniverses": 1000,
    "probabilityA": 0.55,
    "probabilityB": 0.4,
    "probabilityDraw": 0.05,
    "horizonMinutes": 30
  },
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": false
}
```

## get_whale_activity

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "get_whale_activity", "arguments": {"matchId": 42}}}
```

**Response / Resposta**

```json
{
  "matchId": 42,
  "windowKind": "live",
  "windowStartUtc": "2026-12-01T12:04:30Z",
  "windowEndUtc": "2026-12-01T12:05:00Z",
  "freshness": "current",
  "assets": [
    {
      "symbol": "BTCUSDT",
      "aggTradeCount": 5,
      "lastEventAtUtc": "2026-12-01T12:04:58Z",
      "visualPoints": 24,
      "financialDominance": "buy",
      "largeTradeCounts": {
        "large": 0,
        "shark": 1,
        "whale": 0
      }
    }
  ],
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": false
}
```

## get_arena_pressure

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "get_arena_pressure", "arguments": {"matchId": 42}}}
```

**Response / Resposta**

```json
{
  "matchId": 42,
  "phase": "live",
  "coverage": "both_assets",
  "freshness": "current",
  "assetA": {
    "symbol": "BTCUSDT",
    "pressurePercent": 60
  },
  "assetB": {
    "symbol": "ETHUSDT",
    "pressurePercent": 40
  },
  "dominantSide": "asset_a",
  "differencePercentagePoints": 20,
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": false
}
```

## get_candle_battle

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "get_candle_battle", "arguments": {"matchId": 42}}}
```

**Response / Resposta**

```json
{
  "matchId": 42,
  "phase": "live",
  "feedStatus": "live",
  "coverage": "partial",
  "final": false,
  "completedRounds": 1,
  "expectedRounds": 18,
  "scoreLeft": 1,
  "scoreRight": 0,
  "result": null,
  "winnerSymbol": null,
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": false
}
```

## get_match_stats

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "get_match_stats", "arguments": {"matchId": 42}}}
```

**Response / Resposta**

```json
{
  "match": {
    "matchId": 42,
    "homeSymbol": "BTCUSDT",
    "awaySymbol": "ETHUSDT",
    "scoreA": 1,
    "scoreB": 0,
    "score": "1 x 0",
    "candleBattleLeftWins": 1,
    "candleBattleRightWins": 0
  },
  "pool": {
    "totalPoolAmount": 2.5,
    "totalWalletCount": 3
  },
  "scoreEvents": {
    "total": 1,
    "byTeam": {
      "BTCUSDT": 1
    }
  },
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": false
}
```

## get_rankings

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 8, "method": "tools/call", "params": {"name": "get_rankings", "arguments": {"type": "teams", "limit": 10}}}
```

**Response / Resposta**

```json
{
  "type": "teams",
  "totalItems": 30,
  "rankings": [
    {
      "rank": 1,
      "teamId": 7,
      "symbol": "BTCUSDT",
      "matches": 12,
      "wins": 7,
      "losses": 3,
      "draws": 2,
      "winRate": 58.33,
      "currentStreak": "W2",
      "momentum": "Hot"
    }
  ],
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": false
}
```

## get_universe_distribution

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": {"name": "get_universe_distribution", "arguments": {"matchId": 42}}}
```

**Response / Resposta**

```json
{
  "matchId": 42,
  "availability": "available",
  "freshness": "current",
  "forecast": {
    "sourceType": "live",
    "totalUniverses": 1000,
    "probabilityA": 0.55,
    "probabilityB": 0.4,
    "probabilityDraw": 0.05,
    "horizonMinutes": 30,
    "winsA": 550,
    "winsB": 400,
    "draws": 50,
    "correlation": 0.61
  },
  "charts": {
    "totalUniverses": 1000,
    "returnHistogram": [
      {
        "minPercent": -1,
        "maxPercent": 1,
        "countA": 730,
        "countB": 800
      }
    ]
  },
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": true
}
```

## get_money_flow

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 10, "method": "tools/call", "params": {"name": "get_money_flow", "arguments": {"matchId": 42}}}
```

**Response / Resposta**

```json
{
  "matchId": 42,
  "windowKind": "live",
  "assets": [
    {
      "symbol": "BTCUSDT",
      "quoteCurrency": "USDT",
      "takerBuyQuote": "1200.25",
      "takerSellQuote": "800.75",
      "netQuote": "399.50",
      "financialDominance": "buy",
      "financialCoverage": {
        "status": "complete",
        "coveredAggTradeCount": 5
      }
    }
  ],
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": true
}
```

## get_market_dominance

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 11, "method": "tools/call", "params": {"name": "get_market_dominance", "arguments": {"matchId": 42}}}
```

**Response / Resposta**

```json
{
  "matchId": 42,
  "phase": "live",
  "coverage": "both_assets",
  "freshness": "current",
  "assetA": {
    "symbol": "BTCUSDT",
    "pressurePercent": 60,
    "variationPercent": 1.3,
    "quoteVolume24h": "9521000.50",
    "quoteCurrency": "USDT"
  },
  "assetB": {
    "symbol": "ETHUSDT",
    "pressurePercent": 40
  },
  "dominantSide": "asset_a",
  "differencePercentagePoints": 20,
  "components": {
    "scoreA": 1,
    "scoreB": 0,
    "leaderSymbol": "BTCUSDT",
    "momentumOwnerSymbol": "BTCUSDT",
    "competitiveness": 70,
    "effectiveHotScore": 70
  },
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": true
}
```

## get_candle_battle_rounds

**Request / Requisição**

```json
{"jsonrpc": "2.0", "id": 12, "method": "tools/call", "params": {"name": "get_candle_battle_rounds", "arguments": {"matchId": 42, "offset": 0, "limit": 5}}}
```

**Response / Resposta**

```json
{
  "matchId": 42,
  "phase": "live",
  "feedStatus": "live",
  "coverage": "partial",
  "final": false,
  "completedRounds": 1,
  "expectedRounds": 18,
  "scoreLeft": 1,
  "scoreRight": 0,
  "result": null,
  "winnerSymbol": null,
  "offset": 0,
  "limit": 5,
  "nextOffset": null,
  "rounds": [
    {
      "roundNumber": 1,
      "startTimeMs": 1796126400000,
      "endTimeMs": 1796126700000,
      "confirmedAtMs": 1796126701000,
      "winner": "left",
      "state": "confirmed",
      "pointLeft": 1,
      "pointRight": 0,
      "scoreLeft": 1,
      "scoreRight": 0,
      "returnLeftPercent": 0.8,
      "returnRightPercent": -0.1
    }
  ],
  "cachedAt": "2026-12-01T12:05:02.000Z",
  "cacheHit": false
}
```

## Errors and missing data / Erros e dados ausentes

Invalid or revoked credentials produce HTTP 401. / Credenciais inválidas ou revogadas geram HTTP 401.

```json
{"error":"Missing or invalid bearer token."}
```

A nonexistent match in Match Stats produces a tool error even with HTTP 200. / Uma partida inexistente em Match Stats gera erro de ferramenta mesmo com HTTP 200.

```json
{"jsonrpc":"2.0","id":7,"result":{"content":[{"type":"text","text":"Match 42 was not found."}],"isError":true}}
```

A request for a known match with no Multiverse forecast can succeed. This is a structured-content excerpt. / Uma partida conhecida sem previsão Multiverse pode gerar resposta válida. Este é um recorte de structuredContent.

```json
{"matchId":42,"availability":"no_forecast_yet","forecast":null,"freshness":null}
```
