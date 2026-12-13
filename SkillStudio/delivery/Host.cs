using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace SkillStudio {
    /// <summary>窗口独占子进程。只接入本次启动的本机工作台，退出时通知服务依次关闭模型和监听端口。</summary>
    sealed class Window : Form {
        const string Title = "星织 · 技能工坊";
        readonly string workspace = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "resources");
        readonly WebView2 view = new WebView2();
        readonly bool testing;
        readonly string profile;
        readonly TaskCompletionSource<bool> download = new TaskCompletionSource<bool>();
        int transfers;
        Process host;
        string address;
        int code = 1;

        Window(bool verify) {
            testing = verify;
            profile = verify ? Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", "verify-profile")) :
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SkillStudio", "WebProfile");
            Text = Title;
            BackColor = Color.FromArgb(18, 26, 36);
            ForeColor = Color.White;
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(960, 600);
            ClientSize = new Size(1440, 900);
            if (testing) {
                ShowInTaskbar = false;
                Opacity = 0;
                StartPosition = FormStartPosition.Manual;
                Location = new Point(-10000,-10000);
            } else {
                WindowState = FormWindowState.Maximized;
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            var greeting = new Label {
                Text = "星织    正在打开技能工坊…", Font = new Font("Microsoft YaHei UI", 15),
                Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter
            };
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = BackColor;
            Controls.Add(view);
            Controls.Add(greeting);
            greeting.BringToFront();
            FormClosing += (s,e) => {
                if (!testing && transfers>0 && e.CloseReason==CloseReason.UserClosing) {
                    e.Cancel=true;
                    MessageBox.Show(this,"正在写入文件，请在保存完成后再关闭工作台。",Title);
                }
            };
            Shown += async delegate {
                try {
                    var startup = Start();
                    if (await Task.WhenAny(startup, Task.Delay(30000)) != startup)
                        throw new TimeoutException("启动超时。请检查解压目录和 WebView2 运行库。");
                    await startup;
                    if (IsDisposed) return;
                    Controls.Remove(greeting);
                    greeting.Dispose();
                    view.Focus();
                    if (testing) await Verify();
                    code = 0;
                    if (testing) Close();
                } catch (Exception e) {
                    if (IsDisposed) return;
                    Report(e);
                    Close();
                }
            };
        }

        void Report(Exception e) {
            var message = e is WebView2RuntimeNotFoundException
                ? "此电脑需要 Microsoft Edge WebView2 运行库。请按随包的《开始使用》安装。"
                : "未能打开技能工坊。请完整解压压缩包后再试。" + Environment.NewLine + e.Message;
            if (testing) File.WriteAllText(Path.Combine(profile,"error.txt"), e.ToString());
            else MessageBox.Show(this, message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        async Task Start() {
            Directory.CreateDirectory(profile);
            // 固定首选端口保留浏览器本地副本的来源。端口冲突时独立选择，绝不接管另一个服务。
            int port = 48947;
            for (;port<=48967;++port) {
                var probe = new TcpListener(IPAddress.Loopback,port);
                try { probe.Start(); break; }
                catch(SocketException) { if(port==48967) throw; }
                finally { probe.Stop(); }
            }
            address = "http://127.0.0.1:" + port;
            var ready = new TaskCompletionSource<bool>();
            var info = new ProcessStartInfo(Path.Combine(workspace,"node.exe"), "boot.mjs") {
                CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = workspace,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
            };
            info.EnvironmentVariables["SKILL_PORT"] = port.ToString();
            host = new Process { StartInfo = info, EnableRaisingEvents = true };
            host.OutputDataReceived += (s,e) => {
                if (e.Data == "SkillStudio " + address) ready.TrySetResult(true);
            };
            host.ErrorDataReceived += (s,e) => {
                if(testing && e.Data!=null) File.AppendAllText(Path.Combine(profile,"service.log"), e.Data + Environment.NewLine);
            };
            host.Exited += (s,e) => ready.TrySetException(new IOException("本机服务启动失败。请检查 resources 文件夹是否齐全。"));
            host.Start();
            host.BeginOutputReadLine();
            host.BeginErrorReadLine();
            await ready.Task;
            if (IsDisposed) return;
            var env = await CoreWebView2Environment.CreateAsync(null,profile);
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(env);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            core.NewWindowRequested += (s,e) => e.Handled = true;
            core.NavigationStarting += (s,e) => {
                if (!e.Uri.StartsWith(address+"/",StringComparison.Ordinal)) e.Cancel = true;
            };
            // 保存工程和导出包都交给系统文件选择器。默认不会直接覆盖同名工程。
            core.DownloadStarting += (s,e) => {
                var deferral = e.GetDeferral();
                BeginInvoke((Action)delegate {
                    try {
                        e.Handled = true;
                        using (var dialog = new SaveFileDialog()) {
                            dialog.FileName = Path.GetFileName(e.ResultFilePath);
                            dialog.OverwritePrompt = true;
                            dialog.AddExtension = true;
                            dialog.DefaultExt = Path.GetExtension(dialog.FileName).TrimStart('.');
                            dialog.Filter = "技能作品|*." + dialog.DefaultExt + "|所有文件|*.*";
                            if (testing) e.ResultFilePath = Path.Combine(profile,dialog.FileName);
                            else if(dialog.ShowDialog(this) == DialogResult.OK) e.ResultFilePath = dialog.FileName;
                            else {e.Cancel = true; return;}
                            var operation=e.DownloadOperation;
                            transfers++;
                            var finished=false;
                            operation.StateChanged += (sender,args) => {
                                if (finished||operation.State==CoreWebView2DownloadState.InProgress)return;
                                transfers--;
                                finished=true;
                                if (testing) File.AppendAllText(Path.Combine(profile,"save.log"),operation.State.ToString()+" "+
                                    operation.InterruptReason.ToString()+" "+operation.ResultFilePath+Environment.NewLine);
                                if(operation.State==CoreWebView2DownloadState.Completed) download.TrySetResult(true);
                                else if(testing) download.TrySetException(new IOException("工作台工程下载失败。"+operation.InterruptReason));
                                else MessageBox.Show(this,"保存未完成，请确认文件路径可写后重试。",Title);
                            };
                        }
                    } finally { deferral.Complete(); }
                });
            };
            var loaded = new TaskCompletionSource<bool>();
            core.NavigationCompleted += (s,e) => {
                if(e.IsSuccess)loaded.TrySetResult(true);
                else loaded.TrySetException(new IOException("本地工作台没有响应。"));
            };
            core.Navigate(address+(testing?"/?review":"/"));
            await loaded.Task;
        }

        async Task Verify() {
            var core = view.CoreWebView2;
            var run = File.ReadAllText(Path.Combine(workspace,"verify.js"));
            await core.ExecuteScriptAsync(run);
            for(int i=0;i<320;++i) {
                var state=await core.ExecuteScriptAsync("window.skillTest || null");
                if(state!="null") {
                    File.WriteAllText(Path.Combine(profile,"results.json"),state);
                    if(!state.Contains("\"ok\":true")) throw new IOException("自检未通过，请查看 results.json。");
                    // 触发下载的 DOM 事件比浏览器写完文件更早完成。
                    if (await Task.WhenAny(download.Task,Task.Delay(12000))!=download.Task)
                        throw new IOException("保存工作台工程超时。");
                    await download.Task;
                    return;
                }
                await Task.Delay(125);
            }
            throw new TimeoutException("未收到工作台自检结果。");
        }
        void Stop() {
            if(host==null)return;
            try {
                host.StandardInput.Close();
                if(!host.WaitForExit(3000))host.Kill();
            }catch(InvalidOperationException){}
            finally{host.Dispose();}
        }

        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls,string title);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int command);
        [STAThread]
        static int Main(string[] args) {
            bool verify = args.Length==1 && args[0]=="--verify";
            bool created;
            using(var instance=new Mutex(true,verify?"Local\\SkillStudio.Verify":"Local\\SkillStudio.Desktop",out created)){
                if(!created) {
                    if(verify)return 2;
                    IntPtr hwnd=FindWindow(null,Title);
                    if(IsIconic(hwnd))ShowWindow(hwnd,9);
                    SetForegroundWindow(hwnd);
                    return 0;
                }
                SetProcessDPIAware();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using(var window = new Window(verify)){
                    try{Application.Run(window);return window.code;}
                    finally{window.Stop();}
                }
            }
        }
    }
}
