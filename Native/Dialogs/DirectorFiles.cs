using System;
using System.IO;
using System.Text;
using System.Windows.Forms;

// STA 进程拥有系统文件窗口，Unity 的主线程在对话框打开时继续绘制。
sealed class DirectorFiles
{
    sealed class Owner : IWin32Window
    {
        public IntPtr Handle { get; private set; }
        public Owner(long value) { Handle = new IntPtr(value); }
    }

    [STAThread]
    static int Main()
    {
        try
        {
            Application.EnableVisualStyles();
            Func<string,string> arg = k => Environment.GetEnvironmentVariable("DIRECTOR_FILE_" + k);
            using (FileDialog dialog = arg("SAVE") == "1" ? (FileDialog)new SaveFileDialog() : new OpenFileDialog())
            {
                dialog.Title = arg("TITLE");
                dialog.Filter = arg("LABEL") + "|*." + arg("EXT");
                dialog.DefaultExt = arg("EXT");
                dialog.AddExtension = true;
                dialog.RestoreDirectory = true;
                dialog.InitialDirectory = arg("DIRECTORY");
                dialog.FileName = arg("NAME") ?? "";
                var owner = new Owner(long.Parse(arg("OWNER")));
                if (dialog.ShowDialog(owner) != DialogResult.OK) return 1;
                using (var writer = new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)))
                    writer.Write(dialog.FileName);
                return 0;
            }
        }
        catch(Exception e)
        {
            using(var writer = new StreamWriter(Console.OpenStandardError(),new UTF8Encoding(false)))
                writer.Write(e.Message);
            return 2;
        }
    }
}