using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;
using BLL.NFTFutebol;
using BLL.FuturesMultiverse;
using BLL.GameRules;
using BLL.Positions;
using BLL.ArenaSentiment;
using CriptoVersus.Worker;
using BLL;
using BLL.Blockchain;
using DTOs;
using DAL.NftFutebol;
using CriptoVersus.Worker.MarketFlow;

var builder = Host.CreateApplicationBuilder(args);

if (builder.Environment.IsProduction())
{
    builder.Configuration["Logging:LogLevel:Microsoft.EntityFrameworkCore.Database.Command"] ??= "Warning";
    builder.Configuration["Logging:LogLevel:System.Net.Http.HttpClient"] ??= "Warning";
}




builder.Configuration
    .SetBasePath(Directory.GetCurrentDirectory())
    .AddJsonFile("appsettings.json", optional: false)
    .AddJsonFile($"appsettings.{builder.Environment.EnvironmentName}.json", optional: true)
    .AddUserSecrets<Program>(optional: true)
    .AddEnvironmentVariables();

CriptoVersus.Worker.EnvironmentIsolationGuard.AssertDevelopmentConfiguration(builder.Configuration, builder.Environment);


var env = builder.Environment.EnvironmentName;
var rawDb = builder.Configuration.GetConnectionString("Default");
var cluster = builder.Configuration["CriptoVersusBlockchain:Cluster"];
var rpcUrl = builder.Configuration["CriptoVersusBlockchain:RpcUrl"];
var wallet = builder.Configuration["CriptoVersusBlockchain:CustodyWalletPublicKey"];
var interval = builder.Configuration["CriptoVersusWorker:IntervalSeconds"];

string SanitizeDb(string? cs)
{
    if (string.IsNullOrWhiteSpace(cs)) return "(not set)";
    try
    {
        var csb = new NpgsqlConnectionStringBuilder(cs);
        return $"Host={csb.Host};Database={csb.Database}";
    }
    catch { return "(parse error)"; }
}

string SanitizeUrl(string? url)
{
    if (string.IsNullOrWhiteSpace(url)) return "(not set)";
    try
    {
        var uri = new Uri(url);
        return $"{uri.Scheme}://{uri.Host}{(uri.Port != 443 && uri.Port != 80 ? ":" + uri.Port : "")}";
    }
    catch { return "(parse error)"; }
}

string SanitizeWallet(string? w)
{
    if (string.IsNullOrWhiteSpace(w)) return "(not set)";
    return w.Length > 12 ? w[..6] + "..." + w[^4..] : w;
}

Console.ForegroundColor = ConsoleColor.Yellow;
Console.WriteLine("=================================");
Console.WriteLine($"WORKER ENV: {env}");
Console.WriteLine($"DB: {SanitizeDb(rawDb)}");
Console.WriteLine($"Cluster: {cluster}");
Console.WriteLine($"RpcUrl: {SanitizeUrl(rpcUrl)}");
Console.WriteLine($"Custody Wallet: {SanitizeWallet(wallet)}");
Console.WriteLine($"Worker Interval: {interval}");
Console.WriteLine("=================================");
Console.ResetColor();

builder.Services.AddHttpClient();
builder.Services.AddHttpClient("MoneyFlowTransport", client =>
{
    client.Timeout = Timeout.InfiniteTimeSpan;
    client.DefaultRequestHeaders.UserAgent.ParseAdd("CriptoVersus-Worker-MoneyFlow/1.0");
});
builder.Services.AddHttpClient<BinanceKlineClient>(client => client.Timeout = TimeSpan.FromSeconds(10));
builder.Services.AddTransient<IBinanceKlineClient>(sp => sp.GetRequiredService<BinanceKlineClient>());
builder.Services.AddSingleton<CandleBattlesRecovery>();
builder.Services.AddScoped<CandleBattlesRoundService>();
builder.Services.AddScoped<FuturesMultiverseCycleService>();
builder.Services.AddMemoryCache();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddHttpClient<IArenaSentimentService, ArenaSentimentService>()
    .ConfigureHttpClient(client =>
    {
        client.Timeout = TimeSpan.FromSeconds(8);
    });
builder.Services.Configure<CriptoVersusWorkerOptions>(
    builder.Configuration.GetSection("CriptoVersusWorker"));
builder.Services.Configure<FuturesMultiverseOptions>(
    builder.Configuration.GetSection(FuturesMultiverseOptions.SectionName));
builder.Services.Configure<ProceduralAudioFeatureOptions>(
    builder.Configuration.GetSection(ProceduralAudioFeatureOptions.SectionName));
builder.Services.Configure<DataRetentionOptions>(
    builder.Configuration.GetSection(DataRetentionOptions.SectionName));
