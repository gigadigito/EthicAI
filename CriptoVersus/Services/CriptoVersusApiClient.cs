using DTOs;
using Blazored.SessionStorage;
using BLL.Positions;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace CriptoVersus.Web.Services;

public sealed class CriptoVersusApiClient
{
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan BearerTokenTimeout = TimeSpan.FromSeconds(2);
    private static readonly TimeSpan CoinSocialProfileCacheDuration = TimeSpan.FromMinutes(10);
    private static readonly ConcurrentDictionary<string, CachedCoinSocialProfileResult> CoinSocialProfileCache = new();
    private readonly HttpClient _http;
    private readonly ISessionStorageService _sessionStorage;
    private readonly Uri? _publicApiBaseAddress;
    private readonly ILogger<CriptoVersusApiClient> _logger;
    private readonly IConfiguration _configuration;

    public CriptoVersusApiClient(
        IHttpClientFactory factory,
        ISessionStorageService sessionStorage,
        IConfiguration configuration,
        ILogger<CriptoVersusApiClient> logger)
    {
        _http = factory.CreateClient("CriptoVersusApi");
        _sessionStorage = sessionStorage;
        _configuration = configuration;
        _publicApiBaseAddress = TryBuildBaseAddress(configuration["Api:BaseUrl"]);
        _logger = logger;
    }

    public string BuildApiUrl(string? relativePath)
    {
        if (string.IsNullOrWhiteSpace(relativePath))
            return _http.BaseAddress?.ToString() ?? string.Empty;

        if (Uri.TryCreate(relativePath, UriKind.Absolute, out var absoluteUri))
            return absoluteUri.ToString();

        if (_http.BaseAddress is null)
            throw new InvalidOperationException("CriptoVersusApi BaseAddress is not configured.");

        return new Uri(_http.BaseAddress, relativePath.TrimStart('/')).ToString();
    }
    public async Task<AssetPriceSnapshotDto?> GetAssetPriceSnapshotAsync(
    string symbol,
    CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(symbol))
            return null;

        var safeSymbol = Uri.EscapeDataString(symbol.Trim());

