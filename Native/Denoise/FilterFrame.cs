using System;
using System.Diagnostics;
using System.IO;

/* 独立回归入口。读取无头、从左到右逐行存储的 float32 RGB，仅需 .NET 和随包 DLL。 */
internal static class FilterFrame
{
    static float[] Read(string path)
    {
        byte[] data = File.ReadAllBytes(path);
        if (data.Length % 4 != 0) throw new InvalidDataException(path);
        var result = new float[data.Length / 4];
        Buffer.BlockCopy(data, 0, result, 0, data.Length);
        return result;
    }
    public static int Main(string[] args)
    {
        if (args.Length != 4 && args.Length != 6)
        {
            Console.WriteLine("FilterFrame input.f32 width height output.f32 [albedo.f32 normal.f32]");
            return 2;
        }
        try
        {
            var color = Read(args[0]);
            int width = int.Parse(args[1]), height = int.Parse(args[2]);
            var albedo = args.Length == 6 ? Read(args[4]) : null;
            var normal = args.Length == 6 ? Read(args[5]) : null;
            var timer = Stopwatch.StartNew();
            var output = DirectorDenoiser.Filter(color, width, height, albedo, normal);
            long cold = timer.ElapsedMilliseconds;
            timer.Restart();
            var warm = DirectorDenoiser.Filter(color, width, height, albedo, normal);
            long hot = timer.ElapsedMilliseconds;
            double maxDelta = 0;
            for (int i = 0; i < output.Length; i++)
            {
                if (float.IsInfinity(output[i]) || float.IsNaN(output[i])) throw new ArithmeticException("nonfinite");
                maxDelta = Math.Max(maxDelta,Math.Abs(output[i] - warm[i]));
            }
            var bytes = new byte[output.Length * 4];
            Buffer.BlockCopy(output, 0, bytes, 0, bytes.Length);
            File.WriteAllBytes(args[3], bytes);
            Console.WriteLine("Pixel dimensions {0} x {1}, first {2} ms, reused {3} ms, max ABS between identical inputs {4:G8}",
                width, height, cold, hot, maxDelta);
            foreach (ProcessModule module in Process.GetCurrentProcess().Modules)
                if (module.ModuleName.StartsWith("OpenImageDenoise", StringComparison.OrdinalIgnoreCase))
                    Console.WriteLine(module.FileName);
            return maxDelta < .00001 ? 0 : 1;
        }
        catch (Exception error) { Console.Error.WriteLine(error); return 1; }
        finally { DirectorDenoiser.Release(); }
    }
}
