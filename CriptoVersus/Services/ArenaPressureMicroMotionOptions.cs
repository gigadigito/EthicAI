namespace CriptoVersus.Web.Services;

/// <summary>
/// Calibration multipliers for Layer-3 procedural micro-movements in Arena Pressure.
/// </summary>
public sealed record ArenaPressureMicroMotionOptions(
    bool Enabled = true,
    double GlobalIntensity = 1.0,
    double Breathing = 1.0,
    double BodySway = 1.0,
    double Tremor = 1.0,
    double TractionImpulses = 1.0,
    double Frequency = 1.0,
    double BodyDeform = 1.0,
    double OpponentReaction = 1.0,
    double RopeTension = 1.0);
