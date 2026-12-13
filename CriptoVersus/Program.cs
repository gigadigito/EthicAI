
using Blazored.SessionStorage;
using BLL.Blockchain;
using CriptoVersus.Web.Components;
using CriptoVersus.Web.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;
using System.Globalization;
using System.IO.Compression;
using System.Text.RegularExpressions;

var builder = WebApplication.CreateBuilder(args);

if (builder.Environment.IsProduction())
{
    builder.Configuration["Logging:LogLevel:Microsoft.EntityFrameworkCore.Database.Command"] ??= "Warning";
    builder.Configuration["Logging:LogLevel:System.Net.Http.HttpClient"] ??= "Warning";
}

var env = builder.Environment.EnvironmentName;
var apiBaseUrl = builder.Configuration["Api:InternalBaseUrl"]
    ?? builder.Configuration["Api:BaseUrl"];

if (string.IsNullOrWhiteSpace(apiBaseUrl)
    && FuturesMultiversePreviewOptions.IsAllowed(builder.Configuration, builder.Environment))
{
    apiBaseUrl = "http://127.0.0.1:5999";
    builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["Api:BaseUrl"] = apiBaseUrl
    });
    Console.WriteLine("FUTURES MULTIVERSE DEV SANDBOX: Api:BaseUrl ausente; iniciando Web isolado sem API.");
}

Console.ForegroundColor = ConsoleColor.Cyan;
Console.WriteLine("=================================");
Console.WriteLine($"WEB ENV: {env}");
Console.WriteLine($"API BASE URL: {apiBaseUrl}");
Console.WriteLine("=================================");
Console.ResetColor();

if (string.IsNullOrWhiteSpace(apiBaseUrl))
    throw new InvalidOperationException("Api:BaseUrl não configurado.");


if (builder.Environment.IsDevelopment())
{
    var api = builder.Configuration["Api:BaseUrl"] ?? "";
    var cluster = builder.Configuration["CriptoVersusBlockchain:Cluster"] ?? "";
    var wallet = builder.Configuration["CriptoVersusBlockchain:CustodyWalletPublicKey"] ?? "";

    if (api.Contains("criptoversus.com"))
        throw new Exception("🚨 DEV apontando para API de PRODUÇÃO");

    if (cluster == "mainnet-beta")
        throw new Exception("🚨 DEV usando MAINNET");

    if (wallet.StartsWith("GHdFhv"))
        throw new Exception("🚨 DEV usando wallet de PRODUÇÃO");
}

// Add services to the container.
builder.Services.AddRazorComponents()
    .AddInteractiveServerComponents();
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
    options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(
    [
        "application/javascript",
        "text/javascript",
        "application/json",
        "image/svg+xml"
    ]);
});
builder.Services.Configure<BrotliCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});
builder.Services.Configure<GzipCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});
builder.Services.AddMemoryCache();
builder.Services.AddHttpContextAccessor();

builder.Services.AddSingleton<SupportedLanguageCatalog>();
builder.Services.AddSingleton<AppCultureService>();
builder.Services.AddSingleton<LocalizationService>();
builder.Services.AddSingleton<LocalizedMediaPathResolver>();
builder.Services.AddSingleton<PublishedVersionService>();
builder.Services.AddSingleton<StaticAssetVersionService>();
builder.Services.AddScoped<DashboardHubClient>();
builder.Services.AddScoped<MatchDetailCircuit>();
builder.Services.AddScoped<Microsoft.AspNetCore.Components.Server.Circuits.CircuitHandler>(
    sp => sp.GetRequiredService<MatchDetailCircuit>());
