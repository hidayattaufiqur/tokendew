namespace Tokendew.State;

static class ToolActivity
{
    static readonly Dictionary<string, string> Known = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Read"] = Activity.Reading, ["NotebookRead"] = Activity.Reading, ["Skill"] = Activity.Reading,
        ["Grep"] = Activity.Searching, ["Glob"] = Activity.Searching, ["ToolSearch"] = Activity.Searching,
        ["WebSearch"] = Activity.Searching, ["WebFetch"] = Activity.Searching,
        ["Edit"] = Activity.Coding, ["MultiEdit"] = Activity.Coding, ["Write"] = Activity.Coding, ["NotebookEdit"] = Activity.Coding,
        ["apply_patch"] = Activity.Coding, ["patch"] = Activity.Coding,
        ["Bash"] = Activity.Running, ["PowerShell"] = Activity.Running, ["shell"] = Activity.Running, ["execute"] = Activity.Running,
        ["Task"] = Activity.Delegating, ["Agent"] = Activity.Delegating, ["Workflow"] = Activity.Delegating, ["delegate_task"] = Activity.Delegating,
        ["StructuredOutput"] = Activity.Writing,
        ["AskUserQuestion"] = Activity.Waiting, ["question"] = Activity.Waiting, ["request_secret"] = Activity.Waiting,
    };

    static readonly (string Activity, string[] Verbs)[] VerbsInOrder =
    [
        (Activity.Delegating, ["thread_launch", "create_threads"]),
        (Activity.Searching, ["search", "query", "find", "list"]),
        (Activity.Reading, ["read", "fetch", "get"]),
        (Activity.Writing, ["create", "update", "write", "send", "save", "edit"]),
        (Activity.Running, ["run", "execute", "build", "compile", "wait"]),
    ];

    public static string FromName(string? tool, bool running)
    {
        if (tool is null) return Activity.Thinking;
        var name = tool[(tool.LastIndexOf("__", StringComparison.Ordinal) is var cut and >= 0 ? cut + 2 : 0)..];
        if (!Known.TryGetValue(name, out var activity))
            activity = VerbsInOrder.FirstOrDefault(v => v.Verbs.Any(verb => name.Contains(verb, StringComparison.OrdinalIgnoreCase))).Activity ?? Activity.Thinking;
        return activity == Activity.Waiting && !running ? Activity.Thinking : activity;
    }
}
