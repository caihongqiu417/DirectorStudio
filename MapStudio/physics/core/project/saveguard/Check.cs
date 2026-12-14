// Standalone .NET test executable. Only SaveGuard.cs belongs in the host.
using System;
using System.Diagnostics;
using System.IO;

internal static class CheckGuard
{
    private static bool Allowed(Action test)
    {
        try { test(); return true; }
        catch (InvalidDataException) { return false; }
        catch (IOException) { return false; }
    }

    private static int Main()
    {
        int failed = 0;
        foreach (string line in File.ReadLines("cases.tsv")) {
            string[] row = line.Split('\t');
            string name = row[0], path = row[1];
            bool pack = path.EndsWith(".directorpack", StringComparison.Ordinal);
            bool allowed = row[2] == "yes";
            var timer = Stopwatch.StartNew();
            bool actual = Allowed(() => Current.Check(path, pack));
            timer.Stop();
            bool prior = Allowed(() => Older.Check(path, pack));
            bool parsed = true;
            if (!pack && row[3] != "-")
                parsed = SaveGuard.HasTopLevelArm(File.ReadAllText(path)) == (row[3] == "linked");
            if (actual != allowed || !parsed) failed++;
            Console.WriteLine($"{name}\t{prior}\t{actual}\t{parsed}\t{timer.ElapsedMilliseconds}");
        }
        return failed == 0 ? 0 : 1;
    }
}
