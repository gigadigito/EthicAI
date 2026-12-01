namespace BLL.FuturesMultiverse;

/// <summary>
/// Allocates exactly 100 visual dots across Asset A, Asset B, and Draws using Hamilton's
/// Largest Remainder Method and maps them deterministically across a 20x5 grid.
/// </summary>
public static class MultiverseDotGridAllocator
{
    public const int Columns = 20;
    public const int Rows = 5;
    public const int TotalDots = Columns * Rows;

    public readonly record struct DotAllocation(int DotsA, int DotsB, int DotsDraw)
    {
        public int Total => DotsA + DotsB + DotsDraw;
    }

    public static DotAllocation AllocateDots(int winsA, int winsB, int draws)
    {
        var safeA = Math.Max(0, winsA);
        var safeB = Math.Max(0, winsB);
        var safeDraw = Math.Max(0, draws);
        var total = safeA + safeB + safeDraw;

        if (total <= 0)
            return new DotAllocation(0, 0, TotalDots);

        var exactA = (double)safeA * TotalDots / total;
        var exactB = (double)safeB * TotalDots / total;
        var exactDraw = (double)safeDraw * TotalDots / total;

        var floorA = (int)Math.Floor(exactA);
        var floorB = (int)Math.Floor(exactB);
        var floorDraw = (int)Math.Floor(exactDraw);
        var remaining = TotalDots - (floorA + floorB + floorDraw);

        if (remaining > 0)
        {
            var buckets = new (int Index, double Remainder, int RawCount)[]
            {
                (0, exactA - floorA, safeA),
                (1, exactB - floorB, safeB),
                (2, exactDraw - floorDraw, safeDraw)
            };

            Array.Sort(buckets, static (left, right) =>
            {
                var remCmp = right.Remainder.CompareTo(left.Remainder);
                if (remCmp != 0) return remCmp;
                var rawCmp = right.RawCount.CompareTo(left.RawCount);
                return rawCmp != 0 ? rawCmp : left.Index.CompareTo(right.Index);
            });

            for (var i = 0; i < remaining; i++)
            {
                switch (buckets[i].Index)
                {
                    case 0: floorA++; break;
                    case 1: floorB++; break;
                    default: floorDraw++; break;
                }
            }
        }

        return new DotAllocation(floorA, floorB, floorDraw);
    }

    public static int CellRank(int row, int col)
        => ((row * 2 + col * 3) % Rows) * Columns + ((col * 7) % Columns);

    public static MultiverseOutcome[] BuildDeterministicGrid(int winsA, int winsB, int draws)
    {
        var allocation = AllocateDots(winsA, winsB, draws);
        var grid = new MultiverseOutcome[TotalDots];

        for (var row = 0; row < Rows; row++)
        {
            for (var col = 0; col < Columns; col++)
            {
                var rank = CellRank(row, col);
                var index = row * Columns + col;

                if (rank < allocation.DotsA)
                    grid[index] = MultiverseOutcome.AssetA;
                else if (rank >= TotalDots - allocation.DotsB)
                    grid[index] = MultiverseOutcome.AssetB;
                else
                    grid[index] = MultiverseOutcome.Draw;
            }
        }

        return grid;
    }
}