builder.Services.AddScoped<WalletSessionState>();
builder.Services.AddScoped<BrowserTimeZoneService>();
builder.Services.AddScoped<MatchSlugHelper>();
builder.Services.AddScoped<RouteLocalizationService>();
builder.Services.AddScoped<SeoAlternatesState>();
builder.Services.AddScoped<MatchSeoService>();
builder.Services.AddScoped<RoadmapContentService>();
builder.Services.AddScoped<SitemapService>();
builder.Services.AddScoped<TvArenaCommentaryService>();
builder.Services.AddScoped<TvFieldPositionService>();
builder.Services.AddScoped<TvFieldStateService>();
builder.Services.AddSingleton<FuturebolMatchAdapter>();
builder.Services.AddScoped<DailyHotMatchesService>();
builder.Services.AddScoped<TokenMarketService>();
builder.Services.AddScoped<TeamInvestmentContextResolver>();
builder.Services.Configure<SitemapOptions>(
    builder.Configuration.GetSection(SitemapOptions.SectionName));
builder.Services.Configure<LandingEntryOptions>(
    builder.Configuration.GetSection(LandingEntryOptions.SectionName));
builder.Services.Configure<TvBroadcastOptions>(
    builder.Configuration.GetSection(TvBroadcastOptions.SectionName));
builder.Services.Configure<FuturebolOptions>(
    builder.Configuration.GetSection(FuturebolOptions.SectionName));
builder.Services.AddSingleton<MatchRouteRedirectResolver>();
builder.Services.AddScoped<IMatchRouteLookupService, ApiMatchRouteLookupService>();
builder.Services.Configure<CriptoVersusBlockchainOptions>(
    builder.Configuration.GetSection(CriptoVersusBlockchainOptions.SectionName));
builder.Services.Configure<CandleBattleMockOptions>(
    builder.Configuration.GetSection(CandleBattleMockOptions.SectionName));
builder.Services.Configure<MatchPreviewOptions>(
    builder.Configuration.GetSection(MatchPreviewOptions.SectionName));
builder.Services.Configure<FuturesMultiversePreviewOptions>(
    builder.Configuration.GetSection(FuturesMultiversePreviewOptions.SectionName));

// Candle Battle data source composition: the mock is opt-in, Development-only
// and impossible to enable from any request. Production always gets the real
// API-backed source, even if the configuration is wrong.
var candleBattleMockOptions = builder.Configuration
    .GetSection(CandleBattleMockOptions.SectionName).Get<CandleBattleMockOptions>()
    ?? new CandleBattleMockOptions();
if (candleBattleMockOptions.Enabled && !builder.Environment.IsDevelopment())
    Console.WriteLine("CANDLE BATTLE MOCK ignorado: disponivel apenas em Development.");
builder.Services.AddSingleton(candleBattleMockOptions);
builder.Services.AddSingleton<CandleBattleScenarioCatalog>();
builder.Services.AddScoped<MockCandleBattleDataSource>();
builder.Services.AddScoped<RealCandleBattleDataSource>();
builder.Services.AddScoped<ICandleBattleDataSource>(sp => CandleBattleMockOptions.IsAllowed(
        candleBattleMockOptions, sp.GetRequiredService<IHostEnvironment>())
    ? sp.GetRequiredService<MockCandleBattleDataSource>()
    : sp.GetRequiredService<RealCandleBattleDataSource>());

var matchPreviewOptions = builder.Configuration
    .GetSection(MatchPreviewOptions.SectionName).Get<MatchPreviewOptions>()
    ?? new MatchPreviewOptions();
if (matchPreviewOptions.Enabled && !builder.Environment.IsDevelopment())
    Console.WriteLine("MATCH PREVIEW ignorado: disponivel apenas em Development.");
builder.Services.AddSingleton(matchPreviewOptions);
builder.Services.AddScoped<MatchPreviewDataSource>();
builder.Services.AddScoped<IMatchPreviewDataSource>(sp => sp.GetRequiredService<MatchPreviewDataSource>());

var futuresMultiversePreviewOptions = builder.Configuration
    .GetSection(FuturesMultiversePreviewOptions.SectionName).Get<FuturesMultiversePreviewOptions>()
    ?? new FuturesMultiversePreviewOptions();
