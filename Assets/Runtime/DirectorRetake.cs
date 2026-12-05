using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using System.Xml.Linq;
using UnityEngine;

/* 一次局部改演持有选中的键及请求时的字段值。服务只能提议这些参数，采纳时再与当前现场比较。 */
internal sealed class DirectorRetake
{
    internal sealed class Field
    {
        internal string key,title;
        internal float before,min,max;
        internal bool integer;
        internal Func<float> read;
        internal Action<float> write;
    }
    internal sealed class Change
    {
        internal Field field;
        internal float value;
        internal bool accepted;
    }
    readonly DirectorProject owner;
    readonly CastActor actor;
    readonly ActionCue action;
    readonly FaceKey face;
    readonly PropHandoff transfer;
    readonly HandContactKey contact;
    readonly string contactActor,contactHand,partnerHand;
    internal readonly List<Field> fields=new List<Field>();
    internal readonly string context;
    internal DirectorRetake(DirectorProject doc,CastActor target,ActionCue clip,FaceKey key,PropHandoff handoff,string[] channels,HandContactKey touch=null)
    {
        owner=doc;actor=target;action=clip;face=key;transfer=handoff;contact=touch;
        int last=doc.duration-1;
        void Add(string name,string title,Func<float> read,Action<float> write,float min,float max,bool integer=false)
        {
            fields.Add(new Field{key=name,title=title,before=read(),read=read,write=write,min=min,max=max,integer=integer});
        }
        int frame;
        if(action!=null){
            frame=action.start;context="动作 "+action.clip+"，影响部位 "+action.Region;
            Add("start","起点（帧）",()=>action.start,v=>action.start=(int)v,0,last,true);
            Add("speed","源动作速度（倍）",()=>action.speed,v=>action.speed=v,.05f,6);
            Add("length","片段时长（帧）",()=>action.length,v=>action.length=(int)v,1,doc.duration,true);
        }else if(transfer!=null){
            frame=transfer.frame;context="递物给 "+doc.actors.Find(a=>a.id==transfer.receiver)?.name;
            Add("frame","交接时刻（帧）",()=>transfer.frame,v=>transfer.frame=(int)v,transfer.carryStart,last,true);
            Add("approach","提前伸手（帧）",()=>transfer.approach,v=>transfer.approach=(int)v,0,last,true);
            Add("release","收手时长（帧）",()=>transfer.release,v=>transfer.release=(int)v,0,last,true);
            Add("bodyWeight","身体参与权重",()=>transfer.bodyWeight,v=>transfer.bodyWeight=v,0,1);
        }else if(contact!=null){
            contactActor=contact.target;contactHand=contact.hand;partnerHand=contact.targetHand;
            frame=contact.start;
            context="与"+doc.actors.Find(a=>a.id==contact.target)?.name+"的手部表演，开始帧 "+frame+
                "，伸手 "+contact.fadeIn+" 帧，保持 "+contact.hold+" 帧，松手 "+contact.fadeOut+" 帧";
            Add("partnerGrip","本方握力",()=>contact.partnerGrip,v=>contact.partnerGrip=v,0,1);
            Add("targetGrip","对方握力",()=>contact.targetGrip,v=>contact.targetGrip=v,0,1);
            Add("gripRoll","沿对手掌面法线转腕（度）",()=>contact.gripRoll,v=>contact.gripRoll=v,-180,180);
            Add("partnerLoad","推拉幅度（正数拉近，负数推开）",()=>contact.partnerLoad,v=>contact.partnerLoad=v,-1,1);
            Add("loadDelay","从接触起点到开始发力（帧）",()=>contact.loadDelay,v=>contact.loadDelay=(int)v,0,
                Mathf.Max(0,contact.fadeIn+contact.hold-1),true);
        }else{
            frame=face.frame;context="面部表情";
            Add("frame","表情落点（帧）",()=>face.frame,v=>face.frame=(int)v,0,last,true);
            if(channels.Contains("smile"))Add("smile","微笑",()=>face.smile,v=>face.smile=v,0,1);
            if(channels.Contains("brow"))Add("brow","眉形",()=>face.brow,v=>face.brow=v,0,1);
            if(channels.Contains("mouth"))Add("mouth","张口",()=>face.mouth,v=>face.mouth=v,0,1);
            if(channels.Contains("blink"))Add("blink","闭眼",()=>face.blink,v=>face.blink=v,0,1);
        }
        var nearby=actor.actions.Where(a=>a.start<=frame+doc.fps && a.start+a.length>frame-doc.fps)
            .Take(4).Select(a=>a.clip+"@"+a.start);
        context+="；演员 "+actor.name+"；帧率 "+doc.fps+"；相邻动作 "+string.Join("、",nearby);
    }
    internal object Target=>(object)action??(object)face??(object)transfer??contact;
    internal bool Current(DirectorProject p)=>p==owner && p.actors.Contains(actor) &&
        (action!=null?actor.actions.Contains(action):face!=null?actor.face.Contains(face):
         contact!=null?p.contacts.Contains(contact)&&contact.actor==actor.id&&contact.target==contactActor&&contact.actorTarget&&
                       contact.orientToSurface&&contact.hand==contactHand&&contact.targetHand==partnerHand:p.handoffs.Contains(transfer));
    internal string Problem(DirectorProject p,Change edit)
    {
        if(!Current(p))return "该段表演已替换，请重新生成。";
        var f=edit.field;float v=edit.value;
        if(f.read()!=f.before)return "这个数值已被手动修改。";
        if(v<f.min||v>f.max||float.IsNaN(v)||float.IsInfinity(v)||f.integer&&v!=(int)v)return "超出此字段的可用范围。";
        if(action!=null && (f.key=="start"&&v+action.length>p.duration || f.key=="length"&&v+action.start>p.duration))
            return "这项修改会超出作品结尾。";
        if(face!=null && f.key=="frame" && actor.face.Any(k=>k!=face&&k.frame==(int)v))return "该帧已有表情键。";
        if(contact!=null && f.key=="loadDelay" && v>=contact.fadeIn+contact.hold)return "发力帧超出当前接触区间。";
        if(transfer!=null && f.key=="frame" && (v<transfer.carryStart||v>=p.duration||transfer.carryEnd>=0&&v>=transfer.carryEnd))
            return "该帧在持有区间外。";
        return "";
    }
    internal int PreviewFrame(int playhead,Change edit)
    {
        if(action!=null)return Mathf.Clamp(playhead>action.start&&playhead<action.start+action.length?playhead:action.start+action.length/2,0,owner.duration-1);
        if(contact!=null)return Mathf.Clamp(playhead,contact.start+contact.fadeIn,contact.start+contact.Length-1);
        return face!=null?face.frame:transfer.frame-transfer.approach/2;
    }
    internal void PerformanceRange(Change edit,out int first,out int last)
    {
        if(action!=null){
            first=action.start;last=first+action.length-1;
            if(edit.field.key=="start"){first=Mathf.Min(first,(int)edit.value);last=Mathf.Max(last,(int)edit.value+action.length-1);}
            if(edit.field.key=="length")last=Mathf.Max(last,first+(int)edit.value-1);
        }else if(contact!=null){first=contact.start;last=first+contact.Length-1;}
        else if(transfer!=null){
            int mark=edit.field.key=="frame"?(int)edit.value:transfer.frame;
            first=Mathf.Min(mark,transfer.frame)-Mathf.Max(transfer.approach,edit.field.key=="approach"?(int)edit.value:0);
            last=Mathf.Max(mark,transfer.frame)+Mathf.Max(transfer.release,edit.field.key=="release"?(int)edit.value:0);
        }else{
            int mark=edit.field.key=="frame"?(int)edit.value:face.frame;
            first=Mathf.Min(mark,face.frame);last=Mathf.Max(mark,face.frame);
        }
        if(contact!=null || transfer!=null){
            string partner=contact!=null?contact.target:transfer.receiver;
            DirectorApp.BodyReviewRange(owner,actor.id,partner,ref first,ref last);
            return;
        }
        int handles=Mathf.Max(1,owner.fps/2);
        first=Mathf.Max(0,first-handles);last=Mathf.Min(owner.duration-1,last+handles);
    }
    internal DirectorProject PreviewCopy(Change change)
    {
        // 在同一次主线程调用中取建议的快照并还原现场。逐帧预演只读副本。
        var restore=SaveField(change);
        try{Write(change);return JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(owner));}
        finally{restore();}
    }
    internal void Write(Change change)
    {
        change.field.write(change.value);
        if(face!=null && change.field.key!="frame")face.driveMappedFaces=true;
    }
    internal Action SaveField(Change change)
    {
        float original=change.field.read();bool mapped=face!=null&&face.driveMappedFaces;
        return ()=>{change.field.write(original);if(face!=null)face.driveMappedFaces=mapped;};
    }
}

