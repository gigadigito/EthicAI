using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DAL.Migrations;

[DbContext(typeof(EthicAIDbContext))]
[Migration("20261129120000_AddMoneyFlowQuotePersistence")]
public partial class AddMoneyFlowQuotePersistence : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<DateTimeOffset>(
            name: "dt_window_end",
            table: "whale_ocean_activity_batch",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_taker_buy_quote",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_taker_sell_quote",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_net_quote",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_total_base_quantity",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_taker_buy_base_quantity",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_taker_sell_base_quantity",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_first_price",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_last_price",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_high_price",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.AddColumn<decimal>(
            name: "vl_low_price",
            table: "whale_ocean_activity_batch",
            type: "numeric(38,10)",
            precision: 38,
            scale: 10,
            nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_whale_ocean_activity_batch_match_event_time",
            table: "whale_ocean_activity_batch",
            columns: new[] { "cd_match", "dt_event_time", "cd_whale_ocean_activity_batch" });
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(
            name: "IX_whale_ocean_activity_batch_match_event_time",
            table: "whale_ocean_activity_batch");

        migrationBuilder.DropColumn(name: "dt_window_end", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_taker_buy_quote", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_taker_sell_quote", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_net_quote", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_total_base_quantity", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_taker_buy_base_quantity", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_taker_sell_base_quantity", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_first_price", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_last_price", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_high_price", table: "whale_ocean_activity_batch");
        migrationBuilder.DropColumn(name: "vl_low_price", table: "whale_ocean_activity_batch");
    }
}
