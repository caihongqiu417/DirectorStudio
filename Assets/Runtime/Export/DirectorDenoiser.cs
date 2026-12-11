using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;

/* 对路径追踪积累后的线性 RGB 浮点图去噪。CPU 设备、滤镜和缓冲可跨影片帧复用。
   可从后台线程调用，返回新数组，输入图始终保留。 */
public static class DirectorDenoiser
{
    static readonly object s_Lock = new object();
    static Api s_Api;
    static IntPtr s_Device, s_Filter;
    static readonly IntPtr[] s_Buffers = new IntPtr[4], s_Data = new IntPtr[4];
    static int s_Width, s_Height, s_Guides;

    public static float[] Filter(float[] colorRGB, int width, int height)
    {
        return Filter(colorRGB, width, height, null, null, false);
    }

    /// <summary>辅助图与颜色图采用同一画幅和行序。反照率为 [0,1]，法线保留有符号的 XYZ。</summary>
    public static float[] Filter(float[] colorRGB, int width, int height, float[] albedoRGB, float[] normalXYZ, bool cleanAux = false)
    {
        if (width < 1 || height < 1) throw new ArgumentOutOfRangeException("width", "画幅必须大于零。");
        int count = checked(width * height * 3);
        if (colorRGB == null || colorRGB.Length != count ||
            albedoRGB != null && albedoRGB.Length != count || normalXYZ != null && normalXYZ.Length != count)
            throw new ArgumentException("去噪图像需要每像素三个 float，所有通道须有相同画幅。");
        if (normalXYZ != null && albedoRGB == null) throw new ArgumentException("法线辅助图须和反照率一起提供。");

        lock (s_Lock)
        {
            if (s_Api == null) s_Api = new Api();
            int guides = (albedoRGB != null ? 1 : 0) | (normalXYZ != null ? 2 : 0) | (cleanAux && albedoRGB != null ? 4 : 0);
            try
            {
                if (s_Filter == IntPtr.Zero || width != s_Width || height != s_Height || guides != s_Guides)
                    Configure(width, height, guides, count);
                Marshal.Copy(colorRGB, 0, s_Data[0], count);
                if (albedoRGB != null) Marshal.Copy(albedoRGB, 0, s_Data[1], count);
                if (normalXYZ != null) Marshal.Copy(normalXYZ, 0, s_Data[2], count);
                s_Api.Execute(s_Filter);
                Check();
                var output = new float[count];
                Marshal.Copy(s_Data[3], output, 0, count);
                return output;
            }
            catch { Release(); throw; }
        }
    }

    static void Configure(int width, int height, int guides, int count)
    {
        ClearImages();
        if (s_Device == IntPtr.Zero)
        {
            s_Device = s_Api.NewDevice(1); // OIDN_DEVICE_TYPE_CPU
            Check();
            s_Api.CommitDevice(s_Device);
            Check();
        }
        s_Filter = s_Api.NewFilter(s_Device, "RT");
        Check();
        var names = new[] { "color", "albedo", "normal", "output" };
        for (int i = 0; i < names.Length; i++)
        {
            if ((i == 1 && (guides & 1) == 0) || (i == 2 && (guides & 2) == 0)) continue;
            s_Buffers[i] = s_Api.NewBuffer(s_Device, (UIntPtr)((ulong)count * sizeof(float)));
            Check();
            s_Data[i] = s_Api.GetData(s_Buffers[i]);
            s_Api.SetImage(s_Filter, names[i], s_Buffers[i], 3 /* OIDN_FORMAT_FLOAT3 */,
                (UIntPtr)(uint)width, (UIntPtr)(uint)height, UIntPtr.Zero, UIntPtr.Zero, UIntPtr.Zero);
        }
        s_Api.SetBool(s_Filter, "hdr", true);
        s_Api.SetBool(s_Filter, "cleanAux", (guides & 4) != 0);
        s_Api.CommitFilter(s_Filter); // RT 的默认质量为 high。
        Check();
        s_Width = width; s_Height = height; s_Guides = guides;
    }

    static void Check()
    {
        IntPtr message;
        int code = s_Api.GetError(s_Device, out message);
        if (code != 0) throw new InvalidOperationException("OIDN " + code + " · " + Marshal.PtrToStringAnsi(message));
    }

    static void ClearImages()
    {
        if (s_Filter != IntPtr.Zero) { s_Api.FreeFilter(s_Filter); s_Filter = IntPtr.Zero; }
        for (int i = 0; i < s_Buffers.Length; i++)
        {
            if (s_Buffers[i] != IntPtr.Zero) s_Api.FreeBuffer(s_Buffers[i]);
            s_Buffers[i] = s_Data[i] = IntPtr.Zero;
        }
    }

