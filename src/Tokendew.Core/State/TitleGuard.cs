using System.Text.RegularExpressions;

namespace Tokendew.State;

static partial class TitleGuard
{
    const int MaxLength = 90;
    const int MaxRawLength = 300;

    public static string? Clean(string? title)
    {
        if (string.IsNullOrWhiteSpace(title)) return null;
        var clean = Secret().Replace(title.Length > MaxRawLength ? title[..MaxRawLength] : title, "…");
        clean = SecretInUrl().Replace(clean, "…");
        clean = LongSecret().Replace(clean, "…");
        clean = Whitespace().Replace(clean, " ").Trim();
        if (clean.Length > MaxLength) clean = clean[..(char.IsHighSurrogate(clean[MaxLength - 2]) ? MaxLength - 2 : MaxLength - 1)] + "…";
        return clean.Length == 0 ? null : clean;
    }

    [GeneratedRegex(@"\w*(?:pass|pwd|pw|secret|token|key)\w*\s*[=:]\s*\S+|\b(?:A[KS]IA[A-Z0-9]|AIza|eyJ|gh[a-z]_|github_pat_|glpat-|xox[a-z]-|sk-)[\w.-]+", RegexOptions.IgnoreCase)]
    private static partial Regex Secret();

    [GeneratedRegex(@"(?<=://)[^\s/@]+(?=@)|(?<=[?&](?:sig|code)=)[^\s&]+", RegexOptions.IgnoreCase)]
    private static partial Regex SecretInUrl();

    // Random text switches between letters and digits often; the long names of files and branches hardly do.
    [GeneratedRegex(@"\b(?=(?:[\w-]*?(?:\d[A-Za-z]|[A-Za-z]\d)){3})[\w-]{28,}\b")]
    private static partial Regex LongSecret();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
