using System.Text.RegularExpressions;

namespace Tokendew.State;

static partial class TitleGuard
{
    const int MaxLength = 90;
    const int MaxRawLength = 300;

    public static string? Clean(string? title)
    {
        if (string.IsNullOrWhiteSpace(title)) return null;
        var clean = Email().Replace(title.Length > MaxRawLength ? title[..MaxRawLength] : title, "…");
        clean = Secret().Replace(clean, "…");
        clean = AbsolutePath().Replace(clean, "…");
        clean = Location().Replace(clean, "…");
        clean = LongSecret().Replace(clean, "…");
        clean = Whitespace().Replace(clean, " ").Trim();
        if (clean.Length > MaxLength) clean = clean[..(char.IsHighSurrogate(clean[MaxLength - 2]) ? MaxLength - 2 : MaxLength - 1)] + "…";
        return clean.Length == 0 ? null : clean;
    }

    [GeneratedRegex(@"[\w.+-]+@[\w-]+(\.[\w-]+)+")]
    private static partial Regex Email();

    [GeneratedRegex(@"\w*(?:pass|pwd|pw|secret|token|key)\w*\s*[=:]\s*\S+|\b(?:A[KS]IA[A-Z0-9]|AIza|eyJ|gh[a-z]_|github_pat_|glpat-|xox[a-z]-|sk-)[\w.-]+", RegexOptions.IgnoreCase)]
    private static partial Regex Secret();

    // Folder names may hold spaces, so a path ends at its file extension or, without one, at the end of the title.
    [GeneratedRegex(@"(?:\b[A-Za-z]:[\\/]|\\\\|(?<![^\s""'(])~?/[^\s/]+/)(?:.*\.[A-Za-z]\w{0,7}\b(?!.*[\\/])|.*)")]
    private static partial Regex AbsolutePath();

    [GeneratedRegex(@"\b[A-Za-z][A-Za-z+.-]*://\S+|(?<!\S)[""'(]?(~|\.{0,2})/[\w.~-]+(/\S*)?|\S*(?:\\|/[^\s/]+/)\S*")]
    private static partial Regex Location();

    [GeneratedRegex(@"\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{28,}\b")]
    private static partial Regex LongSecret();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
