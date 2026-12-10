using System;
using System.IO;
using System.Diagnostics;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

namespace CinematicDirector
{
    // 服务只提出结构化候选，是否写入地图由工作台中的“应用”决定。
    internal sealed class MapIntent : IDisposable
    {
        [Serializable] sealed class Request {public string text;}
        [Serializable] public sealed class Reply
        {
            public string surface;
            public bool forestOnly;
            public bool preserveBridges;
            public float rise;
            public float confidence;
            public bool needsConfirmation;
            public string message;
            public string treatment;
        }
        readonly string endpoint;
        int port=48173;
        string Service=>"http://127.0.0.1:"+port;
        readonly HttpClient client=new HttpClient(new HttpClientHandler {UseProxy=false}) {Timeout=TimeSpan.FromSeconds(75)};
        readonly string besidePlayer=Path.Combine(Path.GetDirectoryName(Application.dataPath),"MapIntentWorker","MapIntentWorker.exe");
        readonly string installed=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "CinematicDirector","MapIntent","releases","MapIntentWorker","MapIntentWorker.exe");
        readonly object workerLock=new object();
        Process worker;
        CancellationTokenSource cancellation;
        Task<string> response;
        public bool Busy=>response!=null;
        public MapIntent(string endpoint="/intent") { this.endpoint=endpoint; }

        public void Start(string words)
        {
            Cancel();cancellation=new CancellationTokenSource();
            string json=JsonUtility.ToJson(new Request {text=words});
            response=Send(json,cancellation.Token);
        }
        async Task<string> Send(string json,CancellationToken token)
        {
            if(!await Ready(token).ConfigureAwait(false))
            {
                StartWorker();
                bool ready=false;
                for(int i=0;i<120 && !ready;i++)
                {
                    await Task.Delay(500,token).ConfigureAwait(false);
                    ready=await Ready(token).ConfigureAwait(false);
                }
                if(!ready) throw new TimeoutException("等待模型载入超时。");
            }
            using(var body=new StringContent(json,Encoding.UTF8,"application/json"))
            using(var result=await client.PostAsync(Service+endpoint,body,token).ConfigureAwait(false))
            {
                result.EnsureSuccessStatusCode();
                return await result.Content.ReadAsStringAsync().ConfigureAwait(false);
            }
        }
        async Task<bool> Ready(CancellationToken token)
        {
            try
            {
                using(var result=await client.GetAsync(Service+"/health",token).ConfigureAwait(false))
                {
                    if(!result.IsSuccessStatusCode)return false;
                    if(endpoint!="/lighting")return true;
                    string features=await result.Content.ReadAsStringAsync().ConfigureAwait(false);
                    if(features.Contains("\"lighting\""))return true;
                    // 旧版地形服务可能仍替另一份作品运行。在独立端口启动带布光能力的版本。
                    var available=new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback,0);
                    available.Start();
                    port=((System.Net.IPEndPoint)available.LocalEndpoint).Port;
                    available.Stop();
                    return false;
                }
            }
            catch(HttpRequestException){return false;}
        }
        void StartWorker()
        {
            lock(workerLock)
            {
                if(worker!=null && !worker.HasExited) return;
                string file=File.Exists(besidePlayer) ? besidePlayer : installed;
                if(!File.Exists(file)) throw new FileNotFoundException("未安装 MapIntentWorker。");
                using(var parent=Process.GetCurrentProcess())
                    worker=Process.Start(new ProcessStartInfo {
                        FileName=file, Arguments="--parent-pid "+parent.Id+" --port "+port,
                        WorkingDirectory=Path.GetDirectoryName(file), UseShellExecute=false, CreateNoWindow=true
                    });
            }
        }
        public bool Take(out Reply reply,out string error)
        {
            reply=null;error="";
            if(response==null||!response.IsCompleted) return false;
            try {reply=JsonUtility.FromJson<Reply>(response.GetAwaiter().GetResult());}
            catch(Exception ex) {error=ex.Message;}
            finally {response=null;cancellation.Dispose();cancellation=null;}
            return true;
        }
        public void Cancel()
        {
            if(cancellation==null) return;
            cancellation.Cancel();cancellation.Dispose();cancellation=null;response=null;
        }
        public void Dispose(){Cancel();client.Dispose();lock(workerLock){worker?.Dispose();worker=null;}}
    }
}
