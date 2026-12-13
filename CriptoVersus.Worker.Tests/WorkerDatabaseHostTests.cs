using System.Net;
using CriptoVersus.Worker;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Xunit;

namespace CriptoVersus.Worker.Tests;

public sealed class WorkerDatabaseHostTests
{
    [Fact]
    public void NewContextReceivesUpdatedAddressAfterDnsCacheExpires()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:Default"] = "Host=db.test;Database=fixture"
        }).Build();
        var time = new ManualTime();
        var address = IPAddress.Parse("192.0.2.10");
        var lookups = 0;
        var resolver = new WorkerDatabaseHost(config, NullLogger<WorkerDatabaseHost>.Instance, time, (host, _) =>
        {
            Assert.Equal("db.test", host);
            lookups++;
            return Task.FromResult(new[] { address });
        });

        var original = resolver.GetConnectionString();
        address = IPAddress.Parse("192.0.2.11");
        time.Advance(TimeSpan.FromSeconds(59));
        Assert.Equal(original, resolver.GetConnectionString());
        Assert.Equal(1, lookups);

        time.Advance(TimeSpan.FromSeconds(1));
        var updated = new NpgsqlConnectionStringBuilder(resolver.GetConnectionString());
        Assert.Equal("192.0.2.11", updated.Host);
        Assert.True(updated.Pooling);
        Assert.Equal(2, lookups);
    }

    private sealed class ManualTime : TimeProvider
    {
        private long _timestamp;
        public override long TimestampFrequency => TimeSpan.TicksPerSecond;
        public override long GetTimestamp() => _timestamp;
        public void Advance(TimeSpan duration) => _timestamp += duration.Ticks;
    }
}
