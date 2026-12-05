using System.Diagnostics.Metrics;
using System.Threading.Channels;
using CriptoVersus.API.Controllers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore.Diagnostics;
using CriptoVersus.API.Services;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Tests;

public sealed class MoneyFlowDispatcherTests
{
    [Fact]
    public async Task Dispatcher_ResolvesOneSymbolToActiveMatchGroupOnly()
    {
        var options = new DbContextOptionsBuilder<EthicAIDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;
        await using (var seed = new EthicAIDbContext(options))
        {
            var btc = new Currency { CurrencyId = 1, Symbol = "BTCUSDT" };
            var eth = new Currency { CurrencyId = 2, Symbol = "ETHUSDT" };
            seed.Currency.AddRange(btc, eth);
            var teamA = new Team { TeamId = 1, CurrencyId = 1, Currency = btc };
            var teamB = new Team { TeamId = 2, CurrencyId = 2, Currency = eth };
            seed.Team.AddRange(teamA, teamB);
            seed.Match.Add(new Match
            {
                MatchId = 101,
                Status = MatchStatus.Ongoing,
                TeamAId = 1,
                TeamBId = 2,
                TeamA = teamA,
                TeamB = teamB
            });
            await seed.SaveChangesAsync();
        }

        var apiOptions = Options.Create(new MoneyFlowTransportOptions
        {
            Enabled = true,
            TransportEnabled = true,
            QueueCapacity = 8,
            RegistryRefreshSeconds = 1
        });
        var metrics = new MoneyFlowMetrics();
        var hub = new CapturingHubContext();
        await using var registry = new MoneyFlowMatchRegistry(
            new TestDbContextFactory(options), apiOptions, metrics,
            NullLogger<MoneyFlowMatchRegistry>.Instance);
        using var dispatcher = new MoneyFlowDispatcher(hub, registry, apiOptions, metrics);

        await dispatcher.StartAsync(CancellationToken.None);
        var now = DateTimeOffset.UtcNow;
        await dispatcher.EnqueueAsync(new MoneyFlowTransportRequest
        {
            SourceId = "test-worker",
            Batches = [new MoneyFlowBatchDto
            {
                Symbol = "BTCUSDT", Sequence = 1, TradeCount = 1,
                WindowStartUtc = now.AddMilliseconds(-250), WindowEndUtc = now,
                EventTimeUtc = now, ReceivedAtUtc = now, PublishedAtUtc = now,
                FirstPrice = 100, LastPrice = 100, HighPrice = 100, LowPrice = 100,
                TotalBaseQuantity = 1, TakerBuyBaseQuantity = 1, TakerBuyQuote = 100
            }]
        }, CancellationToken.None);

        using var wait = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        var delivered = await hub.Messages.Reader.ReadAsync(wait.Token);
        await dispatcher.StopAsync(CancellationToken.None);
        metrics.Dispose();

        Assert.Equal(global::CriptoVersus.API.Hubs.DashboardHub.MoneyFlowGroup(101), delivered.Group);
        Assert.Equal(global::CriptoVersus.API.Hubs.DashboardHub.MoneyFlowEventName, delivered.Method);
        Assert.IsType<MoneyFlowClientBatchDto>(delivered.Payload);
        Assert.Equal(101, ((MoneyFlowClientBatchDto)delivered.Payload!).MatchId);
        var replay = dispatcher.GetReplay(101);
        Assert.Single(replay);
        Assert.Equal(1, replay[0].Sequence);
        Assert.Equal(101, replay[0].MatchId);
    }

    private const string ChineseSymbol = "\u5e01\u5b89\u4eba\u751fUSDT";
    private const string WorkerKey = "development-ingestion-fixture";