internal static class RetakeService
{
    [Serializable] class Message {public string role,content;}
    [Serializable] class Format {public string type="json_object";}
    [Serializable] class Request
    {
        public string model;public Message[] messages;
        public int max_tokens=300;public float temperature=0;public Format response_format=new Format();
    }
    static readonly HttpClient http=new HttpClient{Timeout=TimeSpan.FromSeconds(90)};
    internal static XElement Parse(string json)
    {
        using(var stream=new MemoryStream(Encoding.UTF8.GetBytes(json)))
        using(var reader=JsonReaderWriterFactory.CreateJsonReader(stream,XmlDictionaryReaderQuotas.Max))return XElement.Load(reader);
    }
    internal static async Task<List<DirectorRetake.Change>> Ask(string endpoint,string model,string key,
        DirectorRetake target,string direction,CancellationToken cancel)
    {
        if(string.IsNullOrWhiteSpace(model)||string.IsNullOrWhiteSpace(direction))throw new InvalidDataException("请填写模型名和改演要求。");
        string system="你是动画导演助理。仅针对下述选中片段给出最小字段改动，输出 JSON 对象，格式为 {\"changes\":[{\"field\":\"字段名\",\"value\":新数值}]}。"
            +"value 为绝对值，只能写给出的字段。指令含糊时可给保守的建议，无法满足用空数组。晚伸手仅平移动作 start；伸手慢一点只降低 speed；表情变化选相应通道。"
            +"若选中双人递物，frame 是接稳时刻，approach 是提前伸手的帧数，release 是收手帧数。"
            +"双人手部表演中，partnerGrip 属于主动演员，targetGrip 属于对方。partnerLoad 正数拉近、负数推开，loadDelay 从接触开始计帧。保住无关字段。";
        string values=string.Join("\n",target.fields.Select(f=>string.Format(CultureInfo.InvariantCulture,"{0}: {1} = {2:R}，范围 {3}…{4}",f.key,f.title,f.before,f.min,f.max)));
        var content=JsonUtility.ToJson(new Request{model=model,messages=new[]{new Message{role="system",content=system},
            new Message{role="user",content=target.context+"\n"+values+"\n导演要求："+direction}}});
        var text=await Chat(endpoint,key,content,cancel).ConfigureAwait(false);
        var changes=Parse(text).Element("changes");
        if((string)changes?.Attribute("type")!="array")throw new InvalidDataException("服务回复缺少 changes 数组。");
        var list=new List<DirectorRetake.Change>();
        foreach(var item in changes.Elements()){
            string name=item.Element("field")?.Value;
            var field=target.fields.Find(f=>f.key==name);
            if(field==null||list.Any(c=>c.field==field)||!float.TryParse(item.Element("value")?.Value,NumberStyles.Float,
                CultureInfo.InvariantCulture,out float v)||float.IsNaN(v)||float.IsInfinity(v))
                throw new InvalidDataException("服务返回了不属于所选轨道的字段或无效数值。");
            if(v!=field.before)list.Add(new DirectorRetake.Change{field=field,value=v});
        }
        return list;
    }

