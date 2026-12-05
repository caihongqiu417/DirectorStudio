using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Xml.Linq;
using UnityEngine;

/* 每张图和角色沿用草案内的稳定编号。服务给出的建议先留在内存，导演逐镜采用后才改变草案。 */
internal sealed class SceneBoardVision
{
    [Serializable] sealed class TextPart { public string type="text",text; }
    [Serializable] sealed class ImagePart { public string type="image_url";public ImageUrl image_url; }
    [Serializable] sealed class ImageUrl {public string url;}
    sealed class Message
    {
        internal string role="user";
        readonly List<string> parts=new List<string>();
        internal void Text(string text)=>parts.Add(JsonUtility.ToJson(new TextPart{text=text}));
        internal void Image(string url)=>parts.Add(JsonUtility.ToJson(new ImagePart{image_url=new ImageUrl{url=url}}));
        internal string Json()=>"{\"role\":"+Quoted(role)+",\"content\":["+string.Join(",",parts)+"]}";
    }
    [Serializable] sealed class Request
    {
        public string model;
        public int max_tokens;
        public float temperature=0;
    }
    internal sealed class Line {internal string actor,text;}
    internal sealed class Suggestion
    {
        internal string id,title,evidence,framing,script;
        internal int frames;
        internal readonly List<BoardFoot> feet=new List<BoardFoot>();
        internal readonly List<Line> lines=new List<Line>();
        internal bool accepted,useFeet;
    }

    readonly SceneBoardDraft owner;
    readonly string first,second,firstName,secondName;
    readonly int fps;
    readonly string brief;
    readonly string[] ids,labels;
    readonly List<string> scripts=new List<string>(),marks=new List<string>();
    bool HasPair=>firstName!=null&&secondName!=null&&first!=second;
    readonly Dictionary<string,string> originals=new Dictionary<string,string>();
    readonly Message user=new Message();

    internal SceneBoardVision(DirectorProject project,string projectPath,SceneBoardDraft draft,string brief)
    {
        if(draft.panels.Count==0)throw new InvalidOperationException("先加入分镜图。");
        first=draft.first;second=draft.second;fps=project.fps;owner=draft;this.brief=brief;
        ids=draft.panels.Select(p=>p.id).ToArray();
        labels=Enumerable.Range(1,ids.Length).Select(i=>"图"+i).ToArray();
        firstName=project.actors.Find(a=>a.id==first)?.name;secondName=project.actors.Find(a=>a.id==second)?.name;
        foreach(var panel in draft.panels){
            originals.Add(panel.id,JsonUtility.ToJson(panel));
            string marked=string.Join("，",panel.board.feet.Select(f=>string.Format(CultureInfo.InvariantCulture,
                "{0}({1:F3},{2:F3})",f.actor==first?"甲":f.actor==second?"乙":f.actorName,f.uv.x,f.uv.y)));
            string label=labels[scripts.Count];
            scripts.Add(panel.script);marks.Add(marked);
            user.Text(label+"，图板 id="+panel.id);
            string path=LookReferences.Resolve(panel.board.image,projectPath);
            user.Image(ReadImage(panel.board,path));
        }
        user.Text("What is the main subject in each image? Write one concrete Chinese sentence per image in description, stating visible colors and details. feetVisible means human feet are visible. For every person whose feet are visible, locate both boots together in this image: output the boots' bbox_2d as [x1,y1,x2,y2] in normalized 0 to 1000 coordinates and describe the person's clothing. Use an empty candidates array for all other images.");
    }