if (futuresMultiversePreviewOptions.Enabled && !builder.Environment.IsDevelopment())
    Console.WriteLine("FUTURES MULTIVERSE PREVIEW ignorado: disponivel apenas em Development.");
builder.Services.AddSingleton(futuresMultiversePreviewOptions);
builder.Services.AddSingleton<FuturesMultiversePreviewService>();


builder.Services.AddServerSideBlazor()
    .AddCircuitOptions(o => o.DetailedErrors = true);

builder.Services.AddHttpClient("CriptoVersusApi", (sp, client) =>
{
    var cfg = sp.GetRequiredService<IConfiguration>();
    var baseUrl = cfg["Api:InternalBaseUrl"]?.TrimEnd('/')
        ?? cfg["Api:BaseUrl"]?.TrimEnd('/');
    client.BaseAddress = new Uri(baseUrl + "/");
    client.Timeout = TimeSpan.FromSeconds(10);
});

builder.Services.AddScoped<CriptoVersusApiClient>();
builder.Services.AddScoped<HotMatchService>();
builder.Services.AddScoped<PushInterop>();


builder.Services.AddBlazoredSessionStorage();
var app = builder.Build();

// Interactive Blazor rendering runs outside the per-request culture middleware. Pin the
// process defaults so no component can pick up the host OS culture (for example de-DE).
var defaultCultureInfo = CultureInfo.GetCultureInfo(AppCultureService.DefaultCultureCode);
CultureInfo.DefaultThreadCurrentCulture = defaultCultureInfo;
CultureInfo.DefaultThreadCurrentUICulture = defaultCultureInfo;

var mediaContentTypeProvider = CreateMediaContentTypeProvider();

// The capture surface is local in Development. Other environments are fail-closed
// unless explicitly enabled and authenticated through a header (never a URL token).
app.Use(async (context, next) =>
{
    var mode = context.Request.Query["mode"].ToString();
    if ((string.Equals(mode, "videoCapture", StringComparison.Ordinal)
            || string.Equals(mode, "arcadeTurboCapture", StringComparison.Ordinal))
        && !ArenaPressureCaptureAccess.IsAuthorized(context, app.Environment, app.Configuration))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    await next();
});

// Public Futures Multiverse routes fail closed when the production feature flag is off.
app.Use(async (context, next) =>
{
    if (context.Request.Path.Value?.Contains("/tv/futures-multiverso/", StringComparison.OrdinalIgnoreCase) == true
        && !app.Configuration.GetValue<bool>("FuturesMultiverse:Enabled"))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    await next();
});

// The Arena Pressure preview is rejected before component rendering unless explicitly enabled.
app.Use(async (context, next) =>
{
    if (context.Request.Path.StartsWithSegments("/dev/arena-pressure-preview")
        && (!app.Environment.IsDevelopment() || !app.Configuration.GetValue<bool>("ArenaPressure:Preview:Enabled")))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    await next();
});

// The Futures Multiverse DEV sandbox is rejected with 404 outside Development or when disabled.
app.Use(async (context, next) =>
{
    if (context.Request.Path.StartsWithSegments("/dev/futures-multiverse-preview")
        && !FuturesMultiversePreviewOptions.IsAllowed(app.Configuration, app.Environment))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    await next();
});

// Development-only tooling routes are rejected before components run in every
// non-Development environment. Their individual option gates remain explicit.
if (!app.Environment.IsDevelopment())
{
    app.Use(async (context, next) =>
    {
        if (context.Request.Path.StartsWithSegments("/dev/candle-battle")
            || context.Request.Path.StartsWithSegments("/dev/candle-battle-arcade-turbo-preview")
            || context.Request.Path.StartsWithSegments("/dev/match-preview"))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }
        await next();
    });
}

