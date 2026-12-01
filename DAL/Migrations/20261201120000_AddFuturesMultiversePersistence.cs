using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace DAL.Migrations;

[DbContext(typeof(EthicAIDbContext))]
[Migration("20261201120000_AddFuturesMultiversePersistence")]
public partial class AddFuturesMultiversePersistence : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "futures_multiverse_forecast",
            columns: table => new
            {
                cd_futures_multiverse_forecast = table.Column<long>(type: "bigint", nullable: false)
                    .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                cd_match = table.Column<int>(type: "integer", nullable: false),
                tx_asset_a = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                tx_asset_b = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                tx_model = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                tx_model_version = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                tx_source_type = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                dt_generated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                dt_target_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                nr_horizon_minutes = table.Column<int>(type: "integer", nullable: false),
                nr_historical_window_minutes = table.Column<int>(type: "integer", nullable: false),
                nr_candle_interval_minutes = table.Column<int>(type: "integer", nullable: false),
                nr_aligned_sample_count = table.Column<int>(type: "integer", nullable: false),
                nr_total_universes = table.Column<int>(type: "integer", nullable: false),
                vl_min_advantage_pp = table.Column<decimal>(type: "numeric(10,4)", precision: 10, scale: 4, nullable: false),
                nr_simulation_seed = table.Column<long>(type: "bigint", nullable: false),
                vl_ref_price_a = table.Column<decimal>(type: "numeric(38,10)", precision: 38, scale: 10, nullable: false),
                vl_ref_price_b = table.Column<decimal>(type: "numeric(38,10)", precision: 38, scale: 10, nullable: false),
                vl_mean_log_return_a = table.Column<double>(type: "double precision", nullable: false),
                vl_mean_log_return_b = table.Column<double>(type: "double precision", nullable: false),
                vl_drift_a = table.Column<double>(type: "double precision", nullable: false),
                vl_drift_b = table.Column<double>(type: "double precision", nullable: false),
                vl_volatility_a = table.Column<double>(type: "double precision", nullable: false),
                vl_volatility_b = table.Column<double>(type: "double precision", nullable: false),
                vl_correlation = table.Column<double>(type: "double precision", nullable: false),
                nr_wins_a = table.Column<int>(type: "integer", nullable: false),
                nr_wins_b = table.Column<int>(type: "integer", nullable: false),
                nr_draws = table.Column<int>(type: "integer", nullable: false),
                vl_probability_a = table.Column<decimal>(type: "numeric(10,6)", precision: 10, scale: 6, nullable: false),
                vl_probability_b = table.Column<decimal>(type: "numeric(10,6)", precision: 10, scale: 6, nullable: false),
                vl_probability_draw = table.Column<decimal>(type: "numeric(10,6)", precision: 10, scale: 6, nullable: false),
                vl_projected_mean_return_a = table.Column<decimal>(type: "numeric(18,6)", precision: 18, scale: 6, nullable: false),
                vl_projected_mean_return_b = table.Column<decimal>(type: "numeric(18,6)", precision: 18, scale: 6, nullable: false),
                tx_favorite_asset = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_futures_multiverse_forecast", x => x.cd_futures_multiverse_forecast);
                table.CheckConstraint("CK_futures_multiverse_source_type", "\"tx_source_type\" IN ('live', 'backtest')");
                table.ForeignKey(
                    name: "FK_futures_multiverse_forecast_match_cd_match",
                    column: x => x.cd_match,
                    principalTable: "match",
                    principalColumn: "cd_match",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "futures_multiverse_outcome",
            columns: table => new
            {
                cd_futures_multiverse_forecast = table.Column<long>(type: "bigint", nullable: false),
                dt_evaluated_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                dt_observed_at = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                vl_observed_price_a = table.Column<decimal>(type: "numeric(38,10)", precision: 38, scale: 10, nullable: false),
                vl_observed_price_b = table.Column<decimal>(type: "numeric(38,10)", precision: 38, scale: 10, nullable: false),
                vl_actual_return_a = table.Column<decimal>(type: "numeric(18,6)", precision: 18, scale: 6, nullable: false),
                vl_actual_return_b = table.Column<decimal>(type: "numeric(18,6)", precision: 18, scale: 6, nullable: false),
                vl_actual_spread_pp = table.Column<decimal>(type: "numeric(18,6)", precision: 18, scale: 6, nullable: false),
                tx_observed_outcome = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                tx_observed_winner_asset = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: true),
                bl_favorite_hit = table.Column<bool>(type: "boolean", nullable: true),
                vl_brier_score = table.Column<decimal>(type: "numeric(12,8)", precision: 12, scale: 8, nullable: false),
                vl_log_loss = table.Column<decimal>(type: "numeric(12,8)", precision: 12, scale: 8, nullable: true),
                tx_market_regime = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_futures_multiverse_outcome", x => x.cd_futures_multiverse_forecast);
                table.CheckConstraint("CK_futures_multiverse_observed_outcome", "\"tx_observed_outcome\" IN ('asset_a', 'asset_b', 'draw')");
                table.ForeignKey(
                    name: "FK_futures_multiverse_outcome_futures_multiverse_forecast_cd_futures_multiverse_forecast",
                    column: x => x.cd_futures_multiverse_forecast,
                    principalTable: "futures_multiverse_forecast",
                    principalColumn: "cd_futures_multiverse_forecast",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "UX_futures_multiverse_forecast_match_horizon_gen_source",
            table: "futures_multiverse_forecast",
            columns: new[] { "cd_match", "nr_horizon_minutes", "dt_generated_at", "tx_source_type" },
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_futures_multiverse_forecast_match_source_gen",
            table: "futures_multiverse_forecast",
            columns: new[] { "cd_match", "tx_source_type", "dt_generated_at" });

        migrationBuilder.CreateIndex(
            name: "IX_futures_multiverse_forecast_target",
            table: "futures_multiverse_forecast",
            columns: new[] { "dt_target_at", "cd_futures_multiverse_forecast" });

        migrationBuilder.Sql("""
            CREATE OR REPLACE FUNCTION prevent_futures_multiverse_forecast_update()
            RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'futures_multiverse_forecast rows are immutable';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER trg_futures_multiverse_forecast_immutable
            BEFORE UPDATE ON futures_multiverse_forecast
            FOR EACH ROW EXECUTE FUNCTION prevent_futures_multiverse_forecast_update();

            CREATE OR REPLACE FUNCTION prevent_futures_multiverse_outcome_update()
            RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'futures_multiverse_outcome rows are immutable';
            END;
            $$ LANGUAGE plpgsql;

            CREATE TRIGGER trg_futures_multiverse_outcome_immutable
            BEFORE UPDATE ON futures_multiverse_outcome
            FOR EACH ROW EXECUTE FUNCTION prevent_futures_multiverse_outcome_update();
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DROP TRIGGER IF EXISTS trg_futures_multiverse_outcome_immutable ON futures_multiverse_outcome;
            DROP FUNCTION IF EXISTS prevent_futures_multiverse_outcome_update();
            DROP TRIGGER IF EXISTS trg_futures_multiverse_forecast_immutable ON futures_multiverse_forecast;
            DROP FUNCTION IF EXISTS prevent_futures_multiverse_forecast_update();
            """);
        migrationBuilder.DropTable(name: "futures_multiverse_outcome");
        migrationBuilder.DropTable(name: "futures_multiverse_forecast");
    }
}