    static string ReadImage(ConceptBoard board,string file)
    {
        byte[] bytes=File.ReadAllBytes(file);
        int longest=Math.Max(board.imageWidth,board.imageHeight);
        if(longest<=896)return "data:image/png;base64,"+Convert.ToBase64String(bytes);

        // 保留原图和标定。只缩小送给模型的副本，归一化脚点在两幅图中相同。
        var source=new Texture2D(2,2,TextureFormat.RGBA32,false);
        int w=Mathf.Max(1,Mathf.RoundToInt(896f*board.imageWidth/longest)),h=Mathf.Max(1,Mathf.RoundToInt(896f*board.imageHeight/longest));
        var small=new Texture2D(w,h,TextureFormat.RGB24,false);
        var old=RenderTexture.active;
        var target=RenderTexture.GetTemporary(w,h,0,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        try{
            if(!source.LoadImage(bytes))throw new InvalidDataException("分镜 PNG 解码失败。");
            Graphics.Blit(source,target);
            RenderTexture.active=target;small.ReadPixels(new Rect(0,0,w,h),0,0);
            small.Apply();
            return "data:image/jpeg;base64,"+Convert.ToBase64String(small.EncodeToJPG(90));
        }finally{
            RenderTexture.active=old;RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.Destroy(small);UnityEngine.Object.Destroy(source);
        }
    }

    // JSON Schema 的键均由这里生成。可编辑的剧本、服务名和图片仍由 JsonUtility 正常编码。
    const string StringField="{\"type\":\"string\"}";
    static string Quoted(string value)=>"\""+value+"\"";
    static string Choice(IEnumerable<string> choices)=>"{\"type\":\"string\",\"enum\":["+string.Join(",",choices.Select(Quoted))+"]}";
    static string ArrayOf(string field)=>"{\"type\":\"array\",\"items\":"+field+"}";
    static string ObjectOf(params (string name,string field)[] fields)
    {
        return "{\"type\":\"object\",\"properties\":{"+string.Join(",",fields.Select(f=>Quoted(f.name)+":"+f.field))+
            "},\"required\":["+string.Join(",",fields.Select(f=>Quoted(f.name)))+"],\"additionalProperties\":false}";
    }
    string RequestJson(string model,string instructions,Message message,string schema)
    {
        var system=new Message{role="system"};system.Text(instructions);
        var request=new Request{model=model,max_tokens=Math.Min(8192,256+384*ids.Length)};
        var json=JsonUtility.ToJson(request);
        return json.Substring(0,json.Length-1)+",\"messages\":["+system.Json()+","+message.Json()+"],\"response_format\":{\"type\":\"json_schema\",\"json_schema\":{\"name\":\"scene_board\",\"strict\":true,\"schema\":"+schema+"}}}";
    }
    internal async Task<List<Suggestion>> Ask(string endpoint,string model,string key,CancellationToken cancel)
    {
        if(string.IsNullOrWhiteSpace(model))throw new InvalidDataException("请填写视觉模型名。");
        const string box="{\"type\":\"array\",\"items\":{\"type\":\"integer\",\"minimum\":0,\"maximum\":1000},\"minItems\":4,\"maxItems\":4}";
        string feet=ArrayOf(ObjectOf(("appearance",StringField),("bbox_2d",box)));
        string view=ObjectOf(("description",StringField),("feetVisible","{\"type\":\"boolean\"}"),("candidates",feet));
        string vision=RequestJson(model,"逐张查看图像，用中文写出主体、服饰、物件与环境的可见事实。只标出能看见的脚。",user,
            ObjectOf(labels.Select(label=>(label,view)).ToArray()));
        var observations=RetakeService.Parse(await RetakeService.Chat(endpoint,key,vision,cancel).ConfigureAwait(false));

        var descriptions=new List<string>();var controls=new List<(string name,string field)>();
        var visibleFeet=new List<List<Vector2>>();
        foreach(var label in labels){
            var observation=Property(observations,label);
            string description=observation?.Element("description")?.Value;
            if(string.IsNullOrWhiteSpace(description))throw new InvalidDataException("模型回复缺少 "+label+" 的画面描述。");
            var candidates=new List<Vector2>();var notes=new List<string>();
            if(HasPair&&observation.Element("feetVisible")?.Value=="true"){
                foreach(var candidate in Items(observation,"candidates")){
                    var corners=Items(candidate,"bbox_2d").Select(v=>int.TryParse(v.Value,out int n)?n:-1).ToArray();
                    if(corners.Length!=4||corners.Any(v=>v<0||v>1000)||corners[0]>=corners[2]||corners[1]>=corners[3])continue;
                    // Qwen 视觉定位采用 0–1000；靴子框底边的中点作为待核对的落脚位置。
                    float x=(corners[0]+corners[2])*.0005f,y=corners[3]*.001f;
                    candidates.Add(new Vector2(x,y));
                    notes.Add(string.Format(CultureInfo.InvariantCulture,"标记{0}={1}({2:F3},{3:F3})",candidates.Count,candidate.Element("appearance")?.Value,x,y));
                }
            }
            string authored=marks[visibleFeet.Count];
            descriptions.Add(label+"："+description+" "+string.Join("，",notes)+(authored.Length>0?"。人工脚点："+authored:""));
            visibleFeet.Add(candidates);
            var fields=new List<(string,string)>{("title",StringField),("framing",Choice(HasPair?new[]{"board","pair","first","second"}:new[]{"board"})),
                ("seconds","{\"type\":\"number\",\"exclusiveMinimum\":0}")};
            if(candidates.Count>0)fields.Add(("feet",ArrayOf(ObjectOf(("actor",Choice(new[]{"甲","乙"})),("mark",Choice(notes.Select((n,i)=>"标记"+(i+1))))))));
            controls.Add((label,ObjectOf(fields.ToArray())));
        }
        var plan=new Message();
        var context="甲="+firstName+" (id="+first+")，乙="+secondName+" (id="+second+")。实拍观察记录：\n"+string.Join("\n",descriptions)+
            "\n导演给的剧本："+brief+"\n"+string.Join("\n",scripts.Select((s,i)=>string.IsNullOrWhiteSpace(s)?"":labels[i]+" 已有台词："+s))+
            "\n先复制每句台词，判断谁说的，再据实物或人物匹配到一张图。注意图号可能与剧本顺序不同。每句只用一次。然后依次为各图起中文标题并决定时长和机位。"+
            "普通镜头可停留2至4秒。需要保留图中构图时选 board；pair 双人，first 甲反打，second 乙反打。每个脚点标记只有和指定演员对应时才选用。";
        plan.Text(context);
        var framePlan=ObjectOf(controls.ToArray());
        string dialogue=ArrayOf(ObjectOf(("text",StringField),("actor",Choice(new[]{"甲","乙"})),("shot",Choice(labels))));
        string layout=HasPair?ObjectOf(("dialogue",dialogue),("shots",framePlan)):ObjectOf(("shots",framePlan));
        var encoded=RequestJson(model,"为分镜绑定台词、镜头。没有对白就用空数组。",plan,layout);
        var result=RetakeService.Parse(await RetakeService.Chat(endpoint,key,encoded,cancel).ConfigureAwait(false));
        return ReadResult(result,observations,visibleFeet);
    }
    // JsonReaderWriterFactory 会将部分 JSON 属性名写进 item 属性。
    static XElement Property(XElement obj,string name)=>obj?.Elements().FirstOrDefault(e=>(e.Attribute("item")?.Value??e.Name.LocalName)==name);

    static IEnumerable<XElement> Items(XElement item,string field)
    {
        var array=item.Element(field);
        if((string)array?.Attribute("type")!="array")throw new InvalidDataException("模型回复缺少 "+field+" 数组。");
        return array.Elements();
    }
    static float Number(XElement item,string field)
    {
        if(!float.TryParse(item.Element(field)?.Value,NumberStyles.Float,CultureInfo.InvariantCulture,out float value)||
            float.IsNaN(value)||float.IsInfinity(value))throw new InvalidDataException("模型回复中的 "+field+" 不是有效数字。");
        return value;
    }
    string ActorId(string role)
    {
        if(HasPair&&role=="甲")return first;
        if(HasPair&&role=="乙")return second;
        throw new InvalidDataException("模型引用了未选中的演员。");
    }
    List<Suggestion> ReadResult(XElement result,XElement observations,List<List<Vector2>> visibleFeet)
    {
        var list=new List<Suggestion>();
        for(int i=0;i<ids.Length;i++){
            var item=Property(result.Element("shots"),labels[i]);
            if(item==null)throw new InvalidDataException("服务未返回全部分镜。");
            var s=new Suggestion{id=ids[i],title=item.Element("title")?.Value,evidence=Property(observations,labels[i]).Element("description").Value,
                framing=item.Element("framing")?.Value,script=""};
            if(string.IsNullOrWhiteSpace(s.title)||s.framing!="board"&&(!HasPair||s.framing!="pair"&&s.framing!="first"&&s.framing!="second"))
                throw new InvalidDataException("模型没有返回可用的镜头名或机位。");
            float frames=Number(item,"seconds")*fps;
            if(frames<=0||frames>86400)throw new InvalidDataException("模型给出的镜头时长超出工程范围。");
            s.frames=Math.Max(1,(int)Math.Round(frames,MidpointRounding.AwayFromZero));
            if(visibleFeet[i].Count>0){
                var bindings=Items(item,"feet").Select(mark=>(actor:mark.Element("actor")?.Value,name:mark.Element("mark")?.Value)).Distinct().ToList();
                foreach(var binding in bindings){
                    string actor=ActorId(binding.actor),name=binding.name;
                    // 同一条重复回复合并。一个标记若分给两人，留给导演在原图上指出。
                    if(bindings.Count(m=>m.actor==binding.actor)!=1||bindings.Count(m=>m.name==name)!=1||
                        name==null||!name.StartsWith("标记",StringComparison.Ordinal)||!int.TryParse(name.Substring(2),out int index)||
                        index<1||index>visibleFeet[i].Count)continue;
                    s.feet.Add(new BoardFoot{actor=actor,actorName=actor==first?firstName:secondName,uv=visibleFeet[i][index-1]});
                }
            }
            list.Add(s);
        }
        if(HasPair){
            foreach(var line in Items(result,"dialogue")){
                int i=Array.IndexOf(labels,line.Element("shot")?.Value);
                string role=line.Element("actor")?.Value,words=line.Element("text")?.Value;
                if(i<0||string.IsNullOrWhiteSpace(words)||words.Contains("\n")||words.Contains("\r"))throw new InvalidDataException("模型返回了无效的台词或分镜。");
                list[i].lines.Add(new Line{actor=ActorId(role),text=words.Trim()});
            }
            foreach(var panel in list)panel.script=string.Join("\n",panel.lines.Select(l=>(l.actor==first?"甲：":"乙：")+l.text));
        }
        return list;
    }

    internal bool Adopt(SceneBoardDraft draft,Suggestion s)
    {
        var panel=draft.panels.Find(p=>p.id==s.id);
        if(draft!=owner||s.accepted||draft.first!=first||draft.second!=second||panel==null||JsonUtility.ToJson(panel)!=originals[s.id])return false;
        panel.title=s.title;panel.script=s.script;panel.framing=s.framing;panel.holdFrames=s.frames;
        if(s.useFeet){
            foreach(var foot in s.feet)if(!panel.board.feet.Any(f=>f.actor==foot.actor))panel.board.feet.Add(foot);
        }
        s.accepted=true;return true;
    }
}
