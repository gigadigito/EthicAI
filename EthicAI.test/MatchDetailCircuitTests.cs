using CriptoVersus.Web.Services;
using Xunit;

namespace EthicAI.test;

public sealed class MatchDetailCircuitTests
{
    [Fact]
    public async Task ADisconnectedCircuitBecomesEligibleForRefreshWhenItReconnects()
    {
        var circuit = new MatchDetailCircuit();
        var notifications = new List<bool>();
        circuit.ConnectionChanged += connected =>
        {
            Assert.Equal(connected, circuit.Connected);
            notifications.Add(connected);
        };

        Assert.False(circuit.Connected);
        await circuit.OnConnectionUpAsync(null!, CancellationToken.None);
        await circuit.OnConnectionDownAsync(null!, CancellationToken.None);
        Assert.False(circuit.Connected);
        await circuit.OnConnectionUpAsync(null!, CancellationToken.None);

        Assert.True(circuit.Connected);
        Assert.Equal(new[] { true, false, true }, notifications);
    }
}
