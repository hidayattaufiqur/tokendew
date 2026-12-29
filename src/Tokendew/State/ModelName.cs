namespace Tokendew.State;

static class ModelName
{
    public static string? Short(string? model) => model?[(model.LastIndexOf('/') + 1)..];
}
