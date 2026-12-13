using Microsoft.AspNetCore.Components.Server.Circuits;

namespace CriptoVersus.Web.Services;

public sealed class MatchDetailCircuit : CircuitHandler
{
    private volatile bool _connected;

    public bool Connected => _connected;
    public event Action<bool>? ConnectionChanged;

    public override Task OnConnectionUpAsync(Circuit circuit, CancellationToken cancellationToken)
        => SetConnected(true);

    public override Task OnConnectionDownAsync(Circuit circuit, CancellationToken cancellationToken)
        => SetConnected(false);

    private Task SetConnected(bool connected)
    {
        _connected = connected;
        ConnectionChanged?.Invoke(connected);
        return Task.CompletedTask;
    }
}
