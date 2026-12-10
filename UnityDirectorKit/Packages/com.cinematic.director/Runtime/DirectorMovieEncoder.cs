using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

namespace CinematicDirector
{
    /// <summary>在同一工作线程上开启、写入和关闭 Windows H.264 编码器，完成后才替换目标影片。</summary>
    public static class DirectorMovieEncoder
    {
        const string Library = "DirectorWindowsMovie";
        [DllImport(Library, CharSet=CharSet.Unicode, ExactSpelling=true, CallingConvention=CallingConvention.Cdecl)]
        static extern int OpenDirectorMovie(string output, string firstImage, int fps, out IntPtr encoder);
        [DllImport(Library, CharSet=CharSet.Unicode, ExactSpelling=true, CallingConvention=CallingConvention.Cdecl)]
        static extern int WriteDirectorFrame(IntPtr encoder, string image);
        [DllImport(Library, ExactSpelling=true, CallingConvention=CallingConvention.Cdecl)]
        static extern int CloseDirectorMovie(IntPtr encoder, int finish);

        public static Task<string> EncodeAsync(string framesFolder, string outputPath, int fps,
            CancellationToken cancellationToken, IProgress<float> progress=null)
        {
            return Task.Run(() => Encode(framesFolder,outputPath,fps,cancellationToken,progress),cancellationToken);
        }

        static string Encode(string folder,string output,int fps,CancellationToken token,IProgress<float> progress)
        {
            if (fps<1 || fps>240) throw new ArgumentOutOfRangeException(nameof(fps));
            output=Path.GetFullPath(output);
            if (!string.Equals(Path.GetExtension(output),".mp4",StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("目标影片需要 .mp4 扩展名。",nameof(output));
            var frames=new SortedDictionary<int,string>();
            foreach(string file in Directory.EnumerateFiles(folder))
            {
                string ext=Path.GetExtension(file).ToLowerInvariant();
                if (ext!=".jpg" && ext!=".jpeg" && ext!=".png") continue;
                if (!int.TryParse(Path.GetFileNameWithoutExtension(file),NumberStyles.None,CultureInfo.InvariantCulture,out int index)) continue;
                if (frames.ContainsKey(index)) throw new InvalidDataException("帧号重复："+index);
                frames.Add(index,file);
            }
            if (frames.Count==0) throw new InvalidDataException("目录里没有数字命名的 PNG 或 JPG 帧。");
            var ordered=new List<string>(frames.Count);
            int previous=-1;
            foreach(var item in frames)
            {
                if (previous>=0 && item.Key!=previous+1) throw new InvalidDataException("帧序列在第 "+(previous+1)+" 帧中断。");
                ordered.Add(item.Value);previous=item.Key;
            }
            string parent=Path.GetDirectoryName(output);
            Directory.CreateDirectory(parent);
            string temp=Path.Combine(parent,"."+Guid.NewGuid().ToString("N")+".partial.mp4");
            IntPtr writer=IntPtr.Zero;
            try
            {
                token.ThrowIfCancellationRequested();
                Check(OpenDirectorMovie(temp,ordered[0],fps,out writer),"开启 Windows H.264 编码器");
                for(int i=0;i<ordered.Count;i++)
                {
                    token.ThrowIfCancellationRequested();
                    Check(WriteDirectorFrame(writer,ordered[i]),"编码 "+Path.GetFileName(ordered[i]));
                    progress?.Report((i+1f)/(ordered.Count+1f));
                }
                token.ThrowIfCancellationRequested();
                int result=CloseDirectorMovie(writer,1);writer=IntPtr.Zero;
                Check(result,"写入 MP4 索引");
                token.ThrowIfCancellationRequested();
                if(File.Exists(output)) File.Replace(temp,output,null); else File.Move(temp,output);
                progress?.Report(1f);
                return output;
            }
            catch(DllNotFoundException e) { throw new PlatformNotSupportedException("此系统未能加载 Windows 媒体组件或编码插件。",e); }
            finally
            {
                if(writer!=IntPtr.Zero) CloseDirectorMovie(writer,0);
                if(File.Exists(temp)) File.Delete(temp);
            }
        }

        static void Check(int hr,string action)
        {
            if(hr<0) throw new IOException(action+"失败 (0x"+hr.ToString("X8")+")。",Marshal.GetExceptionForHR(hr));
        }
    }
}
