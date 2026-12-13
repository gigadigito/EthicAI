using DAL.NftFutebol;

namespace BLL.NFTFutebol;

// The dedicated Worker runs one confirmation cycle at a time. The database
// transaction still owns the durable cursor and round uniqueness across replicas.
public sealed class CandleBattlesRecovery
{
    public static readonly TimeSpan HistoricalRecheckInterval = TimeSpan.FromDays(1);
    private readonly Dictionary<int, Retry> _retries = [];

    public readonly record struct Retry(int Failures, DateTime DueUtc, bool DataInvalid);

    public static IQueryable<CandleBattlesState> EligibleStates(IQueryable<CandleBattlesState> states, DateTime nowUtc)
    {
        var historicalCutoff = nowUtc - HistoricalRecheckInterval;
        return states.Where(state => !state.Complete &&
            (state.Status != CandleBattlesState.RecoverySuspended || state.UpdatedAtUtc <= historicalCutoff));
    }

    public int[] CoolingDown(DateTime nowUtc)
    {
        foreach (var id in _retries.Where(entry => entry.Value.DueUtc < nowUtc.AddHours(-1)).Select(entry => entry.Key).ToArray())
            _retries.Remove(id);

        return _retries.Where(entry => entry.Value.DueUtc > nowUtc).Select(entry => entry.Key).ToArray();
    }

    public Retry Defer(int matchId, DateTime nowUtc, bool dataInvalid)
    {
        var previous = _retries.GetValueOrDefault(matchId);
        var failures = previous.Failures > 0 && previous.DataInvalid == dataInvalid
            ? previous.Failures + 1
            : 1;
        var initialSeconds = dataInvalid ? 60 : 10;
        var maximumSeconds = dataInvalid ? 900 : 120;
        var delay = Math.Min(maximumSeconds, initialSeconds * (1 << Math.Min(failures - 1, 7)));
        var retry = new Retry(failures, nowUtc.AddSeconds(delay), dataInvalid);
        _retries[matchId] = retry;
        return retry;
    }

    public bool Clear(int matchId) => _retries.Remove(matchId);
}
