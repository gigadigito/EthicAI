namespace CriptoVersus.Web.Services;

/// <summary>
/// Coordinates per-request ownership of hreflang alternates between MainLayout/LocalizedSeoAlternates
/// and page-level BasicSeoHead (including explicit page alternates and 404/noindex responses).
/// </summary>
public sealed class SeoAlternatesState
{
    public bool SuppressLayoutAlternates { get; private set; }

    public event Action? Changed;

    public void SetSuppressLayoutAlternates(bool suppress)
    {
        if (SuppressLayoutAlternates == suppress)
            return;

        SuppressLayoutAlternates = suppress;
        Changed?.Invoke();
    }
}
