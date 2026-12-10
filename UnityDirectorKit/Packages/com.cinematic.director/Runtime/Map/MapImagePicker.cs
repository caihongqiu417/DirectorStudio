#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.IO;

namespace CinematicDirector
{
    // 玩家在工作台中选择本地概念图。对话框的所有者是当前 Windows 窗口。
    internal static class MapImagePicker
    {
        [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
        struct OpenFileName
        {
            public int size;
            public IntPtr owner, instance;
            public string filter;
            public IntPtr customFilter;
            public int customFilterSize, filterIndex;
            public IntPtr file;
            public int fileCapacity;
            public IntPtr fileTitle;
            public int fileTitleCapacity;
            public string initialDirectory, title;
            public int flags;
            public ushort fileOffset, extensionOffset;
            public IntPtr defaultExtension, userData, hook, templateName, reserved;
            public int reservedValue, flagsEx;
        }

        [DllImport("comdlg32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
        static extern bool GetOpenFileNameW(ref OpenFileName dialog);

        [DllImport("user32.dll")]
        static extern IntPtr GetActiveWindow();

        public static string Open()
        {
            var paths=Select(false,"选择俯视概念图");
            return paths.Length>0?paths[0]:null;
        }

        public static string[] Select(bool multiple,string title,string filter="概念图 (*.png, *.jpg, *.jpeg)\0*.png;*.jpg;*.jpeg\0\0")
        {
            const int capacity=32768; // UTF-16 路径容量，包含结尾的空字符。
            IntPtr file=Marshal.AllocHGlobal(capacity*sizeof(char));
            try
            {
                Marshal.Copy(new byte[capacity*sizeof(char)],0,file,capacity*sizeof(char));
                var dialog=new OpenFileName {
                    size=Marshal.SizeOf(typeof(OpenFileName)), owner=GetActiveWindow(),
                    filter=filter, filterIndex=1,
                    file=file, fileCapacity=capacity, title=title,
                    flags=0x80000 | 0x1000 | 0x800 | 0x8 | (multiple?0x200:0) // Explorer、文件与目录须存在、保留工作目录。
                };
                if(!GetOpenFileNameW(ref dialog))return Array.Empty<string>();
                string first=Marshal.PtrToStringUni(file);
                if(!multiple)return new[]{first};
                int offset=first.Length+1;
                var paths=new List<string>();
                while(offset<capacity && Marshal.ReadInt16(file,offset*sizeof(char))!=0)
                {
                    string name=Marshal.PtrToStringUni(IntPtr.Add(file,offset*sizeof(char)));
                    paths.Add(Path.Combine(first,name));offset+=name.Length+1;
                }
                return paths.Count>0?paths.ToArray():new[]{first};
            }
            finally {Marshal.FreeHGlobal(file);}
        }
    }
}
#endif
