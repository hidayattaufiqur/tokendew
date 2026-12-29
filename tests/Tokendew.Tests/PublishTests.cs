using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;

namespace Tokendew.Tests;

public sealed class PublishTests : IDisposable
{
    const string Policy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:";
    static readonly string Root = FindRoot();
    static readonly string Source = Path.Combine(Root, "src", "Tokendew");
    readonly string scratch = Directory.CreateTempSubdirectory("tokendew-publish-").FullName;

    static string FindRoot()
    {
        var folder = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(folder.FullName, "Tokendew.slnx"))) folder = folder.Parent!;
        return folder.FullName;
    }

    static Dictionary<string, string> Hashes(string folder) =>
        Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories).ToDictionary(f => Path.GetRelativePath(folder, f),
            f => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(f))));

    // To check a real release: set TOKENDEW_DIST to its folder. Otherwise a fresh publish is checked.
    string Published()
    {
        if (Environment.GetEnvironmentVariable("TOKENDEW_DIST") is { Length: > 0 } dist) return dist;
        var start = new ProcessStartInfo("dotnet") { RedirectStandardOutput = true, UseShellExecute = false };
        foreach (var argument in new[] { "publish", Path.Combine(Source, "Tokendew.csproj"), "-c", "Release", "-o", scratch, "-nodeReuse:false" }) start.ArgumentList.Add(argument);
        using var publish = Process.Start(start)!;
        var output = publish.StandardOutput.ReadToEnd();
        publish.WaitForExit();
        Assert.True(publish.ExitCode == 0, output);
        return scratch;
    }

    [Fact]
    public void The_phone_server_sends_the_policy_of_the_pages() =>
        Assert.All(Directory.GetFiles(Path.Combine(Source, "web"), "index.html", SearchOption.AllDirectories),
            page => Assert.Contains($"content=\"{Server.PhoneServer.PagePolicy}\"", File.ReadAllText(page)));

    [Fact]
    public void A_release_has_the_current_pages_with_their_policy_and_nothing_private_or_unneeded()
    {
        var release = Published();
        Assert.Equal(Hashes(Path.Combine(Source, "web")).OrderBy(f => f.Key), Hashes(Path.Combine(release, "web")).OrderBy(f => f.Key));
        Assert.Equal(File.ReadAllBytes(Path.Combine(Root, "collector", "vps_collector.py")), File.ReadAllBytes(Path.Combine(release, "collector", "vps_collector.py")));

        var pages = Directory.GetFiles(Path.Combine(release, "web"), "index.html", SearchOption.AllDirectories);
        Assert.Equal(2, pages.Length);
        Assert.All(pages, page => Assert.Contains($"http-equiv=\"Content-Security-Policy\" content=\"{Policy}", File.ReadAllText(page)));

        var files = Hashes(release).Keys;
        Assert.DoesNotContain(files, f => Path.GetExtension(f) is ".pdb" or ".xml");
        Assert.Single(files, f => Path.GetFileName(f) == "WebView2Loader.dll");
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        foreach (var file in files.Where(f => Path.GetFileName(f).StartsWith("Tokendew.")))
        {
            var bytes = File.ReadAllBytes(Path.Combine(release, file));
            Assert.All([Encoding.UTF8, Encoding.Unicode], encoding => Assert.True(bytes.AsSpan().IndexOf(encoding.GetBytes(home)) < 0, $"{file} holds the home folder"));
        }
    }

    [Theory]
    [InlineData("SSH_TARGET", "VpsTargetPattern")]
    [InlineData("PHONE_URL", "PhoneUrlPattern")]
    public void The_panel_checks_an_address_with_the_rule_of_the_host(string ruleOfPanel, string ruleOfHost)
    {
        var panel = File.ReadAllText(Path.Combine(Source, "web", "panel", "panel.js"));
        var rule = Regex.Match(panel, $@"const {ruleOfPanel} = /\^(.+)\$/;").Groups[1].Value;
        var host = Regex.Match(File.ReadAllText(Path.Combine(Source, "Settings.cs")), $@"\\A(.+)\\z""\)\]\s+private static partial Regex {ruleOfHost}").Groups[1].Value;
        Assert.NotEmpty(rule);
        Assert.Equal(host, rule);
    }

    public void Dispose() => Directory.Delete(scratch, recursive: true);
}
