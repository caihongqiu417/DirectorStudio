using System;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

namespace SkillStudio
{
    public static class SkillWorkbench
    {
        #pragma warning disable 0649
        [Serializable] class Session { public string id, url; }
        [Serializable] class State { public bool ready; }
        #pragma warning restore 0649
        static readonly HttpClient Client = new HttpClient(new HttpClientHandler {
            UseProxy=false, AllowAutoRedirect=false
        }){Timeout=TimeSpan.FromSeconds(10)};

        // Launch on Unity's main thread. Keep the current game project until
        // the caller accepts the result. No external models or editor DLLs here.
        public static async Task<string> EditAsync(string projectJson,CancellationToken token=default,
                                                   Action<string> open=null,int port=48937)
        {
            if(port<=0||port>65535)throw new ArgumentOutOfRangeException(nameof(port));
            var local="http://127.0.0.1:"+port;
            var sessions=local+"/api/sessions";
            var input=string.IsNullOrWhiteSpace(projectJson)?"{}":projectJson;
            Session session;
            using(var body=new StringContent(input,Encoding.UTF8,"application/json"))
            using(var response=await Client.PostAsync(sessions,body,token)){
                response.EnsureSuccessStatusCode();
                session=JsonUtility.FromJson<Session>(await response.Content.ReadAsStringAsync());
            }
            if(session==null||!Guid.TryParseExact(session.id,"D",out _)||session.url!=local+"/?session="+session.id)
                throw new InvalidDataException("Invalid local SkillStudio session");
            var endpoint=sessions+"/"+session.id;
            try{
                (open??Application.OpenURL)(session.url);
                while(true){
                    await Task.Delay(750,token);
                    using(var response=await Client.GetAsync(endpoint,token)){
                        response.EnsureSuccessStatusCode();
                        var raw=await response.Content.ReadAsStringAsync();
                        if(!JsonUtility.FromJson<State>(raw).ready)continue;
                        // The envelope contains just ready and project. Preserve
                        // the exact JSON object, including unknown visual fields.
                        int field=raw.IndexOf("\"project\"",StringComparison.Ordinal);
                        int start=field<0?-1:raw.IndexOf('{',field);
                        int end=raw.LastIndexOf('}',raw.LastIndexOf('}')-1);
                        if(start<0||end<=start)throw new InvalidDataException("Missing project");
                        return raw.Substring(start,end-start+1);
                    }
                }
            } finally {
                try{using(var close=await Client.DeleteAsync(endpoint))close.EnsureSuccessStatusCode();}
                catch(Exception){Debug.LogWarning("Could not close the local skill session. It will expire automatically.");}
            }
        }
    }
}
