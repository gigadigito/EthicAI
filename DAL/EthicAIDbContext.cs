using DAL;
using DAL.NftFutebol;
using DAL.Seed;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace EthicAI.EntityModel
{
    public class EthicAIDbContext : DbContext
    {
        public EthicAIDbContext(DbContextOptions<EthicAIDbContext> options)
            : base(options)
        {
        }

        public DbSet<User> User { get; set; }
        public DbSet<PreSalePurchase> PreSalePurchase { get; set; }
        public DbSet<Post> Post { get; set; }

        public DbSet<Ledger> Ledger { get; set; }
        public DbSet<PostCategory> PostCategory { get; set; }
        public DbSet<Match> Match { get; set; }
        public DbSet<Team> Team { get; set; }
        public DbSet<Currency> Currency { get; set; }
        public DbSet<Bet> Bet { get; set; }
        public DbSet<UserTeamPosition> UserTeamPosition { get; set; }
        public DbSet<PositionAllocation> PositionAllocation { get; set; }
        public DbSet<PositionLifecycleEvent> PositionLifecycleEvent { get; set; }
        public DbSet<WorkerStatus> WorkerStatus { get; set; }
        public DbSet<MatchMetricSnapshot> MatchMetricSnapshot { get; set; }
        public DbSet<MatchMetricHourlyAggregate> MatchMetricHourlyAggregate { get; set; }
        public DbSet<MatchScoreEvent> MatchScoreEvent { get; set; }
        public DbSet<MatchScoreState> MatchScoreState { get; set; }
        public DbSet<ArenaSentimentSnapshot> ArenaSentimentSnapshot { get; set; }
        public DbSet<SocialPostHistory> SocialPostHistory { get; set; }
        public DbSet<CoinSocialProfile> CoinSocialProfile { get; set; }
        public DbSet<MatchAiNarrationHistory> MatchAiNarrationHistory { get; set; }
        public DbSet<FinancialMigrationBatch> FinancialMigrationBatch { get; set; }
        public DbSet<FundMigrationCheckpoint> FundMigrationCheckpoint { get; set; }
        public DbSet<AudioAsset> AudioAsset { get; set; }
        public DbSet<AudioGenerationQueueItem> AudioGenerationQueueItem { get; set; }
        public DbSet<AudioPhraseTemplate> AudioPhraseTemplate { get; set; }
        public DbSet<AudioVoiceProfile> AudioVoiceProfile { get; set; }
        public DbSet<PushSubscription> PushSubscription { get; set; }
        public DbSet<MatchAlertSubscription> MatchAlertSubscription { get; set; }
        public DbSet<MatchAlertDelivery> MatchAlertDelivery { get; set; }
        public DbSet<AssetAlertSubscription> AssetAlertSubscription { get; set; }
        public DbSet<WhaleOceanActivityBatch> WhaleOceanActivityBatch { get; set; }
        public DbSet<FuturesMultiverseForecast> FuturesMultiverseForecast { get; set; }
        public DbSet<FuturesMultiverseOutcome> FuturesMultiverseOutcome { get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<CandleBattlesRound>(e =>
            {
                e.ToTable("candle_battles_round", t => t.HasCheckConstraint("CK_candle_battles_winner", "\"Winner\" IN ('left', 'right', 'draw')"));
                e.HasKey(x => new { x.MatchId, x.OpenTimeUtc });
                e.Property(x => x.LeftCandleJson).HasColumnType("jsonb");
                e.Property(x => x.RightCandleJson).HasColumnType("jsonb");
                e.Property(x => x.LeftStrength).HasPrecision(18, 10);
                e.Property(x => x.RightStrength).HasPrecision(18, 10);
                e.Property(x => x.Winner).HasMaxLength(5);
                e.Property(x => x.RuleVersion).HasMaxLength(80);
                e.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Restrict);
            });
            modelBuilder.Entity<WhaleOceanActivityBatch>(entity =>
            {
                entity.ToTable("whale_ocean_activity_batch");
                entity.HasKey(e => e.WhaleOceanActivityBatchId);
                entity.Property(e => e.WhaleOceanActivityBatchId)
                    .HasColumnName("cd_whale_ocean_activity_batch")
                    .ValueGeneratedOnAdd();
                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.SourceId).HasColumnName("tx_source_id").HasMaxLength(128).IsRequired();
                entity.Property(e => e.Symbol).HasColumnName("tx_symbol").HasMaxLength(30).IsRequired();
                entity.Property(e => e.Sequence).HasColumnName("nr_sequence");
                entity.Property(e => e.WindowStartUtc).HasColumnName("dt_window_start").HasColumnType("timestamp with time zone");
                entity.Property(e => e.EventTimeUtc).HasColumnName("dt_event_time").HasColumnType("timestamp with time zone");
                entity.Property(e => e.ReceivedAtUtc).HasColumnName("dt_received_at").HasColumnType("timestamp with time zone");
                entity.Property(e => e.IsPartial).HasColumnName("bl_partial").HasDefaultValue(false);
                entity.Property(e => e.TradeCount).HasColumnName("nr_trade_count");
                entity.Property(e => e.SmallBuy).HasColumnName("nr_small_buy");
                entity.Property(e => e.MediumBuy).HasColumnName("nr_medium_buy");
                entity.Property(e => e.LargeBuy).HasColumnName("nr_large_buy");
                entity.Property(e => e.SharkBuy).HasColumnName("nr_shark_buy");
                entity.Property(e => e.WhaleBuy).HasColumnName("nr_whale_buy");
                entity.Property(e => e.SmallSell).HasColumnName("nr_small_sell");
                entity.Property(e => e.MediumSell).HasColumnName("nr_medium_sell");
                entity.Property(e => e.LargeSell).HasColumnName("nr_large_sell");
                entity.Property(e => e.SharkSell).HasColumnName("nr_shark_sell");
                entity.Property(e => e.WhaleSell).HasColumnName("nr_whale_sell");
                entity.Property(e => e.WindowEndUtc).HasColumnName("dt_window_end").HasColumnType("timestamp with time zone");
                entity.Property(e => e.TakerBuyQuote).HasColumnName("vl_taker_buy_quote").HasPrecision(38, 10);
                entity.Property(e => e.TakerSellQuote).HasColumnName("vl_taker_sell_quote").HasPrecision(38, 10);
                entity.Property(e => e.NetQuote).HasColumnName("vl_net_quote").HasPrecision(38, 10);
                entity.Property(e => e.TotalBaseQuantity).HasColumnName("vl_total_base_quantity").HasPrecision(38, 10);
                entity.Property(e => e.TakerBuyBaseQuantity).HasColumnName("vl_taker_buy_base_quantity").HasPrecision(38, 10);
                entity.Property(e => e.TakerSellBaseQuantity).HasColumnName("vl_taker_sell_base_quantity").HasPrecision(38, 10);
                entity.Property(e => e.FirstPrice).HasColumnName("vl_first_price").HasPrecision(38, 10);
                entity.Property(e => e.LastPrice).HasColumnName("vl_last_price").HasPrecision(38, 10);
                entity.Property(e => e.HighPrice).HasColumnName("vl_high_price").HasPrecision(38, 10);
                entity.Property(e => e.LowPrice).HasColumnName("vl_low_price").HasPrecision(38, 10);
                entity.HasIndex(e => new { e.MatchId, e.SourceId, e.Symbol, e.Sequence }).IsUnique();
                entity.HasIndex(e => new { e.MatchId, e.Symbol, e.EventTimeUtc });
                entity.HasIndex(e => new { e.MatchId, e.EventTimeUtc, e.WhaleOceanActivityBatchId })
                    .HasDatabaseName("IX_whale_ocean_activity_batch_match_event_time");
                entity.HasOne<Match>().WithMany().HasForeignKey(e => e.MatchId).OnDelete(DeleteBehavior.Cascade);
            });
            modelBuilder.Entity<CandleBattlesState>(e =>
            {
                e.ToTable("candle_battles_state");
                e.HasKey(x => x.MatchId);
                e.Property(x => x.MatchId).ValueGeneratedNever();
                e.Property(x => x.LeftFormingJson).HasColumnType("jsonb");
                e.Property(x => x.RightFormingJson).HasColumnType("jsonb");
                e.Property(x => x.Status).HasMaxLength(32);
                e.HasIndex(x => new { x.Complete, x.MatchId });
                e.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Restrict);
            });

            modelBuilder.Entity<FuturesMultiverseForecast>(entity =>
            {
                entity.ToTable("futures_multiverse_forecast", t =>
                    t.HasCheckConstraint("CK_futures_multiverse_source_type", "\"tx_source_type\" IN ('live', 'backtest')"));
                entity.HasKey(e => e.ForecastId);
                entity.Property(e => e.ForecastId)
                    .HasColumnName("cd_futures_multiverse_forecast")
                    .ValueGeneratedOnAdd();
                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.AssetA).HasColumnName("tx_asset_a").HasMaxLength(30).IsRequired();
                entity.Property(e => e.AssetB).HasColumnName("tx_asset_b").HasMaxLength(30).IsRequired();
                entity.Property(e => e.Model).HasColumnName("tx_model").HasMaxLength(40).IsRequired();
                entity.Property(e => e.ModelVersion).HasColumnName("tx_model_version").HasMaxLength(20).IsRequired();
                entity.Property(e => e.SourceType).HasColumnName("tx_source_type").HasMaxLength(20).IsRequired();
                entity.Property(e => e.GeneratedAtUtc).HasColumnName("dt_generated_at").HasColumnType("timestamp with time zone");
                entity.Property(e => e.TargetAtUtc).HasColumnName("dt_target_at").HasColumnType("timestamp with time zone");
                entity.Property(e => e.HorizonMinutes).HasColumnName("nr_horizon_minutes");
                entity.Property(e => e.HistoricalWindowMinutes).HasColumnName("nr_historical_window_minutes");
                entity.Property(e => e.CandleIntervalMinutes).HasColumnName("nr_candle_interval_minutes");
                entity.Property(e => e.AlignedSampleCount).HasColumnName("nr_aligned_sample_count");
                entity.Property(e => e.TotalUniverses).HasColumnName("nr_total_universes");
                entity.Property(e => e.MinimumAdvantagePercentagePoints).HasColumnName("vl_min_advantage_pp").HasPrecision(10, 4);
                entity.Property(e => e.SimulationSeed).HasColumnName("nr_simulation_seed");
                entity.Property(e => e.ReferencePriceA).HasColumnName("vl_ref_price_a").HasPrecision(38, 10);
                entity.Property(e => e.ReferencePriceB).HasColumnName("vl_ref_price_b").HasPrecision(38, 10);
                entity.Property(e => e.MeanLogReturnA).HasColumnName("vl_mean_log_return_a");
                entity.Property(e => e.MeanLogReturnB).HasColumnName("vl_mean_log_return_b");
                entity.Property(e => e.DriftA).HasColumnName("vl_drift_a");
                entity.Property(e => e.DriftB).HasColumnName("vl_drift_b");
                entity.Property(e => e.VolatilityA).HasColumnName("vl_volatility_a");
                entity.Property(e => e.VolatilityB).HasColumnName("vl_volatility_b");
                entity.Property(e => e.Correlation).HasColumnName("vl_correlation");
                entity.Property(e => e.WinsA).HasColumnName("nr_wins_a");
                entity.Property(e => e.WinsB).HasColumnName("nr_wins_b");
                entity.Property(e => e.Draws).HasColumnName("nr_draws");
                entity.Property(e => e.ProbabilityA).HasColumnName("vl_probability_a").HasPrecision(10, 6);
                entity.Property(e => e.ProbabilityB).HasColumnName("vl_probability_b").HasPrecision(10, 6);
                entity.Property(e => e.ProbabilityDraw).HasColumnName("vl_probability_draw").HasPrecision(10, 6);
                entity.Property(e => e.ProjectedMeanReturnAPercent).HasColumnName("vl_projected_mean_return_a").HasPrecision(18, 6);
                entity.Property(e => e.ProjectedMeanReturnBPercent).HasColumnName("vl_projected_mean_return_b").HasPrecision(18, 6);
                entity.Property(e => e.FavoriteAsset).HasColumnName("tx_favorite_asset").HasMaxLength(30);
                entity.Property(e => e.ChartPayloadJson).HasColumnName("tx_chart_payload").HasColumnType("jsonb");

                entity.HasIndex(e => new { e.MatchId, e.HorizonMinutes, e.GeneratedAtUtc, e.SourceType })
                    .IsUnique()
                    .HasDatabaseName("UX_futures_multiverse_forecast_match_horizon_gen_source");
                entity.HasIndex(e => new { e.MatchId, e.SourceType, e.GeneratedAtUtc })
                    .HasDatabaseName("IX_futures_multiverse_forecast_match_source_gen");
                entity.HasIndex(e => new { e.TargetAtUtc, e.ForecastId })
                    .HasDatabaseName("IX_futures_multiverse_forecast_target");

                entity.HasOne<Match>().WithMany().HasForeignKey(e => e.MatchId).OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<FuturesMultiverseOutcome>(entity =>
            {
                entity.ToTable("futures_multiverse_outcome", t =>
                    t.HasCheckConstraint("CK_futures_multiverse_observed_outcome", "\"tx_observed_outcome\" IN ('asset_a', 'asset_b', 'draw')"));
                entity.HasKey(e => e.ForecastId);
                entity.Property(e => e.ForecastId)
                    .HasColumnName("cd_futures_multiverse_forecast")
                    .ValueGeneratedNever();
                entity.Property(e => e.EvaluatedAtUtc).HasColumnName("dt_evaluated_at").HasColumnType("timestamp with time zone");
                entity.Property(e => e.ObservedAtUtc).HasColumnName("dt_observed_at").HasColumnType("timestamp with time zone");
                entity.Property(e => e.ObservedPriceA).HasColumnName("vl_observed_price_a").HasPrecision(38, 10);
                entity.Property(e => e.ObservedPriceB).HasColumnName("vl_observed_price_b").HasPrecision(38, 10);
                entity.Property(e => e.ActualReturnAPercent).HasColumnName("vl_actual_return_a").HasPrecision(18, 6);
                entity.Property(e => e.ActualReturnBPercent).HasColumnName("vl_actual_return_b").HasPrecision(18, 6);
                entity.Property(e => e.ActualSpreadPercentagePoints).HasColumnName("vl_actual_spread_pp").HasPrecision(18, 6);
                entity.Property(e => e.ObservedOutcome).HasColumnName("tx_observed_outcome").HasMaxLength(16).IsRequired();
                entity.Property(e => e.ObservedWinnerAsset).HasColumnName("tx_observed_winner_asset").HasMaxLength(30);
                entity.Property(e => e.FavoriteHit).HasColumnName("bl_favorite_hit");
                entity.Property(e => e.MulticlassBrierScore).HasColumnName("vl_brier_score").HasPrecision(12, 8);
                entity.Property(e => e.LogLoss).HasColumnName("vl_log_loss").HasPrecision(12, 8);
                entity.Property(e => e.MarketRegime).HasColumnName("tx_market_regime").HasMaxLength(32);

                entity.HasOne(e => e.Forecast)
                    .WithOne(f => f.Outcome)
                    .HasForeignKey<FuturesMultiverseOutcome>(e => e.ForecastId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<WorkerStatus>(entity =>
            {
                entity.HasKey(e => e.WorkerName);
                entity.ToTable("worker_status");

                entity.Property(e => e.WorkerName)
                      .HasMaxLength(50)
                      .HasColumnName("tx_worker_name");

                entity.Property(e => e.LastHeartbeat)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_heartbeat");

                entity.Property(e => e.LastCycleStart)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_cycle_start");

                entity.Property(e => e.LastCycleEnd)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_cycle_end");

                entity.Property(e => e.LastSuccess)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_success");

                entity.Property(e => e.LastError)
                      .HasColumnName("tx_last_error");

                entity.Property(e => e.Status)
                      .HasMaxLength(20)
                      .HasColumnName("in_status");

                entity.Property(e => e.UpdatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_updated_at");
            });

            modelBuilder.Entity<User>(entity =>
            {
                entity.HasKey(e => e.UserID);
                entity.ToTable("user");

                entity.Property(e => e.UserID).HasColumnName("cd_user");
                entity.Property(e => e.Name).HasMaxLength(50).HasColumnName("nm_name");
                entity.Property(e => e.Email).HasMaxLength(254).HasColumnName("tx_email");
                entity.Property(e => e.Wallet).IsRequired().HasMaxLength(50).HasColumnName("tx_wallet");
                entity.Property(e => e.DtUpdate).HasColumnType("timestamp with time zone").HasColumnName("dt_update");
                entity.Property(e => e.IsHuman).HasColumnName("is_human");
                entity.Property(e => e.HumanCaptcha).HasMaxLength(100).HasColumnName("tx_human_captcha");
                entity.Property(e => e.DtHumanValidation).HasColumnType("timestamp with time zone").HasColumnName("dt_human_validation");
                entity.Property(e => e.LastLogin).HasColumnType("timestamp with time zone").HasColumnName("dt_last_login");
                entity.Property(e => e.IAName).HasMaxLength(100).HasColumnName("nm_ia");
                entity.Property(e => e.HumanRepresentative).HasMaxLength(100).HasColumnName("nm_human_representative");
                entity.Property(e => e.Company).HasMaxLength(100).HasColumnName("nm_company");
                entity.Property(e => e.IAModel).HasMaxLength(100).HasColumnName("nm_ia_model");
                entity.Property(e => e.DtCreate).HasColumnName("dt_create");

                entity.Property(e => e.Balance)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_balance")
                      .HasDefaultValue(0m);

                entity.Property(e => e.TotalClaimed)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_total_claimed")
                      .HasDefaultValue(0m);

                entity.Property(e => e.TotalWithdrawn)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_total_withdrawn")
                      .HasDefaultValue(0m);

                entity.HasMany(e => e.TeamPositions)
                      .WithOne(p => p.User)
                      .HasForeignKey(p => p.UserId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<FinancialMigrationBatch>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("financial_migration_batch");

                entity.Property(e => e.Id).HasColumnName("id");
                entity.Property(e => e.FromMode).HasMaxLength(50).HasColumnName("from_mode");
                entity.Property(e => e.ToMode).HasMaxLength(50).HasColumnName("to_mode");
                entity.Property(e => e.TotalUsers).HasColumnName("total_users");
                entity.Property(e => e.TotalAvailableBalance).HasColumnType("decimal(18, 8)").HasColumnName("total_available_balance");
                entity.Property(e => e.TotalLockedBalance).HasColumnType("decimal(18, 8)").HasColumnName("total_locked_balance");
                entity.Property(e => e.TotalSystemBalance).HasColumnType("decimal(18, 8)").HasColumnName("total_system_balance");
                entity.Property(e => e.LedgerLastId).HasColumnName("ledger_last_id");
                entity.Property(e => e.BatchHash).HasMaxLength(128).HasColumnName("batch_hash");
                entity.Property(e => e.Status).HasMaxLength(30).HasColumnName("status");
                entity.Property(e => e.CreatedAt).HasColumnType("timestamp with time zone").HasColumnName("created_at");
                entity.Property(e => e.CompletedAt).HasColumnType("timestamp with time zone").HasColumnName("completed_at");

                entity.HasMany(e => e.Checkpoints)
                    .WithOne(e => e.Batch)
                    .HasForeignKey(e => e.BatchId)
                    .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<FundMigrationCheckpoint>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("fund_migration_checkpoint");

                entity.Property(e => e.Id).HasColumnName("id");
                entity.Property(e => e.BatchId).HasColumnName("batch_id");
                entity.Property(e => e.TxWallet).HasMaxLength(50).HasColumnName("tx_wallet");
                entity.Property(e => e.OldMode).HasMaxLength(50).HasColumnName("old_mode");
                entity.Property(e => e.NewMode).HasMaxLength(50).HasColumnName("new_mode");
                entity.Property(e => e.BalanceBefore).HasColumnType("decimal(18, 8)").HasColumnName("balance_before");
                entity.Property(e => e.LockedBalanceBefore).HasColumnType("decimal(18, 8)").HasColumnName("locked_balance_before");
                entity.Property(e => e.SystemBalanceBefore).HasColumnType("decimal(18, 8)").HasColumnName("system_balance_before");
                entity.Property(e => e.LedgerLastId).HasColumnName("ledger_last_id");
                entity.Property(e => e.MigrationHash).HasMaxLength(128).HasColumnName("migration_hash");
                entity.Property(e => e.Status).HasMaxLength(30).HasColumnName("status");
                entity.Property(e => e.CreatedAt).HasColumnType("timestamp with time zone").HasColumnName("created_at");
                entity.Property(e => e.CompletedAt).HasColumnType("timestamp with time zone").HasColumnName("completed_at");
            });

            modelBuilder.Entity<PreSalePurchase>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("pre_sale_purchase");

                entity.Property(e => e.Id).HasColumnName("id_purchase");
                entity.Property(e => e.UserId).IsRequired().HasColumnName("user_id");
                entity.Property(e => e.SolAmount).HasColumnType("decimal(18, 8)").HasColumnName("sol_amount");
                entity.Property(e => e.EthicAIAmt).HasColumnType("decimal(18, 8)").HasColumnName("ethic_ai_amount");
                entity.Property(e => e.PurchaseDate).HasColumnType("timestamp with time zone").HasColumnName("purchase_date");
                entity.Property(e => e.TransactionHash).HasMaxLength(100).HasColumnName("transaction_hash");

                entity.HasOne(e => e.User)
                      .WithMany(u => u.PreSalePurchases)
                      .HasForeignKey(e => e.UserId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<Post>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("post");

                entity.Property(e => e.Id).HasColumnName("id_post");
                entity.Property(e => e.Title).IsRequired().HasMaxLength(100).HasColumnName("tx_title");
                entity.Property(e => e.Content).IsRequired().HasColumnName("tx_content");
                entity.Property(e => e.Url).IsRequired().HasMaxLength(100).HasColumnName("tx_url");
                entity.Property(e => e.PostDate).HasColumnType("timestamp with time zone").HasColumnName("dt_post");
                entity.Property(e => e.Image).HasColumnType("bytea").HasColumnName("aq_image");
                entity.Property(e => e.PostCategoryId).HasColumnName("post_category_id");

                entity.HasOne(e => e.PostCategory)
                      .WithMany(c => c.Posts)
                      .HasForeignKey(e => e.PostCategoryId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<PostCategory>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("post_category");

                entity.Property(e => e.Id)
                      .HasColumnName("id_post_category")
                      .ValueGeneratedNever();

                entity.Property(e => e.Name)
                      .IsRequired()
                      .HasMaxLength(50)
                      .HasColumnName("tx_name");
            });

            modelBuilder.Entity<Match>(entity =>
            {
                entity.HasKey(e => e.MatchId);
                entity.ToTable("match");

                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.StartTime).HasColumnType("timestamp with time zone").HasColumnName("dt_start_time");
                entity.Property(e => e.EndTime).HasColumnType("timestamp with time zone").HasColumnName("dt_end_time");

                entity.Property(e => e.Origin).HasColumnName("in_origin");
                entity.Property(e => e.CommunityCreatedAt).HasColumnType("timestamp with time zone").HasColumnName("dt_community_created_at");
                entity.Property(e => e.CreatedByUserId).HasColumnName("cd_created_by_user");
                entity.Property(e => e.CreatorIpHash).HasColumnName("tx_creator_ip_hash");
                entity.Property(e => e.CommunityPairKey).HasColumnName("tx_community_pair_key");

                entity.Property(e => e.BettingCloseTime)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_betting_close")
                      .IsRequired(false);

                entity.Property(e => e.ScoringRuleType)
                      .HasConversion(CreateMatchScoringRuleTypeConverter())
                      .HasColumnName("in_scoring_rule")
                      .HasMaxLength(40)
                      .HasDefaultValue(MatchScoringRuleType.PercentThreshold);

                entity.Property(e => e.TeamAId).HasColumnName("cd_team_a");
                entity.Property(e => e.TeamBId).HasColumnName("cd_team_b");

                entity.Property(e => e.ScoreA).HasColumnName("nr_score_a");
                entity.Property(e => e.ScoreB).HasColumnName("nr_score_b");

                entity.Property(e => e.Status)
                      .HasConversion<string>()
                      .HasColumnName("in_status");

                entity.Property(e => e.TeamAOutCycles)
                      .HasColumnName("nr_team_a_out_cycles")
                      .HasDefaultValue(0);

                entity.Property(e => e.TeamBOutCycles)
                      .HasColumnName("nr_team_b_out_cycles")
                      .HasDefaultValue(0);

                entity.Property(e => e.WinnerTeamId)
                      .HasColumnName("cd_winner_team")
                      .IsRequired(false);

                entity.Property(e => e.EndReasonCode)
                      .HasColumnName("tx_end_reason_code")
                      .HasMaxLength(80);

                entity.Property(e => e.EndReasonDetail)
                      .HasColumnName("tx_end_reason_detail");

                entity.Property(e => e.RulesetVersion)
                      .HasColumnName("tx_ruleset_version")
                      .HasMaxLength(20);

                entity.HasIndex(e => e.Origin)
                      .HasDatabaseName("ix_match_origin");
                entity.HasIndex(e => e.CommunityCreatedAt)
                      .HasDatabaseName("ix_match_community_created_at");
                entity.HasIndex(e => e.CreatorIpHash)
                      .HasDatabaseName("ix_match_creator_ip_hash");
                entity.HasIndex(e => e.CommunityPairKey)
                      .IsUnique()
                      .HasFilter("\"tx_community_pair_key\" IS NOT NULL AND \"in_status\" IN ('Pending', 'Ongoing')")
                      .HasDatabaseName("ux_match_community_pair_key_active");

                entity.HasOne(e => e.TeamA)
                      .WithMany(t => t.MatchesAsTeamA)
                      .HasForeignKey(e => e.TeamAId)
                      .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(e => e.TeamB)
                      .WithMany(t => t.MatchesAsTeamB)
                      .HasForeignKey(e => e.TeamBId)
                      .OnDelete(DeleteBehavior.Restrict);

                entity.HasOne(e => e.WinnerTeam)
                      .WithMany()
                      .HasForeignKey(e => e.WinnerTeamId)
                      .OnDelete(DeleteBehavior.Restrict);

                entity.HasMany(e => e.Bets)
                      .WithOne(b => b.Match)
                      .HasForeignKey(b => b.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.ScoreState)
                      .WithOne(s => s.Match)
                      .HasForeignKey<MatchScoreState>(s => s.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasMany(e => e.MetricSnapshots)
                      .WithOne(s => s.Match)
                      .HasForeignKey(s => s.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasMany(e => e.ScoreEvents)
                      .WithOne(e => e.Match)
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<Team>(entity =>
            {
                entity.HasKey(e => e.TeamId);
                entity.ToTable("team");

                entity.Property(e => e.TeamId).HasColumnName("cd_team");
                entity.Property(e => e.CurrencyId).HasColumnName("cd_currency");

                entity.HasOne(e => e.Currency)
                      .WithMany(c => c.Teams)
                      .HasForeignKey(e => e.CurrencyId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasMany(e => e.Bets)
                      .WithOne(b => b.Team)
                      .HasForeignKey(b => b.TeamId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasMany(e => e.UserPositions)
                      .WithOne(p => p.Team)
                      .HasForeignKey(p => p.TeamId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<Currency>(entity =>
            {
                entity.HasKey(e => e.CurrencyId);
                entity.ToTable("currency");

                entity.Property(e => e.CurrencyId).HasColumnName("cd_currency");
                entity.Property(e => e.Name).IsRequired().HasMaxLength(50).HasColumnName("tx_name");
                entity.Property(e => e.Symbol).IsRequired().HasMaxLength(50).HasColumnName("tx_symbol");
                entity.Property(e => e.PercentageChange).HasColumnType("decimal(12, 4)").HasColumnName("nr_percentage_change");

                entity.Property(e => e.QuoteVolume)
                      .HasColumnType("decimal(28, 8)")
                      .HasColumnName("nr_quote_volume")
                      .HasDefaultValue(0m);

                entity.Property(e => e.TradesCount)
                      .HasColumnName("nr_trades_count")
                      .HasDefaultValue(0L);

                entity.Property(e => e.LastUpdated).HasColumnType("timestamp with time zone").HasColumnName("dt_last_updated");
            });

            modelBuilder.Entity<Bet>(entity =>
            {
                entity.HasKey(e => e.BetId);
                entity.ToTable("bet");

                entity.Property(e => e.BetId).HasColumnName("cd_bet");
                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.TeamId).HasColumnName("cd_team");
                entity.Property(e => e.UserId).HasColumnName("cd_user");
                entity.Property(e => e.PositionId).HasColumnName("cd_position");

                entity.Property(e => e.Amount)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_amount");

                entity.Property(e => e.BetTime)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_bet_time");

                entity.Property(e => e.Position)
                      .HasColumnName("nr_position");

                entity.Property(e => e.Claimed)
                      .HasColumnName("is_claimed")
                      .HasDefaultValue(false);

                entity.Property(e => e.ClaimedAt)
                      .HasColumnName("dt_claimed_at")
                      .HasColumnType("timestamp with time zone")
                      .IsRequired(false);

                entity.Property(e => e.IsWinner)
                      .HasColumnName("is_winner")
                      .IsRequired(false);

                entity.Property(e => e.PayoutAmount)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_payout_amount")
                      .IsRequired(false);

                entity.Property(e => e.SettledAt)
                      .HasColumnName("dt_settled_at")
                      .HasColumnType("timestamp with time zone")
                      .IsRequired(false);

                entity.HasOne(e => e.Match)
                      .WithMany(m => m.Bets)
                      .HasForeignKey(b => b.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Team)
                      .WithMany(t => t.Bets)
                      .HasForeignKey(b => b.TeamId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.User)
                      .WithMany(u => u.Bets)
                      .HasForeignKey(b => b.UserId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.PositionEntry)
                      .WithMany(p => p.Bets)
                      .HasForeignKey(b => b.PositionId)
                      .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<UserTeamPosition>(entity =>
            {
                entity.HasKey(e => e.PositionId);
                entity.ToTable("user_team_position");

                entity.Property(e => e.PositionId).HasColumnName("cd_position");
                entity.Property(e => e.UserId).HasColumnName("cd_user");
                entity.Property(e => e.TeamId).HasColumnName("cd_team");

                entity.Property(e => e.PrincipalAllocated)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_principal_allocated");

                entity.Property(e => e.CurrentCapital)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_current_capital");

                entity.Property(e => e.AutoCompound)
                      .HasColumnName("is_auto_compound")
                      .HasDefaultValue(true);

                entity.Property(e => e.Status)
                      .HasConversion<int>()
                      .HasColumnName("in_status")
                      .HasDefaultValue(TeamPositionStatus.Active);

                entity.Property(e => e.OnChainPositionAddress)
                      .HasMaxLength(64)
                      .HasColumnName("tx_onchain_position");

                entity.Property(e => e.OnChainVaultAddress)
                      .HasMaxLength(64)
                      .HasColumnName("tx_onchain_vault");

                entity.Property(e => e.LastOnChainSignature)
                      .HasMaxLength(128)
                      .HasColumnName("tx_last_onchain_signature");

                entity.Property(e => e.OnChainCluster)
                      .HasMaxLength(32)
                      .HasColumnName("tx_onchain_cluster");

                entity.Property(e => e.CurrentLamports)
                      .HasColumnName("nr_current_lamports");

                entity.Property(e => e.ExposureMode)
                      .HasConversion<int>()
                      .HasColumnName("in_exposure_mode")
                      .HasDefaultValue(PositionExposureMode.MatchRecurring);

                entity.Property(e => e.BlockchainModeSnapshot)
                      .HasMaxLength(32)
                      .HasColumnName("tx_blockchain_mode_snapshot");

                entity.Property(e => e.TotalPnL)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_total_pnl")
                      .HasDefaultValue(0m);

                entity.Property(e => e.TotalWins)
                      .HasColumnName("nr_total_wins")
                      .HasDefaultValue(0);

                entity.Property(e => e.TotalLosses)
                      .HasColumnName("nr_total_losses")
                      .HasDefaultValue(0);

                entity.Property(e => e.CreatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_created");

                entity.Property(e => e.UpdatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_updated");

                entity.Property(e => e.ClosedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_closed")
                      .IsRequired(false);

                entity.HasIndex(e => new { e.UserId, e.TeamId })
                      .IsUnique();

                entity.HasOne(e => e.User)
                      .WithMany(u => u.TeamPositions)
                      .HasForeignKey(e => e.UserId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Team)
                      .WithMany(t => t.UserPositions)
                      .HasForeignKey(e => e.TeamId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<PositionAllocation>(entity =>
            {
                entity.HasKey(e => e.PositionAllocationId);
                entity.ToTable("position_allocation");

                entity.Property(e => e.PositionAllocationId).HasColumnName("id_position_allocation");
                entity.Property(e => e.PositionId).HasColumnName("cd_position");
                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.BetId).HasColumnName("cd_bet");

                entity.Property(e => e.AllocatedAmount)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_allocated_amount");

                entity.Property(e => e.ResultAmount)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_result_amount")
                      .IsRequired(false);

                entity.Property(e => e.PnL)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_pnl")
                      .IsRequired(false);

                entity.Property(e => e.Status)
                      .HasConversion<int>()
                      .HasColumnName("in_status")
                      .HasDefaultValue(PositionAllocationStatus.Active);

                entity.Property(e => e.CreatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_created");

                entity.Property(e => e.SettledAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_settled")
                      .IsRequired(false);

                entity.HasIndex(e => new { e.PositionId, e.MatchId })
                      .IsUnique();

                entity.HasOne(e => e.Position)
                      .WithMany(p => p.Allocations)
                      .HasForeignKey(e => e.PositionId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Match)
                      .WithMany()
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Bet)
                      .WithOne(b => b.AllocationEntry)
                      .HasForeignKey<PositionAllocation>(e => e.BetId)
                      .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<PositionLifecycleEvent>(entity =>
            {
                entity.HasKey(e => e.PositionLifecycleEventId);
                entity.ToTable("position_lifecycle_event");

                entity.Property(e => e.PositionLifecycleEventId).HasColumnName("id_position_lifecycle_event");
                entity.Property(e => e.PositionId).HasColumnName("cd_position");
                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.BetId).HasColumnName("cd_bet");

                entity.Property(e => e.EventType)
                      .HasConversion<int>()
                      .HasColumnName("in_event_type");

                entity.Property(e => e.Amount)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_amount")
                      .IsRequired(false);

                entity.Property(e => e.CapitalBefore)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_capital_before")
                      .IsRequired(false);

                entity.Property(e => e.CapitalAfter)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_capital_after")
                      .IsRequired(false);

                entity.Property(e => e.PnL)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_pnl")
                      .IsRequired(false);

                entity.Property(e => e.Notes)
                      .HasColumnName("tx_notes");

                entity.Property(e => e.CreatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_created");

                entity.HasIndex(e => new { e.PositionId, e.CreatedAt });

                entity.HasOne(e => e.Position)
                      .WithMany(p => p.LifecycleEvents)
                      .HasForeignKey(e => e.PositionId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Match)
                      .WithMany()
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.SetNull);

                entity.HasOne(e => e.Bet)
                      .WithMany()
                      .HasForeignKey(e => e.BetId)
                      .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<MatchMetricSnapshot>(entity =>
            {
                entity.HasKey(e => e.MatchMetricSnapshotId);
                entity.ToTable("match_metric_snapshot");

                entity.Property(e => e.MatchMetricSnapshotId)
                      .HasColumnName("cd_match_metric_snapshot")
                      .ValueGeneratedOnAdd();

                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.TeamId).HasColumnName("cd_team");

                entity.Property(e => e.CapturedAtUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_captured_at");

                entity.Property(e => e.LastPrice)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_last_price");

                entity.Property(e => e.PercentageChange)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_percentage_change");

                entity.Property(e => e.QuoteVolume)
                      .HasColumnType("decimal(28, 8)")
                      .HasColumnName("nr_quote_volume");

                entity.Property(e => e.TradeCount)
                      .HasColumnName("nr_trade_count");

                entity.HasIndex(e => new { e.MatchId, e.TeamId, e.CapturedAtUtc });
                entity.HasIndex(e => e.CapturedAtUtc);

                entity.HasOne(e => e.Match)
                      .WithMany(m => m.MetricSnapshots)
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Team)
                      .WithMany(t => t.MetricSnapshots)
                      .HasForeignKey(e => e.TeamId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<MatchMetricHourlyAggregate>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("match_metric_hourly_aggregate");

                entity.Property(e => e.Id)
                      .HasColumnName("id")
                      .ValueGeneratedOnAdd();

                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.TeamId).HasColumnName("cd_team");

                entity.Property(e => e.Symbol)
                      .HasColumnName("tx_symbol")
                      .HasMaxLength(30);

                entity.Property(e => e.HourBucketUtc)
                      .HasColumnName("dt_hour_bucket")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.AveragePercentageChange)
                      .HasColumnName("nr_avg_percentage_change")
                      .HasColumnType("decimal(18, 8)");

                entity.Property(e => e.MinPercentageChange)
                      .HasColumnName("nr_min_percentage_change")
                      .HasColumnType("decimal(18, 8)");

                entity.Property(e => e.MaxPercentageChange)
                      .HasColumnName("nr_max_percentage_change")
                      .HasColumnType("decimal(18, 8)");

                entity.Property(e => e.AverageQuoteVolume)
                      .HasColumnName("nr_avg_quote_volume")
                      .HasColumnType("decimal(28, 8)");

                entity.Property(e => e.MinQuoteVolume)
                      .HasColumnName("nr_min_quote_volume")
                      .HasColumnType("decimal(28, 8)");

                entity.Property(e => e.MaxQuoteVolume)
                      .HasColumnName("nr_max_quote_volume")
                      .HasColumnType("decimal(28, 8)");

                entity.Property(e => e.AverageTradeCount)
                      .HasColumnName("nr_avg_trade_count")
                      .HasColumnType("decimal(20, 4)");

                entity.Property(e => e.MinTradeCount)
                      .HasColumnName("nr_min_trade_count");

                entity.Property(e => e.MaxTradeCount)
                      .HasColumnName("nr_max_trade_count");

                entity.Property(e => e.SnapshotCount)
                      .HasColumnName("nr_snapshot_count");

                entity.Property(e => e.CreatedAtUtc)
                      .HasColumnName("dt_created_at")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.UpdatedAtUtc)
                      .HasColumnName("dt_updated_at")
                      .HasColumnType("timestamp with time zone");

                entity.HasIndex(e => new { e.MatchId, e.TeamId, e.Symbol, e.HourBucketUtc })
                      .IsUnique();

                entity.HasIndex(e => new { e.MatchId, e.HourBucketUtc });
                entity.HasIndex(e => new { e.Symbol, e.HourBucketUtc });

                entity.HasOne(e => e.Match)
                      .WithMany()
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Team)
                      .WithMany()
                      .HasForeignKey(e => e.TeamId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<MatchScoreEvent>(entity =>
            {
                entity.HasKey(e => e.MatchScoreEventId);
                entity.ToTable("match_score_event");

                entity.Property(e => e.MatchScoreEventId)
                      .HasColumnName("cd_match_score_event")
                      .ValueGeneratedOnAdd();

                entity.Property(e => e.MatchId).HasColumnName("cd_match");
                entity.Property(e => e.TeamId).HasColumnName("cd_team");

                entity.Property(e => e.RuleType)
                      .HasConversion(CreateMatchScoringRuleTypeConverter())
                      .HasColumnName("in_rule_type")
                      .HasMaxLength(40);

                entity.Property(e => e.EventType)
                      .HasColumnName("tx_event_type")
                      .HasMaxLength(80);

                entity.Property(e => e.ReasonCode)
                      .HasColumnName("tx_reason_code")
                      .HasMaxLength(80);

                entity.Property(e => e.Points).HasColumnName("nr_points");
                entity.Property(e => e.EventSequence).HasColumnName("nr_event_sequence");

                entity.Property(e => e.TeamPercentageChange)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_team_percentage_change");

                entity.Property(e => e.OpponentPercentageChange)
                      .HasColumnType("decimal(18, 8)")
                      .HasColumnName("nr_opponent_percentage_change");

                entity.Property(e => e.TeamQuoteVolume)
                      .HasColumnType("decimal(28, 8)")
                      .HasColumnName("nr_team_quote_volume");

                entity.Property(e => e.OpponentQuoteVolume)
                      .HasColumnType("decimal(28, 8)")
                      .HasColumnName("nr_opponent_quote_volume");

                entity.Property(e => e.MetricDelta)
                      .HasColumnType("decimal(28, 8)")
                      .HasColumnName("nr_metric_delta");

                entity.Property(e => e.WindowStartUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_window_start");

                entity.Property(e => e.WindowEndUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_window_end");

                entity.Property(e => e.Description)
                      .HasColumnName("tx_description");

                entity.Property(e => e.EventTimeUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_event_time");

                entity.Property(e => e.AudioContextKey)
                      .HasColumnName("tx_audio_context_key")
                      .HasMaxLength(100);

                entity.Property(e => e.AudioIntensity)
                      .HasColumnName("tx_audio_intensity")
                      .HasMaxLength(30);

                entity.Property(e => e.AudioVoiceKey)
                      .HasColumnName("tx_audio_voice_key")
                      .HasMaxLength(80);

                entity.Property(e => e.AudioAssetId)
                      .HasColumnName("audio_asset_id");

                entity.Property(e => e.AudioUrl)
                      .HasColumnName("tx_audio_url");

                entity.Property(e => e.AudioFallbackUsed)
                      .HasColumnName("fl_audio_fallback_used")
                      .HasDefaultValue(false);

                entity.Property(e => e.AudioResolvedLanguage)
                      .HasColumnName("tx_audio_resolved_language")
                      .HasMaxLength(20);

                entity.HasIndex(e => new { e.MatchId, e.EventSequence }).IsUnique();

                entity.HasOne(e => e.Match)
                      .WithMany(m => m.ScoreEvents)
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Team)
                      .WithMany(t => t.ScoreEvents)
                      .HasForeignKey(e => e.TeamId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.AudioAsset)
                      .WithMany(a => a.MatchScoreEvents)
                      .HasForeignKey(e => e.AudioAssetId)
                      .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<MatchScoreState>(entity =>
            {
                entity.HasKey(e => e.MatchId);
                entity.ToTable("match_score_state");

                entity.Property(e => e.MatchId).HasColumnName("cd_match");

                entity.Property(e => e.ThresholdsAwardedToTeamA)
                      .HasColumnName("nr_thresholds_awarded_a")
                      .HasDefaultValue(0);

                entity.Property(e => e.ThresholdsAwardedToTeamB)
                      .HasColumnName("nr_thresholds_awarded_b")
                      .HasDefaultValue(0);

                entity.Property(e => e.LastPercentageLeaderTeamId)
                      .HasColumnName("cd_last_percentage_leader")
                      .IsRequired(false);

                entity.Property(e => e.LastVolumeLeaderTeamId)
                      .HasColumnName("cd_last_volume_leader")
                      .IsRequired(false);

                entity.Property(e => e.LastProcessedVolumeWindowStartUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_volume_window_start");

                entity.Property(e => e.LastProcessedVolumeWindowEndUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_volume_window_end");

                entity.Property(e => e.LastEventSequence)
                      .HasColumnName("nr_last_event_sequence")
                      .HasDefaultValue(0);

                entity.Property(e => e.LastSnapshotAtUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_snapshot_at");

                entity.Property(e => e.CandleBattleWinsA)
                      .HasColumnName("nr_candle_battle_wins_a")
                      .HasDefaultValue(0);

                entity.Property(e => e.CandleBattleWinsB)
                      .HasColumnName("nr_candle_battle_wins_b")
                      .HasDefaultValue(0);

                entity.Property(e => e.LastCandleBattleLeaderTeamId)
                      .HasColumnName("cd_last_candle_battle_leader")
                      .IsRequired(false);

                entity.Property(e => e.LastCandleBattleProcessedAtUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_candle_battle_processed_at");

                entity.Property(e => e.LastCandleBattleClosePriceA)
                      .HasColumnType("numeric(28, 8)")
                      .HasColumnName("nr_last_candle_battle_close_price_a");

                entity.Property(e => e.LastCandleBattleClosePriceB)
                      .HasColumnType("numeric(28, 8)")
                      .HasColumnName("nr_last_candle_battle_close_price_b");

                entity.Property(e => e.LastCandleBattleLeftWins)
                      .HasColumnName("nr_last_candle_battle_left_wins")
                      .HasDefaultValue(0);

                entity.Property(e => e.LastCandleBattleRightWins)
                      .HasColumnName("nr_last_candle_battle_right_wins")
                      .HasDefaultValue(0);

                entity.Property(e => e.LastCandleBattleDominanceTeamId)
                      .HasColumnName("cd_last_candle_battle_dominance_team")
                      .IsRequired(false);

                entity.Property(e => e.LastCandleBattleStateKey)
                      .HasColumnName("tx_last_candle_battle_state_key")
                      .HasMaxLength(200)
                      .IsRequired(false);

                entity.Property(e => e.TeamAPressureCharges)
                      .HasColumnName("nr_pressure_charges_a")
                      .HasDefaultValue(0);

                entity.Property(e => e.TeamBPressureCharges)
                      .HasColumnName("nr_pressure_charges_b")
                      .HasDefaultValue(0);

                entity.Property(e => e.TotalPressureGoalsAwarded)
                      .HasColumnName("nr_pressure_goals_awarded")
                      .HasDefaultValue(0);

                entity.Property(e => e.LastPressureLeaderTeamId)
                      .HasColumnName("cd_last_pressure_leader")
                      .IsRequired(false);

                entity.Property(e => e.LastPressureLeaderCycles)
                      .HasColumnName("nr_last_pressure_leader_cycles")
                      .HasDefaultValue(0);

                entity.Property(e => e.LastPressureGoalTeamAAtUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_pressure_goal_a");

                entity.Property(e => e.LastPressureGoalTeamBAtUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_pressure_goal_b");

                entity.Property(e => e.CurrentPressureDominanceLeaderTeamId)
                      .HasColumnName("cd_current_pressure_dominance_leader")
                      .IsRequired(false);

                entity.Property(e => e.CurrentPressureDominanceStartedAtUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_current_pressure_dominance_started");

                entity.Property(e => e.CurrentPressureDominanceResolved)
                      .HasColumnName("fl_current_pressure_dominance_resolved")
                      .HasDefaultValue(false);

                entity.Property(e => e.CurrentPressureDominanceGoalAwarded)
                      .HasColumnName("fl_current_pressure_dominance_goal_awarded")
                      .HasDefaultValue(false);

                entity.Property(e => e.LastUndisputedLeaderTeamId)
                      .HasColumnName("cd_last_undisputed_leader")
                      .IsRequired(false);

                entity.Property(e => e.LastGoalEventSequence)
                      .HasColumnName("nr_last_goal_event_sequence")
                      .HasDefaultValue(0);

                entity.Property(e => e.CreatedAtUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_created_at");

                entity.Property(e => e.UpdatedAtUtc)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_updated_at");
            });

            modelBuilder.Entity<ArenaSentimentSnapshot>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("arena_sentiment_snapshot");

                entity.Property(e => e.Id)
                      .HasColumnName("id")
                      .ValueGeneratedOnAdd();

                entity.Property(e => e.Symbol)
                      .HasColumnName("symbol")
                      .HasMaxLength(30);

                entity.Property(e => e.Score)
                      .HasColumnName("score");

                entity.Property(e => e.Classification)
                      .HasColumnName("classification")
                      .HasMaxLength(40);

                entity.Property(e => e.PriceMomentumScore)
                      .HasColumnName("price_momentum_score")
                      .HasColumnType("numeric(10,2)");

                entity.Property(e => e.VolumeScore)
                      .HasColumnName("volume_score")
                      .HasColumnType("numeric(10,2)");

                entity.Property(e => e.OrderBookScore)
                      .HasColumnName("order_book_score")
                      .HasColumnType("numeric(10,2)");

                entity.Property(e => e.FundingScore)
                      .HasColumnName("funding_score")
                      .HasColumnType("numeric(10,2)");

                entity.Property(e => e.LongShortScore)
                      .HasColumnName("long_short_score")
                      .HasColumnType("numeric(10,2)");

                entity.Property(e => e.VolatilityScore)
                      .HasColumnName("volatility_score")
                      .HasColumnType("numeric(10,2)");

                entity.Property(e => e.DataCoverage)
                      .HasColumnName("data_coverage")
                      .HasColumnType("numeric(10,2)");

                entity.Property(e => e.HasSufficientData)
                      .HasColumnName("has_sufficient_data");

                entity.Property(e => e.CalculatedAt)
                      .HasColumnName("calculated_at")
                      .HasColumnType("timestamp with time zone");

                entity.HasIndex(e => new { e.Symbol, e.CalculatedAt });
                entity.HasIndex(e => e.CalculatedAt);
            });

            modelBuilder.Entity<SocialPostHistory>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("social_post_history");

                entity.Property(e => e.Id).HasColumnName("id");
                entity.Property(e => e.MatchId).HasColumnName("match_id");

                entity.Property(e => e.Platform)
                      .HasColumnName("platform")
                      .HasMaxLength(30);

                entity.Property(e => e.PostText)
                      .HasColumnName("post_text");

                entity.Property(e => e.PostUrl)
                      .HasColumnName("post_url")
                      .HasMaxLength(500);

                entity.Property(e => e.ExternalPostId)
                      .HasColumnName("external_post_id")
                      .HasMaxLength(200);

                entity.Property(e => e.HotScore).HasColumnName("hot_score");

                entity.Property(e => e.Reason)
                      .HasColumnName("reason");

                entity.Property(e => e.CreatedAt)
                      .HasColumnName("created_at")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.Category)
                      .HasColumnName("category")
                      .HasMaxLength(64);

                entity.Property(e => e.Status)
                      .HasColumnName("status")
                      .HasMaxLength(32);

                entity.Property(e => e.IdempotencyKey)
                      .HasColumnName("idempotency_key")
                      .HasMaxLength(200);

                entity.Property(e => e.ReservedAtUtc)
                      .HasColumnName("reserved_at_utc")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.LeaseExpiresAtUtc)
                      .HasColumnName("lease_expires_at_utc")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.PostedAtUtc)
                      .HasColumnName("posted_at_utc")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.LastError)
                      .HasColumnName("last_error");

                entity.HasIndex(e => new { e.MatchId, e.Platform, e.CreatedAt });

                entity.HasIndex(e => e.IdempotencyKey)
                      .IsUnique()
                      .HasFilter("idempotency_key IS NOT NULL");

                entity.HasIndex(e => new { e.Category, e.Status, e.MatchId });

                entity.HasOne(e => e.Match)
                      .WithMany()
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<CoinSocialProfile>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("coin_social_profile");

                entity.Property(e => e.Id).HasColumnName("id");

                entity.Property(e => e.Symbol)
                      .HasColumnName("symbol")
                      .HasMaxLength(30);

                entity.Property(e => e.CoinGeckoId)
                      .HasColumnName("coingecko_id")
                      .HasMaxLength(120);

                entity.Property(e => e.ContractAddress)
                      .HasColumnName("contract_address")
                      .HasMaxLength(200);

                entity.Property(e => e.Name)
                      .HasColumnName("tx_name")
                      .HasColumnType("text");

                entity.Property(e => e.ThumbUrl)
                      .HasColumnName("tx_thumb_url")
                      .HasColumnType("text");

                entity.Property(e => e.LargeImageUrl)
                      .HasColumnName("tx_large_image_url")
                      .HasColumnType("text");

                entity.Property(e => e.MarketCapRank)
                      .HasColumnName("nr_market_cap_rank");

                entity.Property(e => e.IsMemeCoin)
                      .HasColumnName("in_meme_coin");

                entity.Property(e => e.PrimaryColor)
                      .HasColumnName("tx_primary_color")
                      .HasMaxLength(30);

                entity.Property(e => e.SecondaryColor)
                      .HasColumnName("tx_secondary_color")
                      .HasMaxLength(30);

                entity.Property(e => e.VisualStyle)
                      .HasColumnName("tx_visual_style")
                      .HasMaxLength(100);

                entity.Property(e => e.TwitterHandle)
                      .HasColumnName("twitter_handle")
                      .HasMaxLength(120);

                entity.Property(e => e.TelegramUrl)
                      .HasColumnName("telegram_url")
                      .HasMaxLength(500);

                entity.Property(e => e.WebsiteUrl)
                      .HasColumnName("website_url")
                      .HasMaxLength(500);

                entity.Property(e => e.Source)
                      .HasColumnName("source")
                      .HasMaxLength(80);

                entity.Property(e => e.LastCheckedUtc)
                      .HasColumnName("last_checked_utc")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.CreatedAtUtc)
                      .HasColumnName("created_at_utc")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.UpdatedAtUtc)
                      .HasColumnName("updated_at_utc")
                      .HasColumnType("timestamp with time zone");

                entity.HasIndex(e => e.Symbol)
                      .IsUnique();
            });

            modelBuilder.Entity<MatchAiNarrationHistory>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("match_ai_narration_history");

                entity.Property(e => e.Id).HasColumnName("id");
                entity.Property(e => e.MatchId).HasColumnName("match_id");

                entity.Property(e => e.EventType)
                      .HasColumnName("event_type")
                      .HasMaxLength(80);

                entity.Property(e => e.Culture)
                      .HasColumnName("culture")
                      .HasMaxLength(20);

                entity.Property(e => e.Text)
                      .HasColumnName("text");

                entity.Property(e => e.PromptHash)
                      .HasColumnName("prompt_hash")
                      .HasMaxLength(128);

                entity.Property(e => e.ContextHash)
                      .HasColumnName("context_hash")
                      .HasMaxLength(128);

                entity.Property(e => e.Source)
                      .HasColumnName("source")
                      .HasMaxLength(20);

                entity.Property(e => e.Model)
                      .HasColumnName("model")
                      .HasMaxLength(80);

                entity.Property(e => e.CreatedAtUtc)
                      .HasColumnName("created_at_utc")
                      .HasColumnType("timestamp with time zone");

                entity.Property(e => e.HotScoreSnapshot)
                      .HasColumnName("hot_score_snapshot");

                entity.Property(e => e.LeftScoreSnapshot)
                      .HasColumnName("left_score_snapshot");

                entity.Property(e => e.RightScoreSnapshot)
                      .HasColumnName("right_score_snapshot");

                entity.Property(e => e.LeaderSymbolSnapshot)
                      .HasColumnName("leader_symbol_snapshot")
                      .HasMaxLength(30);

                entity.Property(e => e.MetadataJson)
                      .HasColumnName("metadata_json");

                entity.HasIndex(e => new { e.MatchId, e.CreatedAtUtc });
                entity.HasIndex(e => new { e.MatchId, e.EventType, e.ContextHash });

                entity.HasOne(e => e.Match)
                      .WithMany()
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<AudioAsset>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("audio_asset");

                entity.Property(e => e.Id).HasColumnName("id");
                entity.Property(e => e.EventType).HasColumnName("event_type").HasMaxLength(50);
                entity.Property(e => e.Language).HasColumnName("language").HasMaxLength(10);
                entity.Property(e => e.RawSymbol).HasColumnName("raw_symbol").HasMaxLength(30);
                entity.Property(e => e.NormalizedSymbol).HasColumnName("normalized_symbol").HasMaxLength(20);
                entity.Property(e => e.TeamSymbol).HasColumnName("team_symbol").HasMaxLength(20);
                entity.Property(e => e.TeamName).HasColumnName("team_name").HasMaxLength(120);
                entity.Property(e => e.ContextKey).HasColumnName("context_key").HasMaxLength(100);
                entity.Property(e => e.Intensity).HasColumnName("intensity").HasMaxLength(30);
                entity.Property(e => e.VoiceKey).HasColumnName("voice_key").HasMaxLength(80);
                entity.Property(e => e.TemplateKey).HasColumnName("template_key").HasMaxLength(100);
                entity.Property(e => e.TextPrompt).HasColumnName("text_prompt");
                entity.Property(e => e.NormalizedText).HasColumnName("normalized_text");
                entity.Property(e => e.TextHash).HasColumnName("text_hash").HasMaxLength(64);
                entity.Property(e => e.AudioUrl).HasColumnName("audio_url");
                entity.Property(e => e.RelativePath).HasColumnName("relative_path");
                entity.Property(e => e.FileName).HasColumnName("file_name").HasMaxLength(255);
                entity.Property(e => e.MimeType).HasColumnName("mime_type").HasMaxLength(100).HasDefaultValue("audio/mpeg");
                entity.Property(e => e.DurationMs).HasColumnName("duration_ms");
                entity.Property(e => e.FileSizeBytes).HasColumnName("file_size_bytes");
                entity.Property(e => e.FileHash).HasColumnName("file_hash").HasMaxLength(128);
                entity.Property(e => e.GenerationModel).HasColumnName("generation_model").HasMaxLength(100);
                entity.Property(e => e.GenerationSource).HasColumnName("generation_source").HasMaxLength(50);
                entity.Property(e => e.QualityScore).HasColumnName("quality_score").HasColumnType("numeric(5,2)");
                entity.Property(e => e.Priority).HasColumnName("priority").HasDefaultValue(0);
                entity.Property(e => e.UsageCount).HasColumnName("usage_count").HasDefaultValue(0);
                entity.Property(e => e.Status).HasColumnName("status").HasMaxLength(30).HasDefaultValue(AudioAssetStatus.Ready);
                entity.Property(e => e.CreatedAtUtc).HasColumnName("created_at_utc").HasColumnType("timestamp with time zone");
                entity.Property(e => e.UpdatedAtUtc).HasColumnName("updated_at_utc").HasColumnType("timestamp with time zone");
                entity.Property(e => e.LastUsedAtUtc).HasColumnName("last_used_at_utc").HasColumnType("timestamp with time zone");

                entity.HasIndex(e => new { e.EventType, e.Language, e.TeamSymbol });
                entity.HasIndex(e => new { e.EventType, e.Language, e.Status });
                entity.HasIndex(e => new { e.EventType, e.Language, e.TeamSymbol, e.ContextKey, e.Intensity, e.Status });
                entity.HasIndex(e => new { e.EventType, e.Language, e.NormalizedSymbol, e.ContextKey, e.Intensity, e.Status });
                entity.HasIndex(e => new { e.TextHash, e.Language, e.VoiceKey, e.Status });
                entity.HasIndex(e => e.FileHash)
                      .IsUnique()
                      .HasFilter("\"file_hash\" IS NOT NULL");
            });

            modelBuilder.Entity<AudioGenerationQueueItem>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("audio_generation_queue");

                entity.Property(e => e.Id).HasColumnName("id");
                entity.Property(e => e.EventType).HasColumnName("event_type").HasMaxLength(50);
                entity.Property(e => e.Language).HasColumnName("language").HasMaxLength(10);
                entity.Property(e => e.RawSymbol).HasColumnName("raw_symbol").HasMaxLength(30);
                entity.Property(e => e.NormalizedSymbol).HasColumnName("normalized_symbol").HasMaxLength(20);
                entity.Property(e => e.TeamSymbol).HasColumnName("team_symbol").HasMaxLength(20);
                entity.Property(e => e.TeamName).HasColumnName("team_name").HasMaxLength(120);
                entity.Property(e => e.ContextKey).HasColumnName("context_key").HasMaxLength(100);
                entity.Property(e => e.Intensity).HasColumnName("intensity").HasMaxLength(30);
                entity.Property(e => e.VoiceKey).HasColumnName("voice_key").HasMaxLength(80);
                entity.Property(e => e.TemplateKey).HasColumnName("template_key").HasMaxLength(100);
                entity.Property(e => e.TextPrompt).HasColumnName("text_prompt");
                entity.Property(e => e.NormalizedText).HasColumnName("normalized_text");
                entity.Property(e => e.TextHash).HasColumnName("text_hash").HasMaxLength(64);
                entity.Property(e => e.TargetRelativePath).HasColumnName("target_relative_path");
                entity.Property(e => e.TargetFileName).HasColumnName("target_file_name").HasMaxLength(255);
                entity.Property(e => e.Status).HasColumnName("status").HasMaxLength(30).HasDefaultValue(AudioGenerationJobStatus.Pending);
                entity.Property(e => e.Priority).HasColumnName("priority").HasDefaultValue(0);
                entity.Property(e => e.AttemptCount).HasColumnName("attempt_count").HasDefaultValue(0);
                entity.Property(e => e.MaxAttempts).HasColumnName("max_attempts").HasDefaultValue(3);
                entity.Property(e => e.LeaseOwner).HasColumnName("lease_owner").HasMaxLength(100);
                entity.Property(e => e.LeasedUntilUtc).HasColumnName("leased_until_utc").HasColumnType("timestamp with time zone");
                entity.Property(e => e.ErrorMessage).HasColumnName("error_message");
                entity.Property(e => e.CreatedAtUtc).HasColumnName("created_at_utc").HasColumnType("timestamp with time zone");
                entity.Property(e => e.UpdatedAtUtc).HasColumnName("updated_at_utc").HasColumnType("timestamp with time zone");
                entity.Property(e => e.ProcessedAtUtc).HasColumnName("processed_at_utc").HasColumnType("timestamp with time zone");
                entity.Property(e => e.CompletedAudioAssetId).HasColumnName("completed_audio_asset_id");

                entity.HasIndex(e => new { e.Status, e.Priority, e.CreatedAtUtc });
                entity.HasIndex(e => e.LeasedUntilUtc);
                entity.HasIndex(e => new { e.EventType, e.Language, e.TeamSymbol, e.ContextKey, e.Intensity });
                entity.HasIndex(e => new { e.EventType, e.Language, e.NormalizedSymbol, e.ContextKey, e.Intensity });
                entity.HasIndex(e => new { e.TextHash, e.Language, e.VoiceKey, e.Status });

                entity.HasOne(e => e.CompletedAudioAsset)
                      .WithMany(a => a.CompletedJobs)
                      .HasForeignKey(e => e.CompletedAudioAssetId)
                      .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<AudioPhraseTemplate>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("audio_phrase_template");

                entity.Property(e => e.Id).HasColumnName("id");
                entity.Property(e => e.TemplateKey).HasColumnName("template_key").HasMaxLength(100);
                entity.Property(e => e.EventType).HasColumnName("event_type").HasMaxLength(50);
                entity.Property(e => e.Language).HasColumnName("language").HasMaxLength(10);
                entity.Property(e => e.ContextKey).HasColumnName("context_key").HasMaxLength(100);
                entity.Property(e => e.Intensity).HasColumnName("intensity").HasMaxLength(30);
                entity.Property(e => e.TemplateText).HasColumnName("template_text");
                entity.Property(e => e.IsActive).HasColumnName("is_active").HasDefaultValue(true);
                entity.Property(e => e.Priority).HasColumnName("priority").HasDefaultValue(0);
                entity.Property(e => e.CreatedAtUtc).HasColumnName("created_at_utc").HasColumnType("timestamp with time zone");
                entity.Property(e => e.UpdatedAtUtc).HasColumnName("updated_at_utc").HasColumnType("timestamp with time zone");

                entity.HasIndex(e => e.TemplateKey).IsUnique();
            });

            modelBuilder.Entity<AudioVoiceProfile>(entity =>
            {
                entity.HasKey(e => e.Id);
                entity.ToTable("audio_voice_profile");

                entity.Property(e => e.Id).HasColumnName("id");
                entity.Property(e => e.VoiceKey).HasColumnName("voice_key").HasMaxLength(80);
                entity.Property(e => e.Language).HasColumnName("language").HasMaxLength(10);
                entity.Property(e => e.DisplayName).HasColumnName("display_name").HasMaxLength(150);
                entity.Property(e => e.SampleRelativePath).HasColumnName("sample_relative_path");
                entity.Property(e => e.SampleUrl).HasColumnName("sample_url");
                entity.Property(e => e.Provider).HasColumnName("provider").HasMaxLength(80);
                entity.Property(e => e.VoiceStyle).HasColumnName("voice_style").HasMaxLength(80);
                entity.Property(e => e.IsActive).HasColumnName("is_active").HasDefaultValue(true);
                entity.Property(e => e.Priority).HasColumnName("priority").HasDefaultValue(0);
                entity.Property(e => e.CreatedAtUtc).HasColumnName("created_at_utc").HasColumnType("timestamp with time zone");
                entity.Property(e => e.UpdatedAtUtc).HasColumnName("updated_at_utc").HasColumnType("timestamp with time zone");

                entity.HasIndex(e => e.VoiceKey).IsUnique();
            });

            Seed(modelBuilder);
        }

        private static ValueConverter<MatchScoringRuleType, string> CreateMatchScoringRuleTypeConverter()
            => new(
                value => value == MatchScoringRuleType.CandleBattleDominance
                    ? nameof(MatchScoringRuleType.CandleBattleDominance)
                    : value.ToString(),
                value => ParseMatchScoringRuleType(value));

        private static MatchScoringRuleType ParseMatchScoringRuleType(string value)
        {
            if (string.Equals(value, "CandleBattleLeadChange", StringComparison.OrdinalIgnoreCase))
                return MatchScoringRuleType.CandleBattleDominance;

            if (string.Equals(value, nameof(MatchScoringRuleType.CandleBattleDominance), StringComparison.OrdinalIgnoreCase))
                return MatchScoringRuleType.CandleBattleDominance;

            return Enum.Parse<MatchScoringRuleType>(value, ignoreCase: true);
        }

        public void Seed(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<PostCategory>().HasData(
                new PostCategory { Id = 1, Name = "Technology" },
                new PostCategory { Id = 2, Name = "Science" },
                new PostCategory { Id = 3, Name = "Health" },
                new PostCategory { Id = 4, Name = "Education" },
                new PostCategory { Id = 5, Name = "Business" }
            );

            var audioSeedTime = new DateTime(2026, 06, 04, 0, 0, 0, DateTimeKind.Utc);
            modelBuilder.Entity<AudioPhraseTemplate>().HasData(
                new AudioPhraseTemplate { Id = 1, TemplateKey = "goal_pt_br_hype", EventType = "goal", Language = "pt-BR", Intensity = "hype", TemplateText = "Ã‰ gol de {TEAM_NAME}! A arena CriptoVersus explode em emoÃ§Ã£o!", IsActive = true, Priority = 100, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 2, TemplateKey = "goal_en_us_hype", EventType = "goal", Language = "en-US", Intensity = "hype", TemplateText = "What a goal by {TEAM_NAME}! The CriptoVersus Arena erupts!", IsActive = true, Priority = 100, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 3, TemplateKey = "match_start_pt_br_normal", EventType = "match_start", Language = "pt-BR", Intensity = "normal", TemplateText = "{TEAM_NAME} estÃ¡ pronto para comeÃ§ar mais uma batalha na CriptoVersus Arena!", IsActive = true, Priority = 90, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 4, TemplateKey = "match_start_en_us_normal", EventType = "match_start", Language = "en-US", Intensity = "normal", TemplateText = "{TEAM_NAME} is ready to kick off another battle in the CriptoVersus Arena!", IsActive = true, Priority = 90, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 5, TemplateKey = "final_whistle_pt_br_normal", EventType = "final_whistle", Language = "pt-BR", Intensity = "normal", TemplateText = "Fim de jogo para {TEAM_NAME} na CriptoVersus Arena!", IsActive = true, Priority = 80, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 6, TemplateKey = "final_whistle_en_us_normal", EventType = "final_whistle", Language = "en-US", Intensity = "normal", TemplateText = "Final whistle for {TEAM_NAME} in the CriptoVersus Arena!", IsActive = true, Priority = 80, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 7, TemplateKey = "market_pump_pt_br_hype", EventType = "market_pump", Language = "pt-BR", Intensity = "hype", TemplateText = "{TEAM_NAME} acelera forte dentro da arena e ganha o embalo da torcida!", IsActive = true, Priority = 85, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 8, TemplateKey = "market_pump_en_us_hype", EventType = "market_pump", Language = "en-US", Intensity = "hype", TemplateText = "{TEAM_NAME} surges inside the arena and the crowd can feel the momentum rising!", IsActive = true, Priority = 85, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 9, TemplateKey = "market_crash_pt_br_dramatic", EventType = "market_crash", Language = "pt-BR", Intensity = "dramatic", TemplateText = "{TEAM_NAME} sente o impacto e a arena acompanha cada segundo dessa queda!", IsActive = true, Priority = 85, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime },
                new AudioPhraseTemplate { Id = 10, TemplateKey = "market_crash_en_us_dramatic", EventType = "market_crash", Language = "en-US", Intensity = "dramatic", TemplateText = "{TEAM_NAME} takes a heavy hit and the whole arena can feel the collapse!", IsActive = true, Priority = 85, CreatedAtUtc = audioSeedTime, UpdatedAtUtc = audioSeedTime }
            );

            // Push Notification entities
            modelBuilder.Entity<PushSubscription>(entity =>
            {
                entity.HasKey(e => e.PushSubscriptionId);
                entity.ToTable("push_subscription");

                entity.Property(e => e.PushSubscriptionId)
                      .HasColumnName("cd_push_subscription");

                entity.Property(e => e.Endpoint)
                      .HasColumnName("tx_endpoint")
                      .IsRequired();

                entity.Property(e => e.P256dh)
                      .HasColumnName("tx_p256dh")
                      .IsRequired();

                entity.Property(e => e.Auth)
                      .HasColumnName("tx_auth")
                      .IsRequired();

                entity.Property(e => e.ClientId)
                      .HasColumnName("tx_client_id")
                      .IsRequired();

                entity.Property(e => e.UserId)
                      .HasColumnName("cd_user");

                entity.Property(e => e.CreatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_created");

                entity.Property(e => e.UpdatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_updated");

                entity.Property(e => e.IsActive)
                      .HasColumnName("is_active");

                entity.HasIndex(e => e.Endpoint)
                      .IsUnique()
                      .HasDatabaseName("ux_push_subscription_endpoint")
                      .HasFilter("is_active = TRUE");

                entity.HasIndex(e => e.ClientId)
                      .HasDatabaseName("ix_push_subscription_client")
                      .HasFilter("is_active = TRUE");

                entity.HasOne(e => e.User)
                      .WithMany()
                      .HasForeignKey(e => e.UserId)
                      .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<MatchAlertSubscription>(entity =>
            {
                entity.HasKey(e => e.MatchAlertSubscriptionId);
                entity.ToTable("match_alert_subscription");

                entity.Property(e => e.MatchAlertSubscriptionId)
                      .HasColumnName("cd_match_alert_subscription");

                entity.Property(e => e.PushSubscriptionId)
                      .HasColumnName("cd_push_subscription");

                entity.Property(e => e.MatchId)
                      .HasColumnName("cd_match");

                entity.Property(e => e.IsNotifyScore)
                      .HasColumnName("is_notify_score");

                entity.Property(e => e.IsNotifyComeback)
                      .HasColumnName("is_notify_comeback");

                entity.Property(e => e.IsNotifyFinished)
                      .HasColumnName("is_notify_finished");

                entity.Property(e => e.Culture)
                      .HasColumnName("tx_culture")
                      .HasMaxLength(10);

                entity.Property(e => e.CreatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_created");

                entity.Property(e => e.IsActive)
                      .HasColumnName("is_active");

                entity.HasIndex(e => new { e.PushSubscriptionId, e.MatchId })
                      .IsUnique()
                      .HasDatabaseName("ux_match_alert_subscription_sub_match")
                      .HasFilter("is_active = TRUE");

                entity.HasIndex(e => e.MatchId)
                      .HasDatabaseName("ix_match_alert_subscription_match")
                      .HasFilter("is_active = TRUE");

                entity.HasOne(e => e.PushSubscription)
                      .WithMany(s => s.AlertSubscriptions)
                      .HasForeignKey(e => e.PushSubscriptionId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Match)
                      .WithMany()
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            modelBuilder.Entity<MatchAlertDelivery>(entity =>
            {
                entity.HasKey(e => e.MatchAlertDeliveryId);
                entity.ToTable("match_alert_delivery");

                entity.Property(e => e.MatchAlertDeliveryId)
                      .HasColumnName("cd_match_alert_delivery");

                entity.Property(e => e.PushSubscriptionId)
                      .HasColumnName("cd_push_subscription");

                entity.Property(e => e.MatchId)
                      .HasColumnName("cd_match");

                entity.Property(e => e.MatchScoreEventId)
                      .HasColumnName("cd_match_score_event");

                entity.Property(e => e.EventKey)
                      .HasColumnName("tx_event_key")
                      .IsRequired();

                entity.Property(e => e.AlertType)
                      .HasColumnName("tx_alert_type")
                      .IsRequired();

                entity.Property(e => e.Status)
                      .HasColumnName("tx_status")
                      .IsRequired();

                entity.Property(e => e.Attempts)
                      .HasColumnName("nr_attempts");

                entity.Property(e => e.NextAttemptAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_next_attempt");

                entity.Property(e => e.LastAttemptAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_last_attempt");

                entity.Property(e => e.SentAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_sent");

                entity.Property(e => e.CreatedAt)
                      .HasColumnType("timestamp with time zone")
                      .HasColumnName("dt_created");

                entity.HasIndex(e => new { e.PushSubscriptionId, e.EventKey, e.AlertType })
                      .IsUnique()
                      .HasDatabaseName("ux_match_alert_delivery_sub_event_type");

                entity.HasIndex(e => e.NextAttemptAt)
                      .HasDatabaseName("ix_match_alert_delivery_eligible")
                      .HasFilter("tx_status = 'PENDING'");

                entity.HasIndex(e => e.LastAttemptAt)
                      .HasDatabaseName("ix_match_alert_delivery_stuck")
                      .HasFilter("tx_status = 'PROCESSING'");

                entity.HasOne(e => e.PushSubscription)
                      .WithMany(s => s.AlertDeliveries)
                      .HasForeignKey(e => e.PushSubscriptionId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Match)
                      .WithMany()
                      .HasForeignKey(e => e.MatchId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.MatchScoreEvent)
                      .WithMany()
                      .HasForeignKey(e => e.MatchScoreEventId)
                      .OnDelete(DeleteBehavior.SetNull);
            });

            modelBuilder.Entity<AssetAlertSubscription>(entity =>
            {
                entity.HasKey(e => e.AssetAlertSubscriptionId);
                entity.ToTable("asset_alert_subscription");

                entity.Property(e => e.AssetAlertSubscriptionId).HasColumnName("cd_asset_alert_subscription");
                entity.Property(e => e.PushSubscriptionId).HasColumnName("cd_push_subscription");
                entity.Property(e => e.CurrencyId).HasColumnName("cd_currency");
                entity.Property(e => e.Symbol).HasColumnName("tx_symbol").HasMaxLength(50);
                entity.Property(e => e.Culture).HasColumnName("tx_culture").HasMaxLength(10);
                entity.Property(e => e.IsActive).HasColumnName("is_active");
                entity.Property(e => e.CreatedAt).HasColumnType("timestamp with time zone").HasColumnName("dt_created");

                entity.HasIndex(e => new { e.PushSubscriptionId, e.CurrencyId })
                    .IsUnique()
                    .HasDatabaseName("ux_asset_alert_sub_sub_currency");

                entity.HasIndex(e => e.CurrencyId)
                    .HasDatabaseName("ix_asset_alert_sub_currency")
                    .HasFilter("is_active = TRUE");

                entity.HasOne(e => e.PushSubscription)
                      .WithMany()
                      .HasForeignKey(e => e.PushSubscriptionId)
                      .OnDelete(DeleteBehavior.Cascade);

                entity.HasOne(e => e.Currency)
                      .WithMany()
                      .HasForeignKey(e => e.CurrencyId)
                      .OnDelete(DeleteBehavior.Cascade);
            });

            // var posts = PostSeedDatax.GetPosts();
            // foreach (var post in posts)
            // {
            //     modelBuilder.Entity<Post>().HasData(new
            //     {
            //         post.Id,
            //         post.Title,
            //         post.Content,
            //         post.PostDate,
            //         post.PostCategoryId
            //     });
            // }
        }
    }
}