        try
        {
            return await GetFromJsonWithBearerAsync<AssetPriceSnapshotDto>(
                $"api/stats/assets/{safeSymbol}/price-snapshot",
                ct);
        }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
    }
    public string BuildBinanceIconUrl(string? symbol)
    {
        var normalized = EnvironmentIsolationGuard.NormalizeBinanceIconSymbol(symbol);
        if (string.IsNullOrWhiteSpace(normalized))
            return string.Empty;

        var browserApiBaseAddress = _publicApiBaseAddress ?? _http.BaseAddress;
        if (browserApiBaseAddress is null)
            return EnvironmentIsolationGuard.BuildBinanceIconUrl(normalized);

        return new Uri(
            browserApiBaseAddress,
            $"api/icons/binance/{Uri.EscapeDataString(normalized)}").ToString();
    }

    public async Task<DashboardSnapshotDto?> GetDashboardSnapshotAsync(
      CancellationToken ct = default)
    {
        return await GetFromJsonWithBearerAsync<DashboardSnapshotDto>(
            "api/Dashboard/snapshot", ct);
    }
    public async Task<MatchDto?> GetMatchBySymbolsAsync(string symbolA, string symbolB, CancellationToken ct = default)
    {
        var url =
            $"api/Matches/by-symbols?symbolA={Uri.EscapeDataString(symbolA)}&symbolB={Uri.EscapeDataString(symbolB)}";

        return await GetFromJsonWithBearerAsync<MatchDto>(url, ct);
    }

    public async Task<MatchDto?> GetMatchByIdAsync(int matchId, CancellationToken ct = default)
        => await GetMatchByIdAsync(matchId, includeParticipants: true, ct);

    public async Task<MatchDto?> GetMatchByIdAsync(
        int matchId,
        bool includeParticipants,
        CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<MatchDto>(
            $"api/Matches/{matchId}?includeParticipants={includeParticipants.ToString().ToLowerInvariant()}",
            ct);

    public Task<WhaleOceanScoreboardDto?> GetWhaleOceanScoreboardAsync(
        int matchId,
        CancellationToken ct = default)
        => GetFromJsonWithBearerAsync<WhaleOceanScoreboardDto>(
            $"api/matches/{matchId}/whale-ocean/scoreboard", ct);

    public async Task<FuturesMultiverseDto?> GetFuturesMultiverseAsync(
        int matchId,
        CancellationToken ct = default)
    {
        if (matchId <= 0)
            return null;

        try
        {
            using var request = new HttpRequestMessage(
                HttpMethod.Get,
                $"api/v1/futures-multiverse/{matchId}");
            var internalKey = _configuration["FuturesMultiverse:InternalApiKey"]?.Trim();
            if (!string.IsNullOrWhiteSpace(internalKey))
                request.Headers.TryAddWithoutValidation("X-Futures-Multiverse-Key", internalKey);

            using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<FuturesMultiverseDto>(cancellationToken: ct);
        }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public Task<CandleBattlesFeedDto?> GetCandleBattlesAsync(int matchId, long? after = null, CancellationToken ct = default)
        => GetFromJsonWithBearerAsync<CandleBattlesFeedDto>($"api/matches/{matchId}/candle-battles?take=200" +
            (after.HasValue ? $"&after={after.Value}" : string.Empty), ct);

    public Task<MatchMoneyFlowHistoryDto?> GetCandleBattleMoneyFlowHistoryAsync(
        int matchId,
        int bucketMs = 1000,
        long? afterEventTimeMs = null,
        long? afterId = null,
        int take = 5000,
        CancellationToken ct = default)
    {
        var safeTake = Math.Clamp(take, 1, 5000);
        var url = $"api/matches/{matchId}/candle-battles/money-flow?bucketMs={bucketMs}&take={safeTake}";
        if (afterEventTimeMs.HasValue)
            url += $"&afterEventTimeMs={afterEventTimeMs.Value}";
        if (afterId.HasValue)
            url += $"&afterId={afterId.Value}";
        return GetFromJsonWithBearerAsync<MatchMoneyFlowHistoryDto>(url, ct);
    }

    public Task<CandleBattleArcadeTurboDetailResponse?> GetCandleBattleArcadeTurboDetailAsync(
        int matchId,
        CancellationToken ct = default)
        => GetCandleBattleArcadeTurboDetailAsync(matchId, "pt-BR", includeRounds: true, ct);

    public async Task<CandleBattleArcadeTurboDetailResponse?> GetCandleBattleArcadeTurboDetailAsync(
        int matchId,
        string language,
        bool includeRounds = true,
        CancellationToken ct = default)
    {
        if (matchId <= 0) return null;
        var path = $"api/social/candle-battle-arcade-turbo/{matchId}?language={Uri.EscapeDataString(language)}&includeRounds={(includeRounds ? "true" : "false")}";
        try { return await GetFromJsonWithBearerAsync<CandleBattleArcadeTurboDetailResponse>(path, ct); }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound) { return null; }
    }

    public async Task<List<MatchMetricSnapshotDto>?> GetMatchMetricSnapshotsAsync(
        int matchId,
        int take = 500,
        CancellationToken ct = default)
    {
        var safeTake = Math.Clamp(take, 1, 1000);
        return await GetFromJsonWithBearerAsync<List<MatchMetricSnapshotDto>>(
            $"api/Matches/{matchId}/metric-snapshots?take={safeTake}",
            ct);
    }

    public Task<List<MatchScoreEventDto>?> GetMatchScoreEventsAsync(
        int matchId,
        CancellationToken ct = default)
        => GetMatchScoreEventsAsync(matchId, language: null, ct);

    public async Task<List<MatchScoreEventDto>?> GetMatchScoreEventsAsync(
        int matchId,
        string? language,
        CancellationToken ct = default)
    {
        var query = string.IsNullOrWhiteSpace(language)
            ? string.Empty
            : $"?language={Uri.EscapeDataString(language)}";

        return await GetFromJsonWithBearerAsync<List<MatchScoreEventDto>>(
            $"api/Matches/{matchId}/score-events{query}",
            ct);
    }

    public async Task<ArenaSentimentPairDto?> GetMatchArenaSentimentAsync(
        int matchId,
        CancellationToken ct = default)
    {
        return await GetFromJsonWithBearerAsync<ArenaSentimentPairDto>(
            $"api/Matches/{matchId}/arena-sentiment",
            ct);
    }

    public async Task<List<MatchDto>?> GetMatchesAsync(CancellationToken ct = default)
        => await GetMatchesAsync(includeParticipants: false, status: null, take: 50, ct);

    public async Task<List<MatchDto>?> GetMatchesAsync(
        bool includeParticipants,
        CancellationToken ct = default)
        => await GetMatchesAsync(includeParticipants, status: null, take: 50, ct);

    public async Task<List<MatchDto>?> GetMatchesAsync(
        bool includeParticipants,
        string? status = null,
        int take = 50,
        CancellationToken ct = default)
    {
        var safeTake = Math.Clamp(take, 1, 200);
        var path = $"api/Matches?includeParticipants={includeParticipants.ToString().ToLowerInvariant()}&take={safeTake}";
        if (!string.IsNullOrWhiteSpace(status))
            path += $"&status={Uri.EscapeDataString(status)}";

        return await GetFromJsonAnonymousAsync<List<MatchDto>>(path, ct);
    }

    public async Task<List<MatchDto>?> GetMatchesAsync(
        string? status,
        int take,
        CancellationToken ct = default)
        => await GetFromJsonAnonymousAsync<List<MatchDto>>(
            $"api/Matches?includeParticipants=false&take={Math.Clamp(take, 1, 200)}{(string.IsNullOrWhiteSpace(status) ? string.Empty : $"&status={Uri.EscapeDataString(status)}")}",
            ct);

    public async Task<CommunityMatchCreationResult> CreateCommunityMatchAsync(
        CommunityMatchCreateRequestDto request,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        var requestUri = BuildApiUrl("api/matches/community");

        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, requestUri)
        {
            Content = JsonContent.Create(request)
        };

        await AddBearerTokenAsync(httpRequest);

        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeoutCts.CancelAfter(RequestTimeout);

        try
        {
            using var response = await _http.SendAsync(httpRequest, timeoutCts.Token);
            var rawBody = await response.Content.ReadAsStringAsync(timeoutCts.Token);

            _logger.LogInformation(
                "[COMMUNITY_MATCH_HTTP] Method=POST Url={Url} StatusCode={StatusCode} Success={Success} BodyLength={BodyLength}",
                requestUri,
                (int)response.StatusCode,
                response.IsSuccessStatusCode,
                rawBody?.Length ?? 0);

            if (response.IsSuccessStatusCode)
            {
                CommunityMatchCreateResponseDto? payload;

                try
                {
                    payload = string.IsNullOrWhiteSpace(rawBody)
                        ? null
                        : JsonSerializer.Deserialize<CommunityMatchCreateResponseDto>(
                            rawBody,
                            new JsonSerializerOptions(JsonSerializerDefaults.Web));
                }
                catch (JsonException ex)
                {
                    _logger.LogError(
                        ex,
                        "[COMMUNITY_MATCH_DESERIALIZE_ERROR] StatusCode={StatusCode} Body={Body}",
                        (int)response.StatusCode,
                        TruncateForLog(rawBody));

                    return new CommunityMatchCreationResult(
                        false,
                        response.StatusCode,
                        null,
                        "invalidSuccessResponse",
                        $"A API retornou HTTP {(int)response.StatusCode}, mas a resposta n�o p�de ser interpretada.",
                        null,
                        TruncateForDisplay(rawBody));
                }

                if (payload is null)
                {
                    return new CommunityMatchCreationResult(
                        false,
                        response.StatusCode,
                        null,
                        "emptySuccessResponse",
                        $"A API retornou HTTP {(int)response.StatusCode}, mas o corpo veio vazio.",
                        null,
                        null);
                }

                return new CommunityMatchCreationResult(
                    true,
                    response.StatusCode,
                    payload,
                    payload.MessageCode,
                    payload.Message,
                    payload.RetryAfterSeconds,
                    null);
            }

            var error = TryParseCommunityMatchError(rawBody);
            var retryAfter = response.Headers.RetryAfter?.Delta is TimeSpan delta
                ? Math.Max(1, (int)Math.Ceiling(delta.TotalSeconds))
                : error.RetryAfterSeconds;

            var messageCode = !string.IsNullOrWhiteSpace(error.MessageCode)
                ? error.MessageCode
                : $"http{(int)response.StatusCode}";

            var message = !string.IsNullOrWhiteSpace(error.Message)
                ? error.Message
                : !string.IsNullOrWhiteSpace(error.Detail)
                    ? error.Detail
                    : string.IsNullOrWhiteSpace(rawBody)
                        ? $"A API retornou HTTP {(int)response.StatusCode} sem conte�do."
                        : $"HTTP {(int)response.StatusCode}: {TruncateForDisplay(rawBody)}";

            _logger.LogWarning(
                "[COMMUNITY_MATCH_HTTP_ERROR] Url={Url} StatusCode={StatusCode} MessageCode={MessageCode} Message={Message} Detail={Detail} Body={Body}",
                requestUri,
                (int)response.StatusCode,
                messageCode,
                error.Message,
                error.Detail,
                TruncateForLog(rawBody));

            return new CommunityMatchCreationResult(
                false,
                response.StatusCode,
                null,
                messageCode,
                message,
                retryAfter,
                error.Detail);
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested && timeoutCts.IsCancellationRequested)
        {
            _logger.LogError(
                ex,
                "[COMMUNITY_MATCH_TIMEOUT] Url={Url} TimeoutSeconds={TimeoutSeconds}",
                requestUri,
                RequestTimeout.TotalSeconds);

            return new CommunityMatchCreationResult(
                false,
                HttpStatusCode.RequestTimeout,
                null,
                "requestTimeout",
                $"A API n�o respondeu em at� {(int)RequestTimeout.TotalSeconds} segundos.",
                null,
                ex.Message);
        }
        catch (HttpRequestException ex)
        {
            var statusCode = ex.StatusCode ?? HttpStatusCode.ServiceUnavailable;

            _logger.LogError(
                ex,
                "[COMMUNITY_MATCH_HTTP_EXCEPTION] Url={Url} StatusCode={StatusCode}",
                requestUri,
                ex.StatusCode.HasValue ? (int)ex.StatusCode.Value : null);

            return new CommunityMatchCreationResult(
                false,
                statusCode,
                null,
                "httpRequestFailed",
                ex.Message,
                null,
                ex.InnerException?.Message);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(
                ex,
                "[COMMUNITY_MATCH_CLIENT_ERROR] Url={Url}",
                requestUri);

            return new CommunityMatchCreationResult(
                false,
                HttpStatusCode.InternalServerError,
                null,
                "clientException",
                ex.Message,
                null,
                ex.InnerException?.Message);
        }
    }

    public async Task<List<SocialHotMatchDto>?> GetSocialHotMatchesAsync(CancellationToken ct = default)
        => await GetFromJsonAnonymousAsync<List<SocialHotMatchDto>>("api/social/hot-matches", ct);
    public async Task<SocialWinRate24hDto?> GetSocialWinRate24hAsync(CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<SocialWinRate24hDto>("api/social/win-rate-24h", ct);

    /// <summary>
    /// Leitura da analise social do Price Crossover de uma partida. Endpoint somente leitura,
    /// sem efeito colateral sobre reservas ou publicacoes.
    /// Retorna null quando a partida nao existe (HTTP 404). Demais falhas lancam excecao.
    /// </summary>
    public async Task<PriceCrossoverSocialResponse?> GetPriceCrossoverSocialAsync(
        int matchId,
        string language,
        bool includeSeries,
        CancellationToken ct = default)
    {
        if (matchId <= 0)
            return null;

        var safeLanguage = string.IsNullOrWhiteSpace(language) ? "pt-BR" : language.Trim();
        var path =
            $"api/social/price-crossover/{matchId}" +
            $"?language={Uri.EscapeDataString(safeLanguage)}" +
            $"&includeSeries={(includeSeries ? "true" : "false")}";

        try
        {
            return await GetFromJsonWithBearerAsync<PriceCrossoverSocialResponse>(path, ct);
        }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)
        {
            _logger.LogInformation(
                "[PRICE_CROSSOVER_SOCIAL] Match {MatchId} not found (HTTP 404).",
                matchId);
            return null;
        }
    }

    public async Task<CandleBattleSocialResponse?> GetCandleBattleSocialAsync(
        int matchId, string language, bool includeRounds = true, CancellationToken ct = default)
    {
        if (matchId <= 0) return null;
        var path = $"api/social/candle-battle/{matchId}?language={Uri.EscapeDataString(language)}" +
            $"&includeRounds={(includeRounds ? "true" : "false")}";
        try { return await GetFromJsonWithBearerAsync<CandleBattleSocialResponse>(path, ct); }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound) { return null; }
    }

    public async Task<List<MatchDto>?> GetDailyHotMatchCandidatesAsync(
    int hours = 24,
    int take = 100,
    CancellationToken ct = default)
    {
        var safeHours = Math.Clamp(hours, 1, 72);
        var safeTake = Math.Clamp(take, 1, 500);

        var path =
            $"api/social/hot-matches/daily" +
            $"?hours={safeHours}" +
            $"&take={safeTake}";

        return await GetFromJsonWithBearerAsync<List<MatchDto>>(path, ct);
    }
    public async Task<TvHotMatchDto?> GetTvHotMatchAsync(CancellationToken ct = default)
        => await GetFromJsonAnonymousAsync<TvHotMatchDto>("api/tv/hot-match", ct);

    public async Task<TvNarrationResponse?> GenerateTvNarrationAsync(
        int matchId,
        TvNarrationRequest request,
        CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<TvNarrationResponse>($"api/tv/narration/{matchId}", request, ct);

    public async Task<WorkerStatusDto?> GetWorkerStatusAsync(CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<WorkerStatusDto>("api/Worker/status", ct);

    public async Task<MyWalletDto?> GetMyWalletAsync(CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<MyWalletDto>("api/wallet/me", ct);

    public async Task<WalletActionResultDto?> ClaimAvailableReturnsAsync(
        ClaimAvailableReturnsRequest? request = null,
        CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<WalletActionResultDto>("api/wallet/claim", request ?? new ClaimAvailableReturnsRequest(), ct);

    public async Task<WalletActionResultDto?> WithdrawSystemBalanceAsync(
        WithdrawSystemBalanceRequest request,
        CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<WalletActionResultDto>("api/wallet/withdraw", request, ct);

    public async Task<TeamPositionDto?> RequestClosePositionAsync(
        int positionId,
        CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<TeamPositionDto>($"api/positions/{positionId}/close", new { }, ct);

    public async Task<TeamPositionDto?> CreateOrIncreasePositionAsync(
        CreateTeamPositionRequest request,
        CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<TeamPositionDto>("api/positions", request, ct);

    public async Task<OpenDirectPositionResultDto?> OpenDirectPositionAsync(
        OpenDirectPositionRequest request,
        CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<OpenDirectPositionResultDto>("api/wallet/open-position-direct", request, ct);

    public async Task<List<PositionAssetOptionDto>?> GetPositionAssetsAsync(
        string? search = null,
        int take = 40,
        CancellationToken ct = default)
    {
        var safeTake = Math.Clamp(take, 1, 60);
        var queries = new[]
        {
            string.IsNullOrWhiteSpace(search)
                ? $"api/wallet/position-assets?take={safeTake}"
                : $"api/wallet/position-assets?take={safeTake}&search={Uri.EscapeDataString(search)}",
            string.IsNullOrWhiteSpace(search)
                ? $"api/positions/assets?take={safeTake}"
                : $"api/positions/assets?take={safeTake}&search={Uri.EscapeDataString(search)}"
        };

        foreach (var query in queries)
        {
            try
            {
                return await GetFromJsonWithBearerAsync<List<PositionAssetOptionDto>>(query, ct);
            }
            catch (HttpRequestException ex) when (IsRoutingFallbackStatus(ex.StatusCode))
            {
                continue;
            }
        }

        return await BuildPositionAssetsFallbackFromMatchesAsync(search, safeTake, ct);
    }

    public async Task<UserMatchHistoryPageDto?> GetWalletHistoryMatchesAsync(
        int userId,
        int teamId,
        int page = 1,
        int pageSize = 10,
        string status = "all",
        CancellationToken ct = default)
    {
        var url = $"api/users/{userId}/wallet-history/{teamId}/matches?page={page}&pageSize={pageSize}&status={Uri.EscapeDataString(status)}";
        return await GetFromJsonWithBearerAsync<UserMatchHistoryPageDto>(url, ct);
    }

    public async Task<AdminSystemDto?> GetAdminSystemAsync(CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<AdminSystemDto>("api/admin/system", ct);

    public async Task<AudioAssetAdminListResponseDto?> GetAudioAssetsAsync(string queryString, CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<AudioAssetAdminListResponseDto>($"api/audio-assets{queryString}", ct);

    public async Task<AudioAssetAdminListItemDto?> GetAudioAssetAsync(long id, CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<AudioAssetAdminListItemDto>($"api/audio-assets/{id}", ct);

    public async Task<AudioAssetFilesystemResponseDto?> GetAudioAssetFilesystemAsync(CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<AudioAssetFilesystemResponseDto>("api/audio-assets/filesystem", ct);

    public async Task<AudioAssetAdminActionResultDto?> DisableAudioAssetAsync(long id, CancellationToken ct = default)
        => await SendJsonWithBearerAsync<AudioAssetAdminActionResultDto>(HttpMethod.Patch, $"api/audio-assets/{id}/disable", static () => JsonContent.Create(new { }), ct);

    public async Task<AudioAssetAdminActionResultDto?> DeleteAudioAssetRecordAsync(long id, CancellationToken ct = default)
        => await SendJsonWithBearerAsync<AudioAssetAdminActionResultDto>(HttpMethod.Delete, $"api/audio-assets/{id}", static () => null, ct);

    public async Task<AudioAssetAdminActionResultDto?> DeleteAudioAssetFileAndRecordAsync(long id, CancellationToken ct = default)
        => await SendJsonWithBearerAsync<AudioAssetAdminActionResultDto>(HttpMethod.Delete, $"api/audio-assets/{id}/file-and-record", static () => null, ct);

    public async Task<AudioAssetAdminActionResultDto?> BulkDisableAudioAssetsAsync(IReadOnlyList<long> ids, CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<AudioAssetAdminActionResultDto>("api/audio-assets/bulk-disable", new AudioAssetBulkActionRequestDto { AssetIds = ids }, ct);

    public async Task<AudioAssetAdminActionResultDto?> BulkDeleteAudioAssetsFileAndRecordAsync(IReadOnlyList<long> ids, CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<AudioAssetAdminActionResultDto>("api/audio-assets/bulk-delete-file-and-record", new AudioAssetBulkActionRequestDto { AssetIds = ids }, ct);

    public async Task<AudioAssetAdminActionResultDto?> DeleteOrphanAudioAssetRecordsAsync(CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<AudioAssetAdminActionResultDto>("api/audio-assets/maintenance/delete-orphan-records", new { }, ct);

    public async Task<AudioAssetMaintenanceDisableSuspectResponseDto?> DisableSuspectAudioAssetsAsync(AudioAssetMaintenanceDisableSuspectRequestDto request, CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<AudioAssetMaintenanceDisableSuspectResponseDto>("api/audio-assets/maintenance/disable-suspect", request, ct);

    public async Task<AudioAssetTestGenerateResponseDto?> GenerateTestAudioAsync(AudioAssetTestGenerateRequestDto request, CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<AudioAssetTestGenerateResponseDto>("api/audio-assets/test-generate", request, ct);

    public async Task<AudioAssetTestStatusResponseDto?> GetTestAudioStatusAsync(long jobId, CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<AudioAssetTestStatusResponseDto>($"api/audio-assets/test-status/{jobId}", ct);

    public async Task<AudioResolveResponse?> ResolveAudioAsync(AudioResolveRequest request, CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<AudioResolveResponse>("api/audio/resolve", request, ct);

    public async Task<AudioResolveDiagnosticPreviewDto?> PostAudioResolveTestAsync(AudioResolveRequest request, CancellationToken ct = default)
        => await PostAsJsonWithBearerAsync<AudioResolveDiagnosticPreviewDto>("api/audio/test-resolve", request, ct);

    public async Task<TokenomicsDto?> GetTokenomicsAsync(CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<TokenomicsDto>("api/tokenomics", ct);

    public async Task<CoinSocialProfileDto?> GetCoinSocialProfileAsync(
        string? symbol = null,
        string? coinGeckoId = null,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(symbol) && string.IsNullOrWhiteSpace(coinGeckoId))
            return null;

        var cacheKey = BuildCoinSocialProfileCacheKey(symbol, coinGeckoId);
        if (CoinSocialProfileCache.TryGetValue(cacheKey, out var cached)
            && (DateTimeOffset.UtcNow - cached.CachedAtUtc) <= CoinSocialProfileCacheDuration)
        {
            return cached.Profile;
        }

        var query = new List<string>();
        if (!string.IsNullOrWhiteSpace(symbol))
            query.Add($"symbol={Uri.EscapeDataString(symbol)}");
        if (!string.IsNullOrWhiteSpace(coinGeckoId))
            query.Add($"coingecko_id={Uri.EscapeDataString(coinGeckoId)}");

        try
        {
            var profile = await GetFromJsonWithBearerAsync<CoinSocialProfileDto>($"api/coin-social-profile?{string.Join("&", query)}", ct);
            CoinSocialProfileCache[cacheKey] = new CachedCoinSocialProfileResult(DateTimeOffset.UtcNow, profile);
            return profile;
        }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)
        {
            CoinSocialProfileCache[cacheKey] = new CachedCoinSocialProfileResult(DateTimeOffset.UtcNow, null);
            return null;
        }
    }

    public async Task<StatsOverviewDto?> GetStatsOverviewAsync(CancellationToken ct = default)
        => await GetStatsOverviewAsync(search: null, ct);

    public async Task<StatsOverviewDto?> GetStatsOverviewAsync(string? search, CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<StatsOverviewDto>(
            string.IsNullOrWhiteSpace(search)
                ? "api/stats/overview"
                : $"api/stats/overview?search={Uri.EscapeDataString(search)}",
            ct);

    public async Task<List<StatsArenaTeamDto>?> GetStatsTeamsAsync(CancellationToken ct = default)
        => await GetStatsTeamsAsync(search: null, ct);

    public async Task<List<StatsArenaTeamDto>?> GetStatsTeamsAsync(string? search, CancellationToken ct = default)
    {
        var response = await GetStatsTeamsAsync(search, page: 1, pageSize: 100, sort: null, ct);
        return response?.Items;
    }

    public async Task<PagedResultDto<StatsArenaTeamDto>?> GetStatsTeamsAsync(
        string? search,
        int page,
        int pageSize,
        string? sort,
        CancellationToken ct = default)
    {
        var safePage = Math.Max(1, page);
        var safePageSize = Math.Clamp(pageSize, 10, 100);
        var query = new List<string>
        {
            $"page={safePage}",
            $"pageSize={safePageSize}"
        };

        if (!string.IsNullOrWhiteSpace(search))
            query.Add($"search={Uri.EscapeDataString(search)}");

        if (!string.IsNullOrWhiteSpace(sort))
            query.Add($"sort={Uri.EscapeDataString(sort)}");

        return await GetFromJsonWithBearerAsync<PagedResultDto<StatsArenaTeamDto>>(
            $"api/stats/teams?{string.Join("&", query)}",
            ct);
    }

    public async Task<StatsArenaTeamDetailDto?> GetStatsTeamDetailAsync(string slug, CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<StatsArenaTeamDetailDto>($"api/stats/teams/{Uri.EscapeDataString(slug)}", ct);

    public async Task<StatsArenaInvestmentContextDto?> GetStatsTeamInvestmentContextAsync(string slug, CancellationToken ct = default)
        => await GetFromJsonWithBearerAsync<StatsArenaInvestmentContextDto>($"api/stats/teams/{Uri.EscapeDataString(slug)}/investment-context", ct);

    private static string BuildCoinSocialProfileCacheKey(string? symbol, string? coinGeckoId)
        => $"{symbol?.Trim().ToUpperInvariant() ?? string.Empty}|{coinGeckoId?.Trim().ToLowerInvariant() ?? string.Empty}";

    private async Task<T?> GetFromJsonAnonymousAsync<T>(
        string url,
        CancellationToken ct = default)
        => await SendJsonAsync<T>(HttpMethod.Get, url, static () => null, includeBearerToken: false, ct).ConfigureAwait(false);

    private async Task<T?> GetFromJsonWithBearerAsync<T>(
        string url,
        CancellationToken ct = default)
        => await SendJsonAsync<T>(HttpMethod.Get, url, static () => null, includeBearerToken: true, ct).ConfigureAwait(false);

    private async Task<T?> PostAsJsonWithBearerAsync<T>(
        string url,
        object payload,
        CancellationToken ct = default)
        => await SendJsonAsync<T>(HttpMethod.Post, url, () => JsonContent.Create(payload), includeBearerToken: true, ct).ConfigureAwait(false);

    private async Task<T?> SendJsonWithBearerAsync<T>(
        HttpMethod method,
        string url,
        Func<HttpContent?> contentFactory,
        CancellationToken ct = default)
        => await SendJsonAsync<T>(method, url, contentFactory, includeBearerToken: true, ct).ConfigureAwait(false);

    private async Task<T?> SendJsonAsync<T>(
        HttpMethod method,
        string url,
        Func<HttpContent?> contentFactory,
        bool includeBearerToken,
        CancellationToken ct = default)
    {
        var requestUris = BuildCandidateRequestUris(url);
        for (var attempt = 0; attempt < requestUris.Count; attempt++)
        {
            var requestUri = requestUris[attempt];
            var isFallbackAttempt = attempt > 0;

            using var request = new HttpRequestMessage(method, requestUri)
            {
                Content = contentFactory()
            };

            if (includeBearerToken)
                await AddBearerTokenAsync(request, ct).ConfigureAwait(false);
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(RequestTimeout);

            var totalSw = Stopwatch.StartNew();
            try
            {
                var httpSw = Stopwatch.StartNew();
                using var response = await _http.SendAsync(request, timeoutCts.Token).ConfigureAwait(false);
                httpSw.Stop();
                await EnsureSuccessOrThrowAsync(response, timeoutCts.Token).ConfigureAwait(false);
                var deserializeSw = Stopwatch.StartNew();
                var result = await response.Content.ReadFromJsonAsync<T>(cancellationToken: timeoutCts.Token).ConfigureAwait(false);
                deserializeSw.Stop();
                var logLevel = isFallbackAttempt ? LogLevel.Information : LogLevel.Debug;
                if (_logger.IsEnabled(logLevel))
                    _logger.Log(logLevel,
                        "[TV_MATCH_LOAD] HTTP {Method} {Path} status={StatusCode} attempt={Attempt} fallback={Fallback} httpMs={HttpMs} deserializeMs={DeserializeMs} elapsedMs={ElapsedMs}",
                        method.Method,
                        requestUri.AbsolutePath,
                        (int)response.StatusCode,
                        attempt + 1,
                        isFallbackAttempt,
                        httpSw.ElapsedMilliseconds,
                        deserializeSw.ElapsedMilliseconds,
                        totalSw.ElapsedMilliseconds);
                return result;
            }
            catch (OperationCanceledException ex) when (!ct.IsCancellationRequested && timeoutCts.IsCancellationRequested)
            {
                if (!isFallbackAttempt && requestUris.Count > 1)
                {
                    _logger.LogWarning(
                        ex,
                        "Timed out calling {Method} {Url} via primary API base {ApiBase}. Retrying against public API base {PublicApiBase}.",
                        method.Method,
                        url,
                        _http.BaseAddress,
                        _publicApiBaseAddress);
                    continue;
                }

                _logger.LogWarning(ex, "[TV_MATCH_LOAD] Timed out calling {Method} {Url} after {TimeoutSeconds}s elapsedMs={ElapsedMs}.", method.Method, requestUri, RequestTimeout.TotalSeconds, totalSw.ElapsedMilliseconds);
                throw new TimeoutException($"Timed out calling {method.Method} {requestUri}.", ex);
            }
            catch (HttpRequestException ex) when (!isFallbackAttempt && requestUris.Count > 1 && IsRetryablePrimaryApiFailure(ex))
            {
                _logger.LogWarning(
                    ex,
                    "Primary API call failed for {Method} {Url} via {ApiBase}. Retrying against public API base {PublicApiBase}.",
                    method.Method,
                    url,
                    _http.BaseAddress,
                    _publicApiBaseAddress);
            }
        }

        return default;
    }

    private static async Task EnsureSuccessOrThrowAsync(HttpResponseMessage response, CancellationToken ct)
    {
        if (response.IsSuccessStatusCode)
            return;

        var body = await response.Content.ReadAsStringAsync(ct);
        var message = TryReadApiMessage(body)
            ?? $"HTTP {(int)response.StatusCode} calling {response.RequestMessage?.RequestUri}";

        throw new HttpRequestException(message, null, response.StatusCode);
    }

    private List<Uri> BuildCandidateRequestUris(string url)
    {
        var requestUris = new List<Uri>();
        if (Uri.TryCreate(url, UriKind.Absolute, out var absoluteUri))
        {
            requestUris.Add(absoluteUri);
            return requestUris;
        }

        if (_http.BaseAddress is not null)
            requestUris.Add(new Uri(_http.BaseAddress, url.TrimStart('/')));

        if (_publicApiBaseAddress is not null
            && (_http.BaseAddress is null || !_publicApiBaseAddress.Equals(_http.BaseAddress)))
        {
            requestUris.Add(new Uri(_publicApiBaseAddress, url.TrimStart('/')));
        }

        return requestUris;
    }

    private static bool IsRetryablePrimaryApiFailure(HttpRequestException ex)
        => ex.StatusCode is null
            || ex.StatusCode == HttpStatusCode.BadGateway
            || ex.StatusCode == HttpStatusCode.ServiceUnavailable
            || ex.StatusCode == HttpStatusCode.GatewayTimeout;

    private static Uri? TryBuildBaseAddress(string? rawBaseUrl)
    {
        if (string.IsNullOrWhiteSpace(rawBaseUrl))
            return null;

        var normalized = rawBaseUrl.Trim().TrimEnd('/') + "/";
        return Uri.TryCreate(normalized, UriKind.Absolute, out var uri) ? uri : null;
    }

    private async Task<List<PositionAssetOptionDto>> BuildPositionAssetsFallbackFromMatchesAsync(
        string? search,
        int take,
        CancellationToken ct)
    {
        var matches = await GetMatchesAsync(ct) ?? [];
        var normalizedSearch = search?.Trim();
        var assetMap = new Dictionary<int, PositionAssetOptionDto>();

        foreach (var match in matches)
        {
            AddMatchAsset(
                assetMap,
                match.TeamAId,
                match.TeamA,
                match.PctA,
                match.Status,
                match.MatchId,
                match.ElapsedMinutes,
                match.StartTime,
                match.BettingCloseTime);

            AddMatchAsset(
                assetMap,
                match.TeamBId,
                match.TeamB,
                match.PctB,
                match.Status,
                match.MatchId,
                match.ElapsedMinutes,
                match.StartTime,
                match.BettingCloseTime);
        }

        return assetMap.Values
            .Where(x =>
                string.IsNullOrWhiteSpace(normalizedSearch) ||
                x.Symbol.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase) ||
                x.CurrencyName.Contains(normalizedSearch, StringComparison.OrdinalIgnoreCase))
            .Select(x =>
            {
                var accessDecision = InvestmentAccessPolicy.EvaluatePersistentExposure(
                    x.MatchStatus,
                    x.MatchStartTimeUtc,
                    x.EntryCutoffUtc,
                    x.MatchElapsedMinutes,
                    nowUtc: DateTimeOffset.UtcNow);

                if (!accessDecision.CanInvest)
                {
                    x.CanInvestNow = false;
                    x.AccessReasonCode = accessDecision.ReasonCode;
                    x.AccessMessage = $"Nao e possivel aumentar exposicao agora: a partida #{x.MatchId} esta em fase avancada. Status={x.MatchStatus}, tempo decorrido={accessDecision.ElapsedMinutes} min, limite de entrada={InvestmentAccessPolicy.AdvancedLiveThresholdMinutes} min.";
                }
                else if (x.HasLiveMatch || x.HasUpcomingMatch)
                {
                    x.CanInvestNow = true;
                    x.AccessReasonCode = null;
                    x.AccessMessage = x.MatchId.HasValue
                        ? $"Partida {(x.HasLiveMatch ? "em andamento" : "pendente")} na partida #{x.MatchId}. Entrada liberada no momento."
                        : "Ativo disponivel para abrir posicao agora.";
                }
                else
                {
                    x.CanInvestNow = true;
                    x.AccessReasonCode = null;
                    x.AccessMessage = "Ativo disponivel para abrir posicao agora.";
                }

                return x;
            })
            .OrderByDescending(x => x.CanInvestNow)
            .ThenByDescending(x => x.HasLiveMatch)
            .ThenByDescending(x => x.HasUpcomingMatch)
            .ThenByDescending(x => Math.Abs(x.PercentageChange ?? 0m))
            .ThenBy(x => x.Symbol)
            .Take(take)
            .ToList();
    }

    private static void AddMatchAsset(
        Dictionary<int, PositionAssetOptionDto> assetMap,
        int teamId,
        string symbol,
        decimal? percentageChange,
        string? matchStatus,
        int matchId,
        int elapsedMinutes,
        DateTime? startTime,
        DateTimeOffset? bettingCloseTime)
    {
        if (teamId <= 0 || string.IsNullOrWhiteSpace(symbol))
            return;

        var normalizedSymbol = symbol.Trim().ToUpperInvariant();
        var hasLiveMatch = string.Equals(matchStatus, "Ongoing", StringComparison.OrdinalIgnoreCase);
        var hasUpcomingMatch = string.Equals(matchStatus, "Pending", StringComparison.OrdinalIgnoreCase);
        var trendDirection = (percentageChange ?? 0m) > 0m
            ? "up"
            : (percentageChange ?? 0m) < 0m
                ? "down"
                : "flat";

        if (!assetMap.TryGetValue(teamId, out var current))
        {
            assetMap[teamId] = new PositionAssetOptionDto
            {
                TeamId = teamId,
                Symbol = normalizedSymbol,
                CurrencyName = normalizedSymbol,
                PercentageChange = percentageChange,
                LastUpdatedUtc = startTime,
                CurrentPriceDisplay = null,
                HasLiveMatch = hasLiveMatch,
                HasUpcomingMatch = hasUpcomingMatch,
                IsRankingAsset = false,
                IsWorkerAsset = false,
                HasOpenPosition = false,
                TrendDirection = trendDirection,
                MatchStatus = matchStatus,
                MatchId = matchId,
                MatchElapsedMinutes = elapsedMinutes,
                MatchStartTimeUtc = startTime,
                EntryCutoffUtc = bettingCloseTime
            };
            return;
        }

        current.HasLiveMatch |= hasLiveMatch;
        current.HasUpcomingMatch |= hasUpcomingMatch;

        if (current.MatchId is null || hasLiveMatch || (!current.HasLiveMatch && hasUpcomingMatch))
        {
            current.MatchStatus = matchStatus;
            current.MatchId = matchId;
            current.MatchElapsedMinutes = elapsedMinutes;
            current.MatchStartTimeUtc = startTime;
            current.EntryCutoffUtc = bettingCloseTime;
        }

        if (percentageChange.HasValue && (!current.PercentageChange.HasValue || Math.Abs(percentageChange.Value) > Math.Abs(current.PercentageChange.Value)))
        {
            current.PercentageChange = percentageChange;
            current.TrendDirection = trendDirection;
        }
    }

    private static bool IsRoutingFallbackStatus(HttpStatusCode? statusCode)
        => statusCode is HttpStatusCode.NotFound or HttpStatusCode.MethodNotAllowed;

    private static string? TryReadApiMessage(string body)
    {
        if (string.IsNullOrWhiteSpace(body))
            return null;

        try
        {
            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;

            var message = root.TryGetProperty("message", out var messageElement)
                ? messageElement.GetString()
                : null;
            var detail = root.TryGetProperty("detail", out var detailElement)
                ? detailElement.GetString()
                : null;

            return string.IsNullOrWhiteSpace(detail)
                ? message
                : string.IsNullOrWhiteSpace(message)
                    ? detail
                    : $"{message}: {detail}";
        }
        catch
        {
            return body;
        }
    }

    private async Task AddBearerTokenAsync(HttpRequestMessage request, CancellationToken ct = default)
    {
        using var bearerCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        bearerCts.CancelAfter(BearerTokenTimeout);
        try
        {
            var token = await _sessionStorage.GetItemAsync<string>("authToken", bearerCts.Token).ConfigureAwait(false);
            if (!string.IsNullOrWhiteSpace(token))
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested && bearerCts.IsCancellationRequested)
        {
            // Se o circuito/JS interop demorar para responder, seguimos sem bearer para nao travar chamadas publicas.
        }
        catch (Exception ex) when (InteropSafety.IsDeferredInteropException(ex))
        {
            // Em prerender/middleware server-side nao ha SessionStorage disponivel.
            // Nesses cenarios seguimos sem bearer e deixamos a rota publica responder.
        }
    }

    private sealed record CachedCoinSocialProfileResult(DateTimeOffset CachedAtUtc, CoinSocialProfileDto? Profile);

    private static string? TruncateForDisplay(string? value, int maxLength = 500)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        var normalized = value.Trim();
        return normalized.Length <= maxLength
            ? normalized
            : normalized[..maxLength] + "...";
    }

    private static string? TruncateForLog(string? value, int maxLength = 2000)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;

        var normalized = value.Trim();
        return normalized.Length <= maxLength
            ? normalized
            : normalized[..maxLength] + "...";
    }

    private static CommunityMatchErrorResponse TryParseCommunityMatchError(string body)
    {
        if (string.IsNullOrWhiteSpace(body))
            return new CommunityMatchErrorResponse(null, null, null, null);

        try
        {
            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;
            var messageCode = root.TryGetProperty("messageCode", out var messageCodeElement)
                ? messageCodeElement.GetString()
                : null;
            var message = root.TryGetProperty("message", out var messageElement)
                ? messageElement.GetString()
                : null;
            var detail = root.TryGetProperty("detail", out var detailElement)
                ? detailElement.GetString()
                : null;
            var retryAfter = root.TryGetProperty("retryAfterSeconds", out var retryElement) && retryElement.TryGetInt32(out var retry)
                ? (int?)retry
                : null;

            return new CommunityMatchErrorResponse(messageCode, message, detail, retryAfter);
        }
        catch
        {
            return new CommunityMatchErrorResponse(null, body, null, null);
        }
    }

    private sealed record CommunityMatchErrorResponse(string? MessageCode, string? Message, string? Detail, int? RetryAfterSeconds);

    public sealed record CommunityMatchCreationResult(
        bool Success,
        HttpStatusCode StatusCode,
        CommunityMatchCreateResponseDto? Response,
        string? MessageCode,
        string? Message,
        int? RetryAfterSeconds,
        string? Detail);
}
