using System.Net;
using System.Net.Http.Json;
using System.Reflection;
using Blazored.SessionStorage;
using CriptoVersus.Web.Services;
using DTOs;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

namespace EthicAI.test;

[Collection("HotMatchServiceStaticLock")]
public sealed class HotMatchServiceTests
{
    [Fact]
    public async Task GetHotMatchesAsync_DoesNotTouchSessionStorage_WhenLoadingPublicFeed()
    {
        var sessionStorage = ThrowingSessionStorageProxy.Create();
        var handler = new StubHttpMessageHandler(request =>
        {
            var path = request.RequestUri?.AbsolutePath ?? string.Empty;
            if (path.EndsWith("/api/Matches", StringComparison.OrdinalIgnoreCase))
            {
                return JsonResponse(new List<MatchDto>
                {
                    new()
                    {
                        MatchId = 48708,
                        TeamA = "KATUSDT",
                        TeamB = "MSTRBUSDT",
                        Status = "Ongoing",
                        ScoreA = 2,
                        ScoreB = 1,
                        PctA = 1.5m,
                        PctB = -0.5m,
                        RemainingMinutes = 25
                    }
                });
            }

            if (path.EndsWith("/api/social/hot-matches", StringComparison.OrdinalIgnoreCase))
            {
                return JsonResponse(new List<SocialHotMatchDto>
                {
                    new()
                    {
                        MatchId = 48708,
                        HomeSymbol = "KATUSDT",
                        AwaySymbol = "MSTRBUSDT",
                        HomeGoals = 2,
                        AwayGoals = 1,
                        Status = "Ongoing",
                        Minute = 65,
                        HotScore = 88
                    }
                });
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });

        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = CreateService(handler, sessionStorage, cache);

        var items = await service.GetHotMatchesAsync(CancellationToken.None);

        var match = Assert.Single(items);
        Assert.Equal(48708, match.MatchId);
        Assert.Equal(0, ThrowingSessionStorageProxy.GetInvocationCount(sessionStorage));
    }

    [Fact]
    public async Task GetHotMatchesAsync_ReleasesCacheLockOnHangingHttp_EvenWithCancellationTokenNone()
    {
        var sessionStorage = ThrowingSessionStorageProxy.Create();
        var hangingHandler = new StubHttpMessageHandler(async (_, ct) =>
        {
            await Task.Delay(Timeout.InfiniteTimeSpan, ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });

        using var hangingCache = new MemoryCache(new MemoryCacheOptions());
        var hangingService = CreateService(hangingHandler, sessionStorage, hangingCache);

        await Assert.ThrowsAsync<TimeoutException>(() => hangingService.GetHotMatchesAsync(CancellationToken.None));

        var healthyHandler = new StubHttpMessageHandler(request =>
        {
            var path = request.RequestUri?.AbsolutePath ?? string.Empty;
            if (path.EndsWith("/api/Matches", StringComparison.OrdinalIgnoreCase))
                return JsonResponse(new List<MatchDto>());
            if (path.EndsWith("/api/social/hot-matches", StringComparison.OrdinalIgnoreCase))
            {
                return JsonResponse(new List<SocialHotMatchDto>
                {
                    new()
                    {
                        MatchId = 48709,
                        HomeSymbol = "APEUSDT",
                        AwaySymbol = "KORUBUSDT",
                        Status = "Ongoing",
                        HotScore = 75
                    }
                });
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });

        using var healthyCache = new MemoryCache(new MemoryCacheOptions());
        var healthyService = CreateService(healthyHandler, sessionStorage, healthyCache);

        using var verifyCts = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        var recovered = await healthyService.GetHotMatchesAsync(verifyCts.Token);

        var match = Assert.Single(recovered);
        Assert.Equal(48709, match.MatchId);
    }

    [Fact]
    public async Task GetHotMatchesAsync_DoesNotDeadlockCallerSynchronizationContext_WhenCallerCancels()
    {
        var sessionStorage = ThrowingSessionStorageProxy.Create();
        var requestStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var slowHandler = new StubHttpMessageHandler(async (_, ct) =>
        {
            requestStarted.TrySetResult();
            await Task.Delay(TimeSpan.FromSeconds(5), ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });

        using var cache1 = new MemoryCache(new MemoryCacheOptions());
        var service1 = CreateService(slowHandler, sessionStorage, cache1);

        using var callerCts = new CancellationTokenSource();
        var firstCall = service1.GetHotMatchesAsync(callerCts.Token);
        await requestStarted.Task.WaitAsync(TimeSpan.FromSeconds(2));
        callerCts.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => firstCall);

        var fastHandler = new StubHttpMessageHandler(request =>
        {
            var path = request.RequestUri?.AbsolutePath ?? string.Empty;
            if (path.EndsWith("/api/Matches", StringComparison.OrdinalIgnoreCase))
                return JsonResponse(new List<MatchDto>());
            if (path.EndsWith("/api/social/hot-matches", StringComparison.OrdinalIgnoreCase))
            {
                return JsonResponse(new List<SocialHotMatchDto>
                {
                    new()
                    {
                        MatchId = 48710,
                        HomeSymbol = "BTCUSDT",
                        AwaySymbol = "ETHUSDT",
                        Status = "Ongoing",
                        HotScore = 91
                    }
                });
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });

        using var cache2 = new MemoryCache(new MemoryCacheOptions());
        var service2 = CreateService(fastHandler, sessionStorage, cache2);

        using var verifyCts = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        var items = await service2.GetHotMatchesAsync(verifyCts.Token);

        Assert.Single(items);
        Assert.Equal(48710, items[0].MatchId);
    }

    private static HotMatchService CreateService(
        HttpMessageHandler handler,
        ISessionStorageService sessionStorage,
        IMemoryCache cache)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Api:BaseUrl"] = "https://api.example.test/"
            })
            .Build();

        var apiClient = new CriptoVersusApiClient(
            new StubHttpClientFactory(handler),
            sessionStorage,
            configuration,
            NullLogger<CriptoVersusApiClient>.Instance);

        return new HotMatchService(
            apiClient,
            cache,
            new MatchSlugHelper(),
            NullLogger<HotMatchService>.Instance);
    }

    private static HttpResponseMessage JsonResponse<T>(T payload)
        => new(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(payload)
        };

    private sealed class StubHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name)
            => new(handler, disposeHandler: false)
            {
                BaseAddress = new Uri("https://api.example.test/")
            };
    }

    private sealed class StubHttpMessageHandler : HttpMessageHandler
    {
        private readonly Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _handler;

        public StubHttpMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> syncHandler)
        {
            _handler = (req, _) => Task.FromResult(syncHandler(req));
        }

        public StubHttpMessageHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> asyncHandler)
        {
            _handler = asyncHandler;
        }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => _handler(request, cancellationToken);
    }

    public class ThrowingSessionStorageProxy : DispatchProxy
    {
        private int _invocationCount;

        public static ISessionStorageService Create()
            => Create<ISessionStorageService, ThrowingSessionStorageProxy>();

        public static int GetInvocationCount(ISessionStorageService instance)
            => ((ThrowingSessionStorageProxy)(object)instance)._invocationCount;

        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
        {
            Interlocked.Increment(ref _invocationCount);
            throw new InvalidOperationException($"Unexpected ISessionStorageService call: {targetMethod?.Name}");
        }
    }
}