    [Theory]
    [InlineData("BTCUSDT", false)]
    [InlineData("1000PEPEUSDT", false)]
    [InlineData(ChineseSymbol, false)]
    [InlineData("BTCUSDT", true)]
    public async Task Ingestion_PersistsAndDispatchesUnicodeAndLatinBatchesIdempotently(string symbol, bool mixed)
    {
        await using var fixture = await IngestionFixture.StartAsync(symbol, mixed ? ChineseSymbol : "USD1USDT");
        var batches = mixed ? new[] { Batch(symbol), Batch(ChineseSymbol) } : new[] { Batch(symbol) };
        var request = Request(batches);

        var ack = Assert.IsType<AcceptedResult>((await fixture.Controller.Post(request, default)).Result);
        Assert.Equal(new MoneyFlowTransportAccepted(batches.Length, 0, 0), ack.Value);
        await using var db = fixture.Factory.CreateDbContext();
        var persisted = await db.Set<WhaleOceanActivityBatch>().AsNoTracking().ToArrayAsync();
        Assert.Equal(batches.Select(item => item.Symbol).Order(StringComparer.Ordinal),
            persisted.Select(item => item.Symbol).Order(StringComparer.Ordinal));
        Assert.All(persisted, row =>
        {
            Assert.Equal(1, row.TradeCount);
            Assert.Equal(1, row.SmallBuy);
        });

        using var wait = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        foreach (var batch in batches)
        {
            var message = await fixture.Hub.Messages.Reader.ReadAsync(wait.Token);
            var payload = Assert.IsType<MoneyFlowClientBatchDto>(message.Payload);
            Assert.Equal(batch.Symbol, payload.Symbol);
            Assert.Equal(batch.CreatureCounts, payload.CreatureCounts);
            Assert.Equal(global::CriptoVersus.API.Hubs.DashboardHub.MoneyFlowGroup(101), message.Group);
        }

        var retry = Assert.IsType<AcceptedResult>((await fixture.Controller.Post(request, default)).Result);
        Assert.Equal(new MoneyFlowTransportAccepted(0, batches.Length, 0), retry.Value);
        Assert.Equal(batches.Length, await db.Set<WhaleOceanActivityBatch>().CountAsync());
    }

    [Fact]
    public async Task Ingestion_RejectsInvalidMixedRequestsWithBoundedReasonAndNoSideEffects()
    {
        await using var fixture = await IngestionFixture.StartAsync("BTCUSDT", ChineseSymbol);
        var recorded = new List<string>();
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, probe) =>
        {
            if (ReferenceEquals(instrument, fixture.Metrics.Rejected))
                probe.EnableMeasurementEvents(instrument);
        };
        listener.SetMeasurementEventCallback<long>((_, _, tags, _) =>
        {
            foreach (var tag in tags)
                if (tag.Key == "reason") recorded.Add(Assert.IsType<string>(tag.Value));
        });
        listener.Start();

        var good = Batch("BTCUSDT");
        var valid = Batch(ChineseSymbol);
        var invalid = new[]
        {
            (valid with { Symbol = null! }, "invalid_symbol"),
            (valid with { Symbol = "" }, "invalid_symbol"),
            (valid with { Symbol = "A" }, "invalid_symbol"),
            (valid with { Symbol = new string('A', 31) }, "invalid_symbol"),
            (valid with { Symbol = "BTC USDT" }, "invalid_symbol"),
            (valid with { Symbol = "BTCUSDT\n" }, "invalid_symbol"),
            (valid with { Symbol = "<BTCUSDT>" }, "invalid_symbol"),
            (valid with { Symbol = "../BTCUSDT" }, "invalid_symbol"),
            (valid with { Symbol = "BTCUSDT\u202e" }, "invalid_symbol"),
            (valid with { Symbol = "BTC\U00020000USDT" }, "invalid_symbol"),
            (valid with { Sequence = 0 }, "invalid_sequence_or_trade_count"),
            (valid with { WindowEndUtc = valid.WindowStartUtc }, "invalid_time_window"),
            (valid with { PublishedAtUtc = DateTimeOffset.UtcNow.AddMinutes(10) }, "invalid_timestamp"),
            (valid with { TakerBuyQuote = -1 }, "invalid_quantity"),
            (valid with { FirstPrice = 0 }, "invalid_price"),
            (valid with { CreatureCounts = new() { Buy = new() { Small = 2 } } }, "invalid_creature_counts"),
            (valid with { CreatureCounts = new() { Sell = new() { Small = -1 } } }, "invalid_creature_counts")
        };
        foreach (var (bad, _) in invalid)
            Assert.IsType<BadRequestObjectResult>((await fixture.Controller.Post(Request(good, bad), default)).Result);
        Assert.Equal(invalid.Select(item => item.Item2), recorded);
        await using var db = fixture.Factory.CreateDbContext();
        Assert.Empty(await db.Set<WhaleOceanActivityBatch>().ToArrayAsync());
        Assert.Empty(fixture.Dispatcher.GetReplay(101));