CriptoVersusBlockchainStartupLogger.Log(
    app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("CriptoVersus.Web.Blockchain"),
    app.Services.GetRequiredService<Microsoft.Extensions.Options.IOptions<CriptoVersusBlockchainOptions>>().Value,
    "CriptoVersus.Web");

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Error", createScopeForErrors: true);
    // The default HSTS value is 30 days. You may want to change this for production scenarios, see https://aka.ms/aspnetcore-hsts.
    app.UseHsts();
}





if (!app.Environment.IsDevelopment())
{
    app.UseHttpsRedirection();
}
var appCultureService = app.Services.GetRequiredService<AppCultureService>();
app.Use(async (context, next) =>
{
    var routeCulture = appCultureService.DetectPreferredRouteCulture(context);
    var cultureCode = appCultureService.ToCultureCode(routeCulture);
    var cultureInfo = CultureInfo.GetCultureInfo(cultureCode);

    CultureInfo.CurrentCulture = cultureInfo;
    CultureInfo.CurrentUICulture = cultureInfo;

    if (app.Environment.IsDevelopment())
    {
        var logger = context.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("CriptoVersus.Web.I18N");
        logger.LogDebug("[I18N_DEBUG] path={Path} routeCulture={RouteCulture} currentCulture={CurrentCulture} currentUICulture={CurrentUICulture}",
            context.Request.Path.Value,
            routeCulture,
            CultureInfo.CurrentCulture.Name,
            CultureInfo.CurrentUICulture.Name);
    }

    await next();
});
app.UseMiddleware<MatchRouteRedirectMiddleware>();

app.Use(async (context, next) =>
{
    var path = context.Request.Path.Value ?? "";
    if (path.Equals("/js/cvPush.js", StringComparison.OrdinalIgnoreCase) ||
        path.Equals("/js/sw-push.js", StringComparison.OrdinalIgnoreCase) ||
        path.Equals("/sw-push.js", StringComparison.OrdinalIgnoreCase))
    {
        context.Response.Headers.CacheControl = "no-cache, must-revalidate";
        context.Response.Headers.Append("Pragma", "no-cache");
    }
    await next();
});

app.UseResponseCompression();
MapPublicAudioFiles(app, mediaContentTypeProvider);
app.UseStaticFiles(new StaticFileOptions
{
    ContentTypeProvider = mediaContentTypeProvider,
    OnPrepareResponse = ctx =>
    {
        // Never overwrite explicit no-cache headers (e.g., push service workers).
        if (!string.IsNullOrEmpty(ctx.Context.Response.Headers.CacheControl))
            return;

        var path = ctx.Context.Request.Path.Value ?? string.Empty;
        var hasVersionQuery = !string.IsNullOrWhiteSpace(ctx.Context.Request.Query["v"]);

        if (hasVersionQuery
            || IsImmutableVersionedStaticAsset(path))
        {
            ctx.Context.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
            return;
        }

        if (path.StartsWith("/games/arena-pressure/", StringComparison.OrdinalIgnoreCase)
            || path.StartsWith("/games/candle-battles/vendor/", StringComparison.OrdinalIgnoreCase))
        {
            ctx.Context.Response.Headers.CacheControl = "public, max-age=604800";
        }
    }
});
app.UseAntiforgery();

app.MapGet("/healthz", () => Results.Text("OK", "text/plain"))
    .WithMetadata(new AllowAnonymousAttribute());