    public static void Release()
    {
        lock (s_Lock)
        {
            if (s_Api == null) return;
            ClearImages();
            if (s_Device != IntPtr.Zero) { s_Api.FreeDevice(s_Device); s_Device = IntPtr.Zero; }
        }
    }

    // 按绝对路径载入随 Player 提供的 CPU 模块。后台任务中只使用 .NET 和 OIDN 的 C ABI。
    sealed class Api
    {
        const CallingConvention C = CallingConvention.Cdecl;
        [UnmanagedFunctionPointer(C)] internal delegate IntPtr CreateDevice(int type);
        [UnmanagedFunctionPointer(C)] internal delegate void ObjectAction(IntPtr item);
        [UnmanagedFunctionPointer(C)] internal delegate IntPtr CreateFilter(IntPtr device, string name);
        [UnmanagedFunctionPointer(C)] internal delegate IntPtr CreateBuffer(IntPtr device, UIntPtr size);
        [UnmanagedFunctionPointer(C)] internal delegate IntPtr BufferData(IntPtr buffer);
        [UnmanagedFunctionPointer(C)] internal delegate int DeviceError(IntPtr device, out IntPtr message);
        [UnmanagedFunctionPointer(C)] internal delegate void FilterBool(IntPtr filter, string name, [MarshalAs(UnmanagedType.I1)] bool value);
        [UnmanagedFunctionPointer(C)] internal delegate void FilterImage(IntPtr filter, string name, IntPtr buffer, int format,
            UIntPtr width, UIntPtr height, UIntPtr offset, UIntPtr pixelStride, UIntPtr rowStride);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern IntPtr LoadLibraryExW(string file, IntPtr reserved, uint flags);
        [DllImport("kernel32.dll", CharSet = CharSet.Ansi, ExactSpelling = true)]
        static extern IntPtr GetProcAddress(IntPtr module, string name);
        internal readonly CreateDevice NewDevice;
        internal readonly ObjectAction CommitDevice, FreeDevice, CommitFilter, Execute, FreeFilter, FreeBuffer;
        internal readonly CreateFilter NewFilter;
        internal readonly CreateBuffer NewBuffer;
        internal readonly BufferData GetData;
        internal readonly DeviceError GetError;
        internal readonly FilterBool SetBool;
        internal readonly FilterImage SetImage;
        readonly IntPtr m_Module;

        internal Api()
        {
            string managed = Path.GetDirectoryName(typeof(DirectorDenoiser).Assembly.Location);
            var folders = new[] {
                Path.Combine(managed, "..", "StreamingAssets", "Denoise"), // 发行 Player
                Path.Combine(managed, "..", "..", "Assets", "StreamingAssets", "Denoise"), // Unity 编辑器
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "StreamingAssets", "Denoise") // 独立回归
            };
            string directory = Array.Find(folders, p => File.Exists(Path.Combine(p, "OpenImageDenoise.dll")));
            if (directory == null) throw new FileNotFoundException("请保留发行包的 StreamingAssets/Denoise 目录。");
            directory = Path.GetFullPath(directory);
            Load(directory, "tbb12.dll");
            m_Module = Load(directory, "OpenImageDenoise.dll");
            Load(directory, "OpenImageDenoise_device_cpu.dll");
            NewDevice = Import<CreateDevice>("oidnNewDevice");
            CommitDevice = Import<ObjectAction>("oidnCommitDevice"); FreeDevice = Import<ObjectAction>("oidnReleaseDevice");
            NewFilter = Import<CreateFilter>("oidnNewFilter"); CommitFilter = Import<ObjectAction>("oidnCommitFilter");
            Execute = Import<ObjectAction>("oidnExecuteFilter"); FreeFilter = Import<ObjectAction>("oidnReleaseFilter");
            NewBuffer = Import<CreateBuffer>("oidnNewBuffer"); FreeBuffer = Import<ObjectAction>("oidnReleaseBuffer");
            GetData = Import<BufferData>("oidnGetBufferData"); GetError = Import<DeviceError>("oidnGetDeviceError");
            SetBool = Import<FilterBool>("oidnSetFilterBool"); SetImage = Import<FilterImage>("oidnSetFilterImage");
        }

        static IntPtr Load(string directory, string name)
        {
            // 只在这个 DLL 所在的目录和 Windows 默认安全目录中解析依赖。
            var module = LoadLibraryExW(Path.Combine(directory, name), IntPtr.Zero, 0x1100);
            if (module == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "无法加载去噪组件 " + name);
            return module;
        }
        T Import<T>(string name) where T : class
        {
            var proc = GetProcAddress(m_Module, name);
            if (proc == IntPtr.Zero) throw new EntryPointNotFoundException(name);
            return (T)(object)Marshal.GetDelegateForFunctionPointer(proc, typeof(T));
        }
    }
}