    internal static async Task<string> Chat(string endpoint,string key,string content,CancellationToken cancel)
    {
        var url=new Uri(endpoint,UriKind.Absolute);
        if(url.Scheme!="https" && (url.Scheme!="http"||!url.IsLoopback&& !string.IsNullOrEmpty(key)))
            throw new InvalidDataException("请使用 HTTP(S) 服务地址，向远程服务发送密钥时使用 HTTPS。");
        using(var request=new HttpRequestMessage(HttpMethod.Post,url)){
            if(!string.IsNullOrEmpty(key))request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",key);
            request.Content=new StringContent(content,Encoding.UTF8,"application/json");
            using(var response=await http.SendAsync(request,cancel).ConfigureAwait(false)){
                response.EnsureSuccessStatusCode();
                var result=Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
                string text=result.Element("choices")?.Elements().FirstOrDefault()?.Element("message")?.Element("content")?.Value;
                if(string.IsNullOrWhiteSpace(text))throw new InvalidDataException("服务没有返回可读的修改建议。");
                text=text.Trim();
                if(text.StartsWith("```json",StringComparison.OrdinalIgnoreCase)&&text.EndsWith("```",StringComparison.Ordinal) && text.Length>=10)
                    text=text.Substring(7,text.Length-10).Trim();
                return text;
            }
        }
    }
}
