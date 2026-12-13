using System.Net;
using System.Net.Sockets;
using Npgsql;

namespace CriptoVersus.Worker;

internal sealed class WorkerDatabaseHost
{
    private static readonly TimeSpan RefreshInterval = TimeSpan.FromMinutes(1);
    private readonly IConfiguration configuration;
    private readonly ILogger<WorkerDatabaseHost> logger;
    private readonly TimeProvider time;
    private readonly Func<string, CancellationToken, Task<IPAddress[]>> lookup;
    private readonly object _gate = new();
    private string? _raw;
    private string? _resolved;
    private string? _resolvedAddress;
    private long _resolvedAt;

    public WorkerDatabaseHost(IConfiguration configuration, ILogger<WorkerDatabaseHost> logger, TimeProvider time)
        : this(configuration, logger, time, (host, ct) => Dns.GetHostAddressesAsync(host, ct)) { }

    internal WorkerDatabaseHost(IConfiguration configuration, ILogger<WorkerDatabaseHost> logger, TimeProvider time,
        Func<string, CancellationToken, Task<IPAddress[]>> lookup)
    {
        this.configuration = configuration;
        this.logger = logger;
        this.time = time;
        this.lookup = lookup;
    }

    public string GetConnectionString()
    {
        var raw = configuration.GetConnectionString("Default");
        if (string.IsNullOrWhiteSpace(raw))
            throw new InvalidOperationException("ConnectionStrings:Default não encontrado.");

        lock (_gate)
        {
            if (raw == _raw && _resolved is not null && time.GetElapsedTime(_resolvedAt) < RefreshInterval)
                return _resolved;

            var settings = new NpgsqlConnectionStringBuilder(raw);
            var host = settings.Host;
            if (string.IsNullOrWhiteSpace(host))
                throw new InvalidOperationException("ConnectionStrings:Default sem Host.");

            if (!IPAddress.TryParse(host, out _))
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(90));
                settings.Host = ResolveAsync(host, timeout.Token).GetAwaiter().GetResult().ToString();
                settings.Pooling = true;
                settings.KeepAlive = 30;
                settings.Timeout = 15;
                settings.CommandTimeout = 60;

                if (settings.Host != _resolvedAddress || raw != _raw)
                    logger.LogInformation("Worker PostgreSQL hostname resolution updated.");
            }

            _raw = raw;
            _resolvedAddress = settings.Host;
            _resolved = settings.ConnectionString;
            _resolvedAt = time.GetTimestamp();
            return _resolved;
        }
    }

    private async Task<IPAddress> ResolveAsync(string host, CancellationToken ct)
    {
        for (var attempt = 1; attempt <= 30; attempt++)
        {
            try
            {
                var addresses = await lookup(host, ct).ConfigureAwait(false);
                var address = addresses.FirstOrDefault(ip => ip.AddressFamily == AddressFamily.InterNetwork)
                    ?? addresses.FirstOrDefault();
                if (address is not null) return address;
            }
            catch (SocketException ex)
            {
                if (attempt is 1 or 10 or 30)
                    logger.LogWarning("Worker PostgreSQL DNS lookup failed. Attempt={Attempt} SocketError={SocketError}",
                        attempt, ex.SocketErrorCode);
            }

            if (attempt < 30) await Task.Delay(TimeSpan.FromSeconds(2), ct).ConfigureAwait(false);
        }

        throw new InvalidOperationException("Não foi possível resolver o hostname do PostgreSQL.");
    }
}
