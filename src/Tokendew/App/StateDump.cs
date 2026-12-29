using System.Text.Json;
using System.Text.Json.Nodes;
using Tokendew.Collectors;
using Tokendew.State;

namespace Tokendew.App;

static class StateDump
{
    static readonly TimeSpan CollectFor = TimeSpan.FromSeconds(15);

    public static void Write(string path)
    {
        var store = new ReadingStore();
        var settings = SettingsFile.Load(AppPaths.Settings);
        using (new CollectorSet(store, () => settings.VpsTarget))
        {
            Thread.Sleep(CollectFor);
            var state = StateBuilder.Build(store.Current, settings.Visible(StartWithWindows.IsOn()), DateTimeOffset.UtcNow);
            File.WriteAllText(path, WithoutTitles(state).ToJsonString(new JsonSerializerOptions(StateJson.Options) { WriteIndented = true }));
        }
    }

    static JsonNode WithoutTitles(FarmState state)
    {
        var json = JsonNode.Parse(StateJson.Serialize(state))!;
        foreach (var agent in json["agents"]!.AsArray())
            if (agent!["title"] is { } title) agent["title"] = title.GetValue<string>().Length;
        return json;
    }
}
