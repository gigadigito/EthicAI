using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DAL.Migrations;

/// <summary>
/// Expand-only schema change: adds the nullable aggregated chart payload column used by the
/// Futures Multiverse public page. Historical rows keep NULL and remain fully compatible;
/// no existing row is rewritten and the immutable-forecast trigger is untouched.
/// </summary>
[DbContext(typeof(EthicAIDbContext))]
[Migration("20261201220000_AddFuturesMultiverseChartPayload")]
public partial class AddFuturesMultiverseChartPayload : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "tx_chart_payload",
            table: "futures_multiverse_forecast",
            type: "jsonb",
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(
            name: "tx_chart_payload",
            table: "futures_multiverse_forecast");
    }
}
