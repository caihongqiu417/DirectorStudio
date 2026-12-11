using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.Serialization.Json;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using System.Xml.Linq;

/* 使用 ComfyUI 的 API 格式工作流。服务生成一张风格候选图，采用后随工程离线保存。 */
internal static class ComfyLookService
{
    static readonly HttpClient http=new HttpClient {Timeout=TimeSpan.FromMinutes(3)};
    static XElement Parse(string json)
    {
        using(var stream=new MemoryStream(Encoding.UTF8.GetBytes(json)))
        using(var reader=JsonReaderWriterFactory.CreateJsonReader(stream,XmlDictionaryReaderQuotas.Max))return XElement.Load(reader);
    }
    static string Key(XElement n){return (string)n.Attribute("item")??n.Name.LocalName;}
    static XElement Field(XElement x,string name){return x?.Elements().FirstOrDefault(e=>Key(e)==name);}
    static bool ReferenceNode(XElement n) => Field(n,"class_type")?.Value=="LoadImage" && Field(Field(n,"_meta"),"title")?.Value=="片场参考图";
    internal static bool UsesReference(string json) => Parse(json).Elements().Any(ReferenceNode);
    internal static string Describe(string json)
    {
        var root=Parse(json);
        var nodes=root.Elements().Where(e=>Field(e,"class_type")!=null).ToArray();
        if(nodes.Length==0 || nodes.Length!=root.Elements().Count())throw new InvalidDataException("请导入 ComfyUI 导出的 API 格式工作流 JSON。");
        var values=nodes.SelectMany(n=>Field(n,"inputs")?.Elements()??Enumerable.Empty<XElement>())
            .Where(e=>new[]{"ckpt_name","unet_name","lora_name","seed","noise_seed"}.Contains(Key(e))).Select(e=>Key(e)+"="+e.Value).Distinct();
        return nodes.Length+" 个节点　"+(nodes.Any(ReferenceNode)?"已绑定片场参考图　":"")+string.Join("  ",values.Take(6).ToArray());
    }

    static async Task<string> BindReference(Uri address,string graph,string path,CancellationToken cancel)
    {
        if(string.IsNullOrEmpty(path))return graph;
        var copy=Parse(graph);
        var targets=copy.Elements().Where(ReferenceNode).ToArray();
        if(targets.Length==0)return graph;
        var fields=targets.Select(n=>Field(Field(n,"inputs"),"image")).ToArray();
        if(fields.Any(f=>f==null||(string)f.Attribute("type")!="string"))
            throw new InvalidDataException("LoadImage 的「片场参考图」节点需要一个图片文件名。");
        string name;
        using(var file=File.OpenRead(path))
        using(var form=new MultipartFormDataContent())
        {
            using(var hash=SHA256.Create()) name=BitConverter.ToString(hash.ComputeHash(file)).Replace("-","").ToLowerInvariant()+".png";
            file.Position=0;
            var content=new StreamContent(file);content.Headers.ContentType=new MediaTypeHeaderValue("image/png");
            form.Add(content,"image",name);form.Add(new StringContent("input"),"type");
            form.Add(new StringContent("director-references"),"subfolder");
            using(var response=await http.PostAsync(new Uri(address,"upload/image"),form,cancel).ConfigureAwait(false))
            {
                string body=await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                if(!response.IsSuccessStatusCode)throw new InvalidDataException("ComfyUI 无法接收片场参考图。"+body.Substring(0,Math.Min(250,body.Length)));
                var saved=Parse(body);
                string fileName=Field(saved,"name")?.Value,folder=Field(saved,"subfolder")?.Value;
                if(string.IsNullOrEmpty(fileName))throw new InvalidDataException("ComfyUI 没有返回已上传的图片文件名。");
                name=string.IsNullOrEmpty(folder)?fileName:folder.TrimEnd('/','\\')+"/"+fileName;
            }
        }
        foreach(var f in fields)f.Value=name;
        using(var stream=new MemoryStream())
        {
            using(var writer=JsonReaderWriterFactory.CreateJsonWriter(stream,Encoding.UTF8,false))copy.WriteTo(writer);
            return Encoding.UTF8.GetString(stream.ToArray());
        }
    }

    internal static async Task<byte[]> Generate(string address,string graph,CancellationToken cancel,string referencePath=null)
    {
        var uri=new Uri(address.EndsWith("/")?address:address+"/");
        graph=await BindReference(uri,graph,referencePath,cancel).ConfigureAwait(false);
        var msg="{\"client_id\":\""+Guid.NewGuid().ToString("N")+"\",\"prompt\":"+graph+"}";
        using(var result=await http.PostAsync(new Uri(uri,"prompt"),new StringContent(msg,Encoding.UTF8,"application/json"),cancel).ConfigureAwait(false))
        {
            string answer=await result.Content.ReadAsStringAsync().ConfigureAwait(false);
            if(!result.IsSuccessStatusCode)throw new InvalidDataException("ComfyUI 拒绝该工作流。"+answer.Substring(0,Math.Min(250,answer.Length)));
            var id=Field(Parse(answer),"prompt_id")?.Value;
            if(string.IsNullOrEmpty(id))throw new InvalidDataException("ComfyUI 未返回作业编号。");
            while(true)
            {
                await Task.Delay(800,cancel).ConfigureAwait(false);
                using(var response=await http.GetAsync(new Uri(uri,"history/"+Uri.EscapeDataString(id)),cancel).ConfigureAwait(false))
                {
                    response.EnsureSuccessStatusCode();
                    var job=Field(Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false)),id);
                    if(job==null)continue;
                    if(Field(Field(job,"status"),"status_str")?.Value=="error")throw new InvalidDataException("ComfyUI 作业失败，请检查工作流所需模型与节点。");
                    var outputs=Field(job,"outputs");
                    var images=outputs?.Elements().SelectMany(o=>Field(o,"images")?.Elements()??Enumerable.Empty<XElement>());
                    var img=images?.LastOrDefault(x=>Field(x,"type")?.Value=="output")??images?.LastOrDefault();
                    if(img==null)throw new InvalidDataException("工作流未输出参考图，请使用 SaveImage 输出节点。");
                    string FileField(string n)=>Uri.EscapeDataString(Field(img,n)?.Value??"");
                    var target=new Uri(uri,"view?filename="+FileField("filename")+"&subfolder="+FileField("subfolder")+"&type="+FileField("type"));
                    using(var file=await http.GetAsync(target,cancel).ConfigureAwait(false))
                    {
                        file.EnsureSuccessStatusCode();return await file.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                    }
                }
            }
        }
    }
}