        // The valid batch at the head of each rejected request never entered the dispatcher.
        var ack = Assert.IsType<AcceptedResult>((await fixture.Controller.Post(Request(good, valid), default)).Result);
        Assert.Equal(new MoneyFlowTransportAccepted(2, 0, 0), ack.Value);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("wrong")]
    public async Task Ingestion_RequiresWorkerCredentialForUnicode(string? key)
    {
        await using var fixture = await IngestionFixture.StartAsync(ChineseSymbol, "USD1USDT");
        var headers = fixture.Controller.Request.Headers;
        headers.Remove(MoneyFlowWorkerAuthenticationService.HeaderName);
        if (key is not null) headers[MoneyFlowWorkerAuthenticationService.HeaderName] = key;

        var result = await fixture.Controller.Post(Request(Batch(ChineseSymbol)), default);
        Assert.IsType<UnauthorizedObjectResult>(result.Result);
        await using var db = fixture.Factory.CreateDbContext();
        Assert.Empty(await db.Set<WhaleOceanActivityBatch>().ToArrayAsync());
        Assert.Empty(fixture.Dispatcher.GetReplay(101));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Ingestion_DoesNotAcknowledgeOrEnqueueUntilPersistenceCompletes(bool failSave)
    {
        var save = new HeldSave();
        await using var fixture = await IngestionFixture.StartAsync(ChineseSymbol, "USD1USDT", save);
        using var wait = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var pending = fixture.Controller.Post(Request(Batch(ChineseSymbol)), wait.Token);
        try
        {
            await save.Entered.Task.WaitAsync(wait.Token);
            Assert.False(pending.IsCompleted);
            Assert.False(fixture.Hub.Messages.Reader.TryRead(out _));
            Assert.Empty(fixture.Dispatcher.GetReplay(101));
        }
        finally
        {
            if (failSave)
                save.Release.TrySetException(new InvalidOperationException("Simulated persistence failure."));
            else
                save.Release.TrySetResult();
        }

        await using var db = fixture.Factory.CreateDbContext();
        if (failSave)
        {
            await Assert.ThrowsAsync<InvalidOperationException>(async () => { await pending; });
            Assert.Empty(await db.Set<WhaleOceanActivityBatch>().ToArrayAsync());
            Assert.False(fixture.Hub.Messages.Reader.TryRead(out _));
            return;
        }

        var ack = Assert.IsType<AcceptedResult>((await pending).Result);
        Assert.Equal(new MoneyFlowTransportAccepted(1, 0, 0), ack.Value);
        Assert.Single(await db.Set<WhaleOceanActivityBatch>().ToArrayAsync());
        var delivered = await fixture.Hub.Messages.Reader.ReadAsync(wait.Token);
        Assert.Equal(ChineseSymbol, Assert.IsType<MoneyFlowClientBatchDto>(delivered.Payload).Symbol);
    }

    private static MoneyFlowTransportRequest Request(params MoneyFlowBatchDto[] batches)
        => new() { SourceId = "test-worker", Batches = batches };

    private static MoneyFlowBatchDto Batch(string symbol)
    {
        var now = DateTimeOffset.UtcNow;
        return new MoneyFlowBatchDto
        {
            Symbol = symbol, Sequence = 1, TradeCount = 1,
            WindowStartUtc = now.AddMilliseconds(-250), WindowEndUtc = now,
            EventTimeUtc = now, ReceivedAtUtc = now, PublishedAtUtc = now,
            FirstPrice = 100, LastPrice = 100, HighPrice = 100, LowPrice = 100,
            TotalBaseQuantity = 1, TakerBuyBaseQuantity = 1, TakerBuyQuote = 100,
            CreatureCounts = new() { Buy = new() { Small = 1 } }
        };
    }

    private sealed class HeldSave : SaveChangesInterceptor
    {
        public TaskCompletionSource Entered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            Entered.TrySetResult();
            await Release.Task.WaitAsync(cancellationToken);
            return result;
        }
    }

    private sealed class IngestionFixture : IAsyncDisposable
    {
        public MoneyFlowController Controller { get; }
        public MoneyFlowMetrics Metrics { get; } = new();
        public CapturingHubContext Hub { get; } = new();
        public TestDbContextFactory Factory { get; }
        public MoneyFlowDispatcher Dispatcher { get; }
        private readonly MoneyFlowMatchRegistry _registry;

        private IngestionFixture(DbContextOptions<EthicAIDbContext> database)
        {
            Factory = new TestDbContextFactory(database);
            var options = Options.Create(new MoneyFlowTransportOptions
            {
                Enabled = true, TransportEnabled = true, WorkerApiKey = WorkerKey
            });
            _registry = new MoneyFlowMatchRegistry(Factory, options, Metrics, NullLogger<MoneyFlowMatchRegistry>.Instance);
            Dispatcher = new MoneyFlowDispatcher(Hub, _registry, options, Metrics);
            var store = new WhaleOceanScoreStore(Factory, _registry, options, NullLogger<WhaleOceanScoreStore>.Instance);
            Controller = new MoneyFlowController(new MoneyFlowWorkerAuthenticationService(options),
                Dispatcher, options, Metrics, store, NullLogger<MoneyFlowController>.Instance)
            {
                ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
            };
            Controller.Request.Headers[MoneyFlowWorkerAuthenticationService.HeaderName] = WorkerKey;
        }

        public static async Task<IngestionFixture> StartAsync(string left, string right, HeldSave? interceptor = null)
        {
            var database = new DbContextOptionsBuilder<EthicAIDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString("N"));
            await using (var seed = new EthicAIDbContext(database.Options))
            {
                seed.Match.Add(new Match
                {
                    MatchId = 101, Status = MatchStatus.Ongoing,
                    TeamA = new Team { Currency = new Currency { Symbol = left } },
                    TeamB = new Team { Currency = new Currency { Symbol = right } }
                });
                await seed.SaveChangesAsync();
            }
            if (interceptor is not null) database.AddInterceptors(interceptor);
            var fixture = new IngestionFixture(database.Options);
            await fixture.Dispatcher.StartAsync(default);
            return fixture;
        }

        public async ValueTask DisposeAsync()
        {
            await Dispatcher.StopAsync(default);
            Dispatcher.Dispose();
            await _registry.DisposeAsync();
            Metrics.Dispose();
        }
    }

    private sealed class TestDbContextFactory(DbContextOptions<EthicAIDbContext> options) : IDbContextFactory<EthicAIDbContext>
    {
        public EthicAIDbContext CreateDbContext() => new(options);
        public Task<EthicAIDbContext> CreateDbContextAsync(CancellationToken ct = default) => Task.FromResult(new EthicAIDbContext(options));
    }

    private sealed class CapturingHubContext : IHubContext<global::CriptoVersus.API.Hubs.DashboardHub>
    {
        public Channel<DeliveredMessage> Messages { get; } = Channel.CreateUnbounded<DeliveredMessage>();
        public IHubClients Clients { get; }
        public IGroupManager Groups { get; } = new NullGroupManager();

        public CapturingHubContext() => Clients = new CapturingHubClients(Messages.Writer);
    }

    private sealed record DeliveredMessage(string Group, string Method, object? Payload);

    private sealed class CapturingHubClients(ChannelWriter<DeliveredMessage> delivered) : IHubClients
    {
        public IClientProxy All => throw new NotSupportedException();
        public IClientProxy AllExcept(IReadOnlyList<string> ids) => throw new NotSupportedException();
        public IClientProxy Client(string id) => throw new NotSupportedException();
        public IClientProxy Clients(IReadOnlyList<string> ids) => throw new NotSupportedException();
        public IClientProxy Group(string groupName) => new CapturingProxy(groupName, delivered);
        public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> ids) => throw new NotSupportedException();
        public IClientProxy Groups(IReadOnlyList<string> names) => throw new NotSupportedException();
        public IClientProxy User(string id) => throw new NotSupportedException();
        public IClientProxy Users(IReadOnlyList<string> ids) => throw new NotSupportedException();
    }

    private sealed class CapturingProxy(string group, ChannelWriter<DeliveredMessage> delivered) : IClientProxy
    {
        public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
        {
            delivered.TryWrite(new DeliveredMessage(group, method, args.FirstOrDefault()));
            return Task.CompletedTask;
        }
    }

    private sealed class NullGroupManager : IGroupManager
    {
        public Task AddToGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default) => Task.CompletedTask;
        public Task RemoveFromGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
