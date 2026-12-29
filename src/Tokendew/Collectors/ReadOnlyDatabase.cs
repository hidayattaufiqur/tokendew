using Microsoft.Data.Sqlite;

namespace Tokendew.Collectors;

sealed class ReadOnlyDatabase(string path)
{
    record Stamp((long Size, DateTime At)? Main, (long Size, DateTime At)? Log);

    Stamp? seen;

    public DateTime LastWriteUtc => new[] { path, path + "-wal" }.Max(File.GetLastWriteTimeUtc);

    public bool ChangedSinceLastRead() => Look() != seen;

    public T Read<T>(Func<DatabaseSession, T> read)
    {
        var before = Look();
        using var session = new DatabaseSession(path);
        var result = read(session);
        seen = before;
        return result;
    }

    Stamp Look() => new(Look(path), Look(path + "-wal"));

    static (long Size, DateTime At)? Look(string file)
    {
        var info = new FileInfo(file);
        return info is { Exists: true, Length: > 0 } ? (info.Length, info.LastWriteTimeUtc) : null;
    }
}

sealed class DatabaseSession : IDisposable
{
    readonly Dictionary<string, SqliteCommand> commands = [];
    readonly SqliteConnection connection;

    public DatabaseSession(string path)
    {
        if (!File.Exists(path)) throw new FileNotFoundException("Database not found", Path.GetFileName(path));
        connection = new(new SqliteConnectionStringBuilder
        {
            DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false, DefaultTimeout = 1,
        }.ToString());
        connection.Open();
    }

    public List<T> Query<T>(string sql, Func<SqliteDataReader, T> map, params ReadOnlySpan<(string Name, object Value)> parameters)
    {
        var command = Prepare(sql);
        command.Parameters.Clear();
        foreach (var (name, value) in parameters) command.Parameters.AddWithValue(name, value);
        var rows = new List<T>();
        using var reader = command.ExecuteReader();
        while (reader.Read()) rows.Add(map(reader));
        return rows;
    }

    SqliteCommand Prepare(string sql)
    {
        if (commands.TryGetValue(sql, out var command)) return command;
        command = connection.CreateCommand();
        command.CommandText = sql;
        return commands[sql] = command;
    }

    public void Dispose()
    {
        foreach (var command in commands.Values) command.Dispose();
        connection.Dispose();
    }
}

static class SqliteRows
{
    public static string? Text(this SqliteDataReader row, int column) => row.IsDBNull(column) ? null : row.GetString(column);

    public static DateTimeOffset? Time(this SqliteDataReader row, int column) =>
        row.Text(column) is { } text ? DateTimeOffset.Parse(text, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal) : null;

    public static DateTimeOffset? EpochMs(this SqliteDataReader row, int column) =>
        row.IsDBNull(column) ? null : DateTimeOffset.FromUnixTimeMilliseconds(row.GetInt64(column));
}