app.MapGet("/futurebol/team-logo/{symbol}", async (
    HttpContext httpContext,
    string symbol,
    IHttpClientFactory httpClientFactory,
    ILoggerFactory loggerFactory,
    CancellationToken ct) =>
{
    const long maximumLogoBytes = 2 * 1024 * 1024;
    var normalized = EnvironmentIsolationGuard.NormalizeBinanceIconSymbol(symbol);
    if (string.IsNullOrWhiteSpace(normalized))
        return Results.BadRequest();

    try
    {
        var client = httpClientFactory.CreateClient("CriptoVersusApi");
        using var response = await client.GetAsync(
            $"api/icons/binance/{Uri.EscapeDataString(normalized)}",
            HttpCompletionOption.ResponseHeadersRead,
            ct);
        if (!response.IsSuccessStatusCode)
            return Results.StatusCode((int)response.StatusCode);

        var contentType = response.Content.Headers.ContentType?.MediaType;
        if (string.IsNullOrWhiteSpace(contentType)
            || !contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
        {
            return Results.StatusCode(StatusCodes.Status502BadGateway);
        }

        if (response.Content.Headers.ContentLength is > maximumLogoBytes)
            return Results.StatusCode(StatusCodes.Status502BadGateway);

        var bytes = await response.Content.ReadAsByteArrayAsync(ct);
        if (bytes.Length == 0 || bytes.LongLength > maximumLogoBytes)
            return Results.StatusCode(StatusCodes.Status502BadGateway);

        httpContext.Response.Headers.CacheControl = "public,max-age=604800";
        return Results.File(bytes, contentType);
    }
    catch (OperationCanceledException) when (!ct.IsCancellationRequested)
    {
        return Results.StatusCode(StatusCodes.Status504GatewayTimeout);
    }
    catch (HttpRequestException ex)
    {
        loggerFactory.CreateLogger("CriptoVersus.Web.FuturebolTeamLogo")
            .LogWarning(ex, "Futurebol team logo proxy failed. Team={Team}", normalized);
        return Results.StatusCode(StatusCodes.Status502BadGateway);
    }
}).WithMetadata(new AllowAnonymousAttribute());

app.MapMethods("/sitemap.xml", ["GET", "HEAD"], (HttpContext httpContext, SitemapService sitemapService, CancellationToken ct) =>
    SitemapHttpResults.WriteXmlAsync(httpContext, token => sitemapService.GetSitemapIndexXmlAsync(token), ct));

app.MapMethods("/sitemap-pages.xml", ["GET", "HEAD"], (HttpContext httpContext, SitemapService sitemapService, CancellationToken ct) =>
    SitemapHttpResults.WriteXmlAsync(httpContext, token => sitemapService.GetPagesSitemapXmlAsync(token), ct));

app.MapMethods("/sitemap-matches-en.xml", ["GET", "HEAD"], (HttpContext httpContext, SitemapService sitemapService, CancellationToken ct) =>
    SitemapHttpResults.WriteXmlAsync(httpContext, token => sitemapService.GetMatchSitemapXmlAsync("en", ct: token), ct));

app.MapMethods("/sitemap-matches-pt.xml", ["GET", "HEAD"], (HttpContext httpContext, SitemapService sitemapService, CancellationToken ct) =>
    SitemapHttpResults.WriteXmlAsync(httpContext, token => sitemapService.GetMatchSitemapXmlAsync("pt", ct: token), ct));

app.MapMethods("/sitemap-matches-zh.xml", ["GET", "HEAD"], (HttpContext httpContext, SitemapService sitemapService, CancellationToken ct) =>
    SitemapHttpResults.WriteXmlAsync(httpContext, token => sitemapService.GetMatchSitemapXmlAsync("zh", ct: token), ct));

app.MapMethods("/sitemap-matches-{culture}.xml", ["GET", "HEAD"], async (
    HttpContext httpContext,
    string culture,
    AppCultureService cultures,
    SitemapService sitemapService,
    CancellationToken ct) =>
{
    if (!cultures.TryNormalizeRouteCulture(culture, out var normalizedCulture))
        return Results.NotFound();

    return await SitemapHttpResults.WriteXmlAsync(httpContext, token => sitemapService.GetMatchSitemapXmlAsync(normalizedCulture, ct: token), ct);
});

app.MapMethods("/sitemap-matches-{culture}-{page:int}.xml", ["GET", "HEAD"], async (
    HttpContext httpContext,
    string culture,
    int page,
    AppCultureService cultures,
    SitemapService sitemapService,
    CancellationToken ct) =>
{
    if (page < 2 || !cultures.TryNormalizeRouteCulture(culture, out var normalizedCulture))
        return Results.NotFound();

    return await SitemapHttpResults.WriteXmlAsync(httpContext, token => sitemapService.GetMatchSitemapXmlAsync(normalizedCulture, page, token), ct);
}).WithOrder(-1);

app.MapGet("/robots.txt", async (SitemapService sitemapService, CancellationToken ct) =>
{
    var content = await sitemapService.GetRobotsTxtAsync(ct);
    return Results.Content(content, "text/plain; charset=utf-8");
});

app.MapMethods("/social-images/match/{matchId:int}/{slug}.svg", ["GET", "HEAD"], async (
    HttpContext httpContext,
    int matchId,
    CriptoVersusApiClient apiClient,
    MatchSeoService matchSeoService,
    CancellationToken ct) =>
{
    var match = await apiClient.GetMatchByIdAsync(matchId);
    if (match is null)
        return Results.NotFound();

    var svg = matchSeoService.BuildSocialImageSvg(match);
    httpContext.Response.Headers.CacheControl = "public,max-age=300";
    httpContext.Response.ContentType = "image/svg+xml; charset=utf-8";
    httpContext.Response.ContentLength = System.Text.Encoding.UTF8.GetByteCount(svg);

    if (HttpMethods.IsHead(httpContext.Request.Method))
        return Results.Empty;

    return Results.Text(svg, "image/svg+xml; charset=utf-8");
});

app.MapRazorComponents<App>()
    .AddInteractiveServerRenderMode();

app.Run();

static FileExtensionContentTypeProvider CreateMediaContentTypeProvider()
{
    var provider = new FileExtensionContentTypeProvider();
    provider.Mappings[".mp3"] = "audio/mpeg";
    provider.Mappings[".wav"] = "audio/wav";
    provider.Mappings[".glb"] = "model/gltf-binary";
    provider.Mappings[".webp"] = "image/webp";
    provider.Mappings[".avif"] = "image/avif";
    return provider;
}

static bool IsImmutableVersionedStaticAsset(string path)
{
    if (path.StartsWith("/games/arena-pressure/sprites/opt/", StringComparison.OrdinalIgnoreCase)
        && Regex.IsMatch(path, @"\.[0-9a-f]{8}\.(?:webp|png|avif)$", RegexOptions.IgnoreCase))
    {
        return true;
    }

    if (path.StartsWith("/js/dist/arena-pressure/", StringComparison.OrdinalIgnoreCase)
        && Regex.IsMatch(path, @"\.\d{8}[a-z]\.js$", RegexOptions.IgnoreCase))
    {
        return true;
    }

    if (path.StartsWith("/games/candle-battles/vendor/", StringComparison.OrdinalIgnoreCase)
        && Regex.IsMatch(path, @"-\d+\.\d+\.\d+\.", RegexOptions.IgnoreCase))
    {
        return true;
    }

    return false;
}

static void MapPublicAudioFiles(WebApplication app, FileExtensionContentTypeProvider contentTypeProvider)
{
    var webRootPath = app.Environment.WebRootPath;
    if (string.IsNullOrWhiteSpace(webRootPath))
        return;

    var audioRoot = Path.Combine(webRootPath, "audio");
    Directory.CreateDirectory(audioRoot);

    app.Map("/audio", audioApp =>
    {
        audioApp.UseStaticFiles(new StaticFileOptions
        {
            RequestPath = string.Empty,
            FileProvider = new PhysicalFileProvider(audioRoot),
            ContentTypeProvider = contentTypeProvider
        });

        audioApp.Run(context =>
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return Task.CompletedTask;
        });
    });
}

