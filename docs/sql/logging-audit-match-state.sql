-- Supply clock_match_id, candle_match_a and candle_match_b as psql variables.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
SET LOCAL lock_timeout = '1s';

SELECT m.cd_match, m.in_status, m.dt_start_time, m.dt_end_time,
       now() - m.dt_start_time AS age,
       length(a.tx_symbol) AS left_symbol_length,
       length(b.tx_symbol) AS right_symbol_length,
       a.tx_symbol ~ '^[[:space:]]*$|[[:cntrl:]]' AS left_symbol_invalid,
       b.tx_symbol ~ '^[[:space:]]*$|[[:cntrl:]]' AS right_symbol_invalid,
       s."Status" AS candle_status, s."NextOpenUtc", s."UpdatedAtUtc", s."Complete",
       r.round_count, r.last_round_open
FROM match AS m
JOIN team AS ta ON ta.cd_team = m.cd_team_a
JOIN team AS tb ON tb.cd_team = m.cd_team_b
JOIN currency AS a ON a.cd_currency = ta.cd_currency
JOIN currency AS b ON b.cd_currency = tb.cd_currency
LEFT JOIN candle_battles_state AS s ON s."MatchId" = m.cd_match
LEFT JOIN LATERAL (
    SELECT count(*) AS round_count, max("OpenTimeUtc") AS last_round_open
    FROM candle_battles_round
    WHERE "MatchId" = m.cd_match
) AS r ON true
WHERE m.cd_match IN (:'clock_match_id'::integer, :'candle_match_a'::integer, :'candle_match_b'::integer)
ORDER BY m.cd_match;

SELECT in_status, dt_last_heartbeat, dt_last_cycle_start, dt_last_cycle_end, dt_last_success
FROM worker_status
ORDER BY dt_last_heartbeat DESC
LIMIT 10;

ROLLBACK;