builder.Services.Configure<ArenaSentimentOptions>(
    builder.Configuration.GetSection(ArenaSentimentOptions.ConfigSection));
builder.Services.Configure<MarketFlowOptions>(
    builder.Configuration.GetSection(MarketFlowOptions.SectionName));
builder.Services.Configure<CriptoVersusBlockchainOptions>(
    builder.Configuration.GetSection(CriptoVersusBlockchainOptions.SectionName));

builder.Services.AddSingleton<WorkerDatabaseHost>();
builder.Services.AddScoped<ILedgerService, LedgerService>();
builder.Services.AddScoped<IPositionOrchestrationService, PositionOrchestrationService>();
builder.Services.AddScoped<IFundMigrationService, FundMigrationService>();
builder.Services.AddScoped<DataRetentionService>();
builder.Services.AddScoped<OffChainCustodyFundsService>();
builder.Services.AddScoped<HybridContractCustodyFundsService>();
builder.Services.AddScoped<FullOnChainFundsService>();
builder.Services.AddScoped<ICandleBattleScoringService, CandleBattleScoringService>();
builder.Services.AddSingleton<MarketFlowMetrics>();
builder.Services.AddSingleton<MarketFlowHttpSnapshotSink>();
builder.Services.AddSingleton<IMarketFlowSnapshotSink>(sp =>
{
    var options = sp.GetRequiredService<Microsoft.Extensions.Options.IOptions<MarketFlowOptions>>().Value;
    return options.TransportEnabled
        ? sp.GetRequiredService<MarketFlowHttpSnapshotSink>()
        : new NullMarketFlowSnapshotSink();
});
builder.Services.AddSingleton<IMarketFlowTransport, BinanceMarketFlowTransport>();
builder.Services.AddSingleton<IMarketFlowSymbolSource, ActiveMatchMarketFlowSymbolSource>();
builder.Services.AddScoped<ICriptoVersusFundsService>(sp =>
{
    var options = sp.GetRequiredService<Microsoft.Extensions.Options.IOptions<CriptoVersusBlockchainOptions>>().Value;
    return options.Mode switch
    {
        BlockchainOperationMode.OffChainCustody => sp.GetRequiredService<OffChainCustodyFundsService>(),
        BlockchainOperationMode.FullOnChain => sp.GetRequiredService<FullOnChainFundsService>(),
        _ => sp.GetRequiredService<HybridContractCustodyFundsService>()
    };
});

builder.Services.AddDbContext<EthicAIDbContext>((sp, options) =>
{
    var cs = sp.GetRequiredService<WorkerDatabaseHost>().GetConnectionString();

    options.UseNpgsql(cs, npgsql =>
    {
        npgsql.EnableRetryOnFailure(
            maxRetryCount: 8,
            maxRetryDelay: TimeSpan.FromSeconds(10),
            errorCodesToAdd: null
        );
    });

    if (builder.Environment.IsDevelopment())
    {
        options.EnableSensitiveDataLogging();
        options.EnableDetailedErrors();
    }
});

// ✅ Game Rules (DI) - REGISTRADO DE VERDADE
builder.Services.AddSingleton<IMatchRuleEngine>(sp =>
    new MatchRuleEngine(
        outOfGainersConfirmCycles: RuleConstants.DefaultOutOfGainersConfirmCycles,
        cancelIfInvalidAtStart: true,
        rulesetVersion: RuleConstants.DefaultRulesetVersion
    ));

// Services do domínio
builder.Services.AddScoped<MatchService>();
builder.Services.AddSingleton<IMatchScoringEngine, MatchScoringEngine>();

// Worker
builder.Services.AddHostedService<Worker>();
builder.Services.AddHostedService<CandleBattlesWorker>();
builder.Services.AddHostedService<FuturesMultiverseWorker>();
builder.Services.AddHostedService<DataRetentionWorker>();
builder.Services.AddHostedService<MarketFlowStreamService>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<MarketFlowHttpSnapshotSink>());

var host = builder.Build();

using (var scope = host.Services.CreateScope())
{
    var context = scope.ServiceProvider.GetRequiredService<EthicAIDbContext>();
    context.Database.Migrate();
    await MatchScoreStateSchema.EnsureAllAsync(context);
}

host.Services.GetRequiredService<ILoggerFactory>()
    .CreateLogger("Startup")
    .LogInformation("✅ Worker host iniciado. Env={env}", builder.Environment.EnvironmentName);

CriptoVersusBlockchainStartupLogger.Log(
    host.Services.GetRequiredService<ILoggerFactory>().CreateLogger("CriptoVersus.Worker.Blockchain"),
    host.Services.GetRequiredService<Microsoft.Extensions.Options.IOptions<CriptoVersusBlockchainOptions>>().Value,
    "CriptoVersus.Worker");

await host.RunAsync();
