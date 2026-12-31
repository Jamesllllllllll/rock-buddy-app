using System;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace WeeklyReader;

// The normal logger writes the local filename to sniffer.log. The picker
// must leave no log or cache behind, even for a corrupt download.
internal static class Logger
{
    public static void Log(string format, params object[] args) { }
    public static void LogError(string format, params object[] args) { }
    public static void LogException(Exception error) { }
}

internal static class Program
{
    internal static readonly System.Collections.Generic.Dictionary<string, int> StringCounts = new();

    private static int Main()
    {
        Console.InputEncoding = System.Text.Encoding.UTF8;
        Console.SetOut(TextWriter.Null);
        try
        {
            var file = new FileInfo(Console.In.ReadToEnd());
            // Keep the download stable through both reads, including on Windows.
            using var stream = file.OpenRead();
            Span<byte> magic = stackalloc byte[4];
            if (stream.Length < 32 || stream.Read(magic) != 4 || !magic.SequenceEqual("PSAR"u8))
                return 1;

            var size = stream.Length;
            var modified = file.LastWriteTimeUtc;
            var songs = PSARCUtil.ReadPSARCHeaderData(file, PSARCUtil.GetFileHash(file));
            file.Refresh();
            if (file.LastWriteTimeUtc != modified || stream.Length != size)
                return 1;
            if (songs == null || songs.Count != 1)
                return 1;

            var song = songs.Values.Single();
            if (song.toolkit == null || song.arrangements.Count == 0)
                return 1;

            // Return only the fields needed for the metadata-only Sniffer sync.
            var chart = new {
                song.songID, song.psarcFileHash, song.artistName, song.songName,
                albumName = song.albumName ?? "", song.albumYear,
                toolkit = new { version = song.toolkit.version ?? "", author = song.toolkit.author ?? "" },
                arrangements = song.arrangements.Select(a => new {
                    a.type, a.arrangementID, a.noteDataHash, stringCount = StringCounts[a.arrangementID], a.isAlternateArrangement, a.isBonusArrangement
                })
            };
            JsonSerializer.Serialize(Console.OpenStandardOutput(), chart);
            return 0;
        }
        catch (Exception)
        {
            // Never return parser exceptions containing paths or chart contents.
            return 1;
        }
    }
}
