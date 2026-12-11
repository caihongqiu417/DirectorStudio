using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

/* 副导演：把一句话变成一份可以逐项采用的草案。
   草案里的每一步都落到 DirectorApp 的对战编辑动作上，和手动操作是同一条路，可以撤销。
   填了密钥就问模型，没填或出错时用内置规则，断网也能起草。 */
internal static class DirectorAI
{
    public sealed class Step { public string label; public Action<DirectorApp> apply; }
    public sealed class Plan { public readonly List<Step> steps=new List<Step>(); public string note; public bool fromModel; }

    // 模型和内置规则都产出同一种动作，再统一编成草案
    [Serializable] public sealed class Act
    {
        public string op="";       // open 开场 / beat 排一招 / change 改一招 / remove 删一招 / clear 清空 / stage 换场地
        public string by="";       // 出手的人：first、second，或演员名字
        public string move="";     // 招式编号
        public string skill="";    // fire thunder frost wind gold；none 表示去掉
        public string camera="";   // wide close low orbit top shoulder
        public string outcome="";  // hit dodge miss
        public string place="";    // Arena Studio Harbor
        public string time="";     // day dusk night
        public string rain="";     // on off
        public string ranged="";   // on off
        public string form="";     // 技能样式：melee orb wave strike pillar spikes tornado
        public float power;        // 0 表示不改；change 时是新值
        public float pace;         // 0 表示不改；大于 1 更慢
        public int beat;           // 改第几招，从 1 数；0 表示当前选中的那一招
        public int shift;          // 起始帧挪动多少，正数更晚
    }
    [Serializable] sealed class ActList { public List<Act> actions=new List<Act>(); public string note=""; }

    const string AnthropicUrl="https://api.anthropic.com/v1/messages";
    public static string Endpoint=PlayerPrefs.GetString("director.ai.url",AnthropicUrl);
    public static string Model=PlayerPrefs.GetString("director.ai.model","claude-opus-5-5");
    public static string Key=Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY")??"";
    static readonly HttpClient http=new HttpClient{Timeout=TimeSpan.FromSeconds(120)};
    static readonly ConcurrentQueue<Action> finished=new ConcurrentQueue<Action>();

    public static void Configure(string url,string model,string key)
    {
        Endpoint=string.IsNullOrWhiteSpace(url)?AnthropicUrl:url.Trim();Model=string.IsNullOrWhiteSpace(model)?"claude-opus-5-5":model.Trim();Key=(key??"").Trim();
        PlayerPrefs.SetString("director.ai.url",Endpoint);PlayerPrefs.SetString("director.ai.model",Model);
    }
    // 网络回复在后台线程回来，由界面每帧取到主线程执行
    public static void Pump(){while(finished.TryDequeue(out var action))action();}

    public static void Draft(DirectorApp app,string text,string selectedBeat,Action<Plan> done)
    {
        bool local=Uri.TryCreate(Endpoint,UriKind.Absolute,out var uri) && uri.IsLoopback;
        if(string.IsNullOrEmpty(Key) && !local){done(Compile(app,Rules(app,text,selectedBeat),selectedBeat,false,null));return;}
        string system=SystemPrompt(app,selectedBeat);
        Task.Run(async()=>{
            ActList reply=null;string failure=null;
            try{
                string json=local?await RetakeService.Chat(Endpoint,Key,OpenAiBody(system,text),CancellationToken.None).ConfigureAwait(false)
                    :await Claude(system,text).ConfigureAwait(false);
                reply=JsonUtility.FromJson<ActList>(json);
            }catch(Exception e){failure=e.Message;}
            finished.Enqueue(()=>{
                if(reply==null || reply.actions==null){
                    var fallback=Compile(app,Rules(app,text,selectedBeat),selectedBeat,false,null);
                    fallback.note="模型没有回复（"+failure+"），已改用内置规则";done(fallback);return;
                }
                done(Compile(app,reply.actions,selectedBeat,true,reply.note));
            });
        });
    }

    // ---------- 模型 ----------
    static string Quote(string s)
    {
        var b=new StringBuilder("\"");
        foreach(char c in s??""){
            switch(c){
                case '"':b.Append("\\\"");break;case '\\':b.Append("\\\\");break;case '\n':b.Append("\\n");break;
                case '\r':b.Append("\\r");break;case '\t':b.Append("\\t");break;
                default:if(c<32)b.Append("\\u").Append(((int)c).ToString("x4"));else b.Append(c);break;
            }
        }
        return b.Append('"').ToString();
    }
    static string SystemPrompt(DirectorApp app,string selectedBeat)
    {
        var p=app.Project;var b=new StringBuilder();
        b.Append("你是武打戏的副导演。把导演的一句话拆成编辑动作，只输出 JSON：{\"actions\":[...],\"note\":\"一句话说明\"}。\n");
        b.Append("每个动作的字段：op（open 开场摆好两人和场地 / beat 排一招 / change 改已有的一招 / remove 删一招 / clear 清空 / stage 换场地）、")
         .Append("by（first 或 second，或演员名字）、move（招式编号）、skill（fire thunder frost wind gold，none 去掉）、camera（wide close low orbit top shoulder）、")
         .Append("outcome（hit block dodge miss）、place（Arena Studio Harbor）、time（day dusk night）、rain（on off）、ranged（on off）、")
         .Append("form（技能样式，可与任何元素搭配：melee 近身附魔、orb 飞弹、wave 剑气、strike 落雷、pillar 光柱、spikes 冰锥、tornado 旋风）、")
         .Append("power（0.6–2，1.5 以上会把对手打倒）、pace（出手快慢，1 正常，更大更慢）、beat（改第几招，从 1 数，0 是当前选中的）、shift（起始帧挪多少，正数更晚）。\n")
         .Append("不用的字符串字段填空串，不用的数字填 0。\n")
         .Append("「晚两帧」只改 shift；「慢一点」只改 pace；两者不要混用。一招接一招时不用给帧号，系统会接在后面。\n")
         .Append("打戏要有来有回：攻守交替，轻重有别，把最重的一招留在最后，每场只挑一两招加技能和特别的机位。\n招式表：");
        foreach(var m in FightLibrary.All)if(m.IsAttack)b.Append(m.id).Append('=').Append(m.name).Append(m.weapon?"(持刃)":"").Append("；");
        b.Append("\n现场：");
        if(p.actors.Count<2)b.Append("还没有两名演员，需要先 open。");
        for(int i=0;i<Mathf.Min(2,p.actors.Count);i++)b.Append(i==0?"first=":"second=").Append(p.actors[i].name).Append("；");
        var ordered=p.fight.OrderBy(x=>x.frame).ToList();
        for(int i=0;i<ordered.Count;i++){
            var beat=ordered[i];
            b.Append("\n第").Append(i+1).Append("招 帧").Append(beat.frame).Append(' ').Append(app.FightActor(beat.attacker)?.name).Append(" 用 ").Append(beat.move)
             .Append(" 力度").Append(beat.power.ToString("0.0",CultureInfo.InvariantCulture)).Append(beat.id==selectedBeat?"（当前选中）":"");
        }
        return b.ToString();
    }
    static string Schema()
    {
        string[] text={"op","by","move","skill","camera","outcome","place","time","rain","ranged","form"};
        string[] number={"power","pace"};string[] whole={"beat","shift"};
        var props=new List<string>();
        foreach(string k in text)props.Add(Quote(k)+":{\"type\":\"string\"}");
        foreach(string k in number)props.Add(Quote(k)+":{\"type\":\"number\"}");
        foreach(string k in whole)props.Add(Quote(k)+":{\"type\":\"integer\"}");
        string required=string.Join(",",text.Concat(number).Concat(whole).Select(Quote));
        string action="{\"type\":\"object\",\"properties\":{"+string.Join(",",props)+"},\"required\":["+required+"],\"additionalProperties\":false}";
        return "{\"type\":\"object\",\"properties\":{\"actions\":{\"type\":\"array\",\"items\":"+action+"},\"note\":{\"type\":\"string\"}},\"required\":[\"actions\",\"note\"],\"additionalProperties\":false}";
    }
    // Claude Messages API。Unity 里装不了官方的 .NET SDK 包，这里按文档直接发请求。
    static async Task<string> Claude(string system,string text)
    {
        string body="{\"model\":"+Quote(Model)+",\"max_tokens\":16000,\"fallbacks\":\"default\",\"system\":"+Quote(system)+
            ",\"output_config\":{\"effort\":\"low\",\"format\":{\"type\":\"json_schema\",\"schema\":"+Schema()+"}},"+
            "\"messages\":[{\"role\":\"user\",\"content\":"+Quote(text)+"}]}";
        using(var request=new HttpRequestMessage(HttpMethod.Post,Endpoint)){
            request.Headers.Add("x-api-key",Key);request.Headers.Add("anthropic-version","2026-10-21");
            request.Headers.Add("anthropic-beta","server-side-fallback-2026-07-01");
            request.Content=new StringContent(body,Encoding.UTF8,"application/json");
            using(var response=await http.SendAsync(request).ConfigureAwait(false)){
                string raw=await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                if(!response.IsSuccessStatusCode)throw new InvalidDataException("服务返回 "+(int)response.StatusCode);
                var result=RetakeService.Parse(raw);
                if(result.Element("stop_reason")?.Value=="refusal")throw new InvalidDataException("模型没有接这个请求");
                foreach(var block in result.Element("content")?.Elements()??Enumerable.Empty<System.Xml.Linq.XElement>())
                    if(block.Element("type")?.Value=="text")return block.Element("text")?.Value??"";
                throw new InvalidDataException("回复里没有文字");
            }
        }
    }
    // 本机模型走 OpenAI 兼容的接口
    static string OpenAiBody(string system,string text)=>
        "{\"model\":"+Quote(Model)+",\"temperature\":0.3,\"max_tokens\":2000,\"response_format\":{\"type\":\"json_object\"},\"messages\":[{\"role\":\"system\",\"content\":"+
        Quote(system)+"},{\"role\":\"user\",\"content\":"+Quote(text)+"}]}";

    // ---------- 内置规则 ----------
    static readonly (string words,string move,string skill,string form)[] Vocabulary={
        ("落雷|雷击|天雷","cast_simple","thunder","strike"),("光柱|天罚","cast_double","gold","pillar"),
        ("冰锥|冰刺|地刺","cast_double","frost","spikes"),("龙卷|旋风术|风暴","cast_double","wind","tornado"),
        ("剑气|斩击波|气刃","blade_cut","gold","wave"),("放雷|雷电|闪电","cast_simple","thunder","orb"),
        ("火球|放火|喷火","cast_simple","fire","orb"),("冰箭|放冰","cast_simple","frost","orb"),("风刃|放风","sword_a","wind","wave"),
        ("连打|连击|连环|组合拳","combo_box_b","",""),("连斩|连砍","sword_d","",""),("劈|力劈","sword_c","",""),("回斩","sword_b","",""),("砍|斩|挥剑|拔剑|一刀|一剑","blade_draw","",""),
        ("飞踢","kick_jump","",""),("旋踢|回旋","kick_spin","",""),("扫腿|高扫|鞭腿","kick_round_r","",""),
        ("侧踹|侧踢","kick_side_r","",""),("前蹬|蹬","kick_front_r","",""),("踢|一脚","snap_kick","",""),
        ("冲拳|冲过去|冲上去","punch_lunge_r","",""),("左拳|刺拳","punch_l","",""),("拳|出手|打","cross","","")};
    static readonly string[] Rotation={"punch_l","kick_r","punch_r","kick_round_r","kick_l","punch_lunge_r","kick_r2","kick_side_r"};
    static int Number(string s)
    {
        if(int.TryParse(s,out int n))return n;
        int at="零一二三四五六七八九十".IndexOf(s.Length>0?s[0]:' ');
        return s=="两"?2:at;
    }
    static string Camera(string t)=>Regex.IsMatch(t,"近景|特写")?"close":Regex.IsMatch(t,"低机位|仰拍")?"low":t.Contains("环绕")?"orbit":t.Contains("俯拍")?"top":t.Contains("过肩")?"shoulder":t.Contains("全景")?"wide":"";
    static string Element(string t)=>t.Contains("火")?"fire":t.Contains("雷")||t.Contains("电")?"thunder":t.Contains("冰")?"frost":t.Contains("风")?"wind":t.Contains("金")?"gold":"";

    static List<Act> Rules(DirectorApp app,string text,string selectedBeat)
    {
        var acts=new List<Act>();var p=app.Project;
        string first=p.actors.Count>0?p.actors[0].name:"甲",second=p.actors.Count>1?p.actors[1].name:"乙";
        if(Regex.IsMatch(text,"(?i)layout|构图|2v2|多对多|小队|灵笼|斗破"))acts.Add(new Act{op="layout",place=text});
        else if(p.actors.Count<2 || Regex.IsMatch(text,"开场|来一场|打一场|开一场"))acts.Add(new Act{op="open"});
        var stage=new Act{op="stage"};
        if(Regex.IsMatch(text,"演武台|擂台"))stage.place="Arena";else if(text.Contains("摄影棚"))stage.place="Studio";else if(Regex.IsMatch(text,"海港|码头"))stage.place="Harbor";
        if(Regex.IsMatch(text,"夜|晚上"))stage.time="night";else if(text.Contains("白天"))stage.time="day";else if(Regex.IsMatch(text,"黄昏|傍晚"))stage.time="dusk";
        if(Regex.IsMatch(text,"不下雨|晴|雨停"))stage.rain="off";else if(text.Contains("雨"))stage.rain="on";
        if(stage.place!="" || stage.time!="" || stage.rain!="")acts.Add(stage);
        if(Regex.IsMatch(text,"清空|重来|全部删"))acts.Add(new Act{op="clear"});

        string Who(string clause,string fallback)
        {
            // 「把乙砍倒」里的乙是挨打的人，出手的是另一个
            if(Regex.IsMatch(clause,"把 *(乙|"+Regex.Escape(second)+")"))return "first";
            if(Regex.IsMatch(clause,"把 *(甲|"+Regex.Escape(first)+")"))return "second";
            if(clause.Contains(second) || Regex.IsMatch(clause,"乙|对手|对面|后者|另一"))return "second";
            if(clause.Contains(first) || clause.Contains("甲"))return "first";
            return fallback;
        }
        var rounds=Regex.Match(text,"(\\d+|[一二两三四五六七八九十])\\s*个?回合");
        if(rounds.Success){
            int n=Mathf.Clamp(Number(rounds.Groups[1].Value),1,12);
            string winner=Regex.IsMatch(text,"(乙|"+Regex.Escape(second)+").{0,4}(赢|胜)")?"second":Regex.IsMatch(text,"赢|胜|倒")?"first":"";
            int seed=Mathf.Abs(text.GetHashCode());
            for(int i=0;i<n;i++){
                bool last=i==n-1;string by=i%2==0?"first":"second";
                if(last && winner!="")by=winner;
                var act=new Act{op="beat",by=by,move=Rotation[(seed+i*3)%Rotation.Length],power=1+.08f*i};
                if(i==n/2)act.camera="close";
                if(i==0)act.move="combo_box_b";
                if(last){
                    // 句子里点名的技能单独排成一招，放在收尾之前
                    bool named=false;
                    foreach(string part in Regex.Split(text,"[，。；,;！!\n]|然后|接着|随后")){
                        foreach(var entry in Vocabulary){
                            if(entry.form=="" || !Regex.IsMatch(part,entry.words))continue;
                            acts.Add(new Act{op="beat",by=Who(part,by=="first"?"second":"first"),move=entry.move,skill=Element(part)!=""?Element(part):entry.skill,form=entry.form,
                                outcome=Regex.IsMatch(part,"闪开|躲开|躲过")?"dodge":"",camera="shoulder"});
                            named=true;break;
                        }
                    }
                    act.move=(seed&1)==0?"kick_spin":"kick_round_r";act.power=winner!=""?1.6f:1.3f;act.camera="low";act.skill=named?"":Element(text);
                }
                acts.Add(act);
            }
            return acts;
        }
        string previous="second";bool edited=false;
        foreach(string raw in Regex.Split(text,"[，。；,;！!\\n]|然后|接着|随后")){
            string clause=raw.Trim();if(clause.Length==0)continue;
            bool refersToSelection=Regex.IsMatch(clause,"这一招|这招|这一下|这一拳|这一脚|再重|再轻|一点|帧");
            (string words,string move,string skill,string form) found=default;
            foreach(var entry in Vocabulary)if(Regex.IsMatch(clause,entry.words)){found=entry;break;}
            if(found.move!=null && !(refersToSelection && selectedBeat!=null && !Regex.IsMatch(clause,"再来|加一|接"))){
                string by=clause.Contains("反击")||clause.Contains("还手")?(previous=="first"?"second":"first"):Who(clause,previous=="first"?"second":"first");
                var act=new Act{op="beat",by=by,move=found.move,skill=Element(clause)!=""?Element(clause):found.skill,form=found.form,camera=Camera(clause)};
                if(Regex.IsMatch(clause,"倒|击飞|踢飞|打飞|狠|重"))act.power=Regex.IsMatch(clause,"倒|飞")?1.6f:1.4f;
                else if(clause.Contains("轻"))act.power=.8f;
                if(Regex.IsMatch(clause,"闪开|躲开|躲过|被闪"))act.outcome="dodge";else if(Regex.IsMatch(clause,"挡住|格挡|架住|被挡"))act.outcome="block";else if(Regex.IsMatch(clause,"落空|打空"))act.outcome="miss";
                acts.Add(act);previous=by;continue;
            }
            // 没有新招式的句子：改上一招或当前选中的那一招
            var change=new Act{op="change",beat=acts.Any(a=>a.op=="beat")?-1:0};
            if(Regex.IsMatch(clause,"闪开|躲开|躲过"))change.outcome="dodge";
            if(Regex.IsMatch(clause,"挡住|格挡|架住"))change.outcome="block";
            if(Regex.IsMatch(clause,"落空|打空"))change.outcome="miss";
            if(Regex.IsMatch(clause,"命中|打中"))change.outcome="hit";
            if(Regex.IsMatch(clause,"重一点|更重|再重|加重|用力"))change.power=-1.3f;       // 负数表示在原值上乘
            if(Regex.IsMatch(clause,"轻一点|更轻|再轻"))change.power=-.75f;
            if(Regex.IsMatch(clause,"慢一点|慢点|放慢"))change.pace=-1.25f;
            if(Regex.IsMatch(clause,"快一点|快点|加快"))change.pace=-.8f;
            var late=Regex.Match(clause,"(晚|推后|延后)\\s*(\\d+|[一二两三四五六七八九十])\\s*帧");
            var early=Regex.Match(clause,"(早|提前)\\s*(\\d+|[一二两三四五六七八九十])\\s*帧");
            if(late.Success)change.shift=Number(late.Groups[2].Value);
            if(early.Success)change.shift=-Number(early.Groups[2].Value);
            if(Regex.IsMatch(clause,"换成|加上|带上|改成")||clause.Contains("技能"))change.skill=Element(clause);
            if(clause.Contains("远程"))change.ranged="on";
            change.camera=Camera(clause);
            if(Regex.IsMatch(clause,"删掉|去掉|不要")&&Regex.IsMatch(clause,"招|下|拳|脚")){acts.Add(new Act{op="remove",beat=change.beat});edited=true;continue;}
            if(change.outcome!=""||change.power!=0||change.pace!=0||change.shift!=0||change.skill!=""||change.ranged!=""||change.camera!=""){acts.Add(change);edited=true;}
        }
        return acts;
    }

    // ---------- 编成草案 ----------
    static Plan Compile(DirectorApp app,List<Act> acts,string selectedBeat,bool fromModel,string note)
    {
        var plan=new Plan{fromModel=fromModel,note=note};
        CastActor Actor(string by)
        {
            var p=app.Project;if(p.actors.Count==0)return null;
            if(by=="second" || by=="乙")return p.actors.Count>1?p.actors[1]:null;
            if(by=="first" || by=="甲" || string.IsNullOrEmpty(by))return p.actors[0];
            return p.actors.Find(a=>a.name==by)??p.actors.Find(a=>a.name.Contains(by))??p.actors[0];
        }
        string Name(string by)
        {
            var a=app.Project.actors.Count>=2?Actor(by):null;
            return a!=null?a.name:by=="second"?"乙":"甲";
        }
        string lastMade=null;
        FightBeat Target(int index)
        {
            if(index<0)return lastMade==null?null:app.FightBeatById(lastMade);
            if(index==0)return selectedBeat==null?null:app.FightBeatById(selectedBeat);
            var ordered=app.Project.fight.OrderBy(b=>b.frame).ToList();
            return index<=ordered.Count?ordered[index-1]:null;
        }
        void Options(FightBeat b,Act a)
        {
            if(a.power>0)b.power=a.power;else if(a.power<0)b.power*=-a.power;
            if(a.pace>0)b.pace=a.pace;else if(a.pace<0)b.pace=(b.pace<=0?1:b.pace)*-a.pace;
            if(a.skill=="none")b.skill="";else if(Array.IndexOf(DirectorApp.FightElements,a.skill)>0)b.skill=a.skill;
            if(a.camera=="wide")b.camera="";else if(Array.IndexOf(DirectorApp.FightCameras,a.camera)>0)b.camera=a.camera;
            if(a.outcome=="hit"||a.outcome=="dodge"||a.outcome=="miss"||a.outcome=="block")b.outcome=a.outcome;
            if(a.ranged=="on"){b.ranged=true;if(string.IsNullOrEmpty(b.skill))b.skill="thunder";}else if(a.ranged=="off"){b.ranged=false;b.form="";}
            if(a.form=="melee"){b.form="";b.ranged=false;}else if(Array.IndexOf(DirectorApp.FightForms,a.form)>0){b.form=a.form;b.ranged=true;if(string.IsNullOrEmpty(b.skill))b.skill="thunder";}
            b.frame+=a.shift;
        }
        string Extras(Act a)
        {
            var parts=new List<string>();
            if(a.power>0)parts.Add("力度 "+a.power.ToString("0.0"));else if(a.power<0)parts.Add(a.power<-1?"更重":"更轻");
            if(a.pace>0)parts.Add("快慢 "+a.pace.ToString("0.0"));else if(a.pace<0)parts.Add(a.pace<-1?"放慢":"加快");
            if(a.shift!=0)parts.Add((a.shift>0?"晚 ":"早 ")+Mathf.Abs(a.shift)+" 帧");
            if(a.skill=="none")parts.Add("去掉技能");else if(Array.IndexOf(DirectorApp.FightElements,a.skill)>0)parts.Add(DirectorApp.FightElementName(a.skill)+"系技能");
            if(Array.IndexOf(DirectorApp.FightForms,a.form)>0)parts.Add(DirectorApp.FightFormName(a.form));else if(a.ranged=="on")parts.Add("远程");
            if(a.outcome=="dodge")parts.Add("被闪开");else if(a.outcome=="block")parts.Add("被格挡");else if(a.outcome=="miss")parts.Add("落空");else if(a.outcome=="hit")parts.Add("命中");
            if(a.camera=="wide"||Array.IndexOf(DirectorApp.FightCameras,a.camera)>0)parts.Add(DirectorApp.FightCameraName(a.camera=="wide"?"":a.camera));
            return parts.Count==0?"":"　"+string.Join("，",parts);
        }
        foreach(var act in acts){
            var a=act;
            switch(a.op){
                case "layout":plan.steps.Add(new Step{label="生成多对多 Layout（角色阵容、场景物件、机位与首尾帧构图板）",apply=x=>x.DraftLayoutFromPrompt(a.place)});break;
                case "open":plan.steps.Add(new Step{label="开场：两名演员，演武台，夜雨",apply=x=>{if(x.Project.actors.Count<2)x.FightOpen();}});break;
                case "clear":plan.steps.Add(new Step{label="清空现有的招式",apply=x=>x.FightClear()});break;
                case "stage":{
                    string label="场地："+(a.place=="Arena"?"演武台 ":a.place=="Studio"?"摄影棚 ":a.place=="Harbor"?"海港 ":"")+
                        (a.time=="night"?"夜晚 ":a.time=="day"?"白天 ":a.time=="dusk"?"黄昏 ":"")+(a.rain=="on"?"下雨":a.rain=="off"?"不下雨":"");
                    plan.steps.Add(new Step{label=label.Trim(),apply=x=>{
                        var s=x.Project.stage;
                        x.FightStage(a.place!=""?a.place:s.set,a.time=="night"?21.5f:a.time=="day"?13:a.time=="dusk"?17.6f:s.hour,a.rain=="on"?.55f:a.rain=="off"?0:s.rain);}});
                    break;}
                case "beat":{
                    var move=FightLibrary.Find(a.move);
                    if(move==null || !move.IsAttack)break;
                    plan.steps.Add(new Step{label=Name(a.by)+"　"+move.name+Extras(a),apply=x=>{
                        var who=Actor(a.by);if(who==null)return;
                        var made=x.FightAddBeat(a.move,who.id);if(made==null)return;
                        lastMade=made.id;
                        if(a.power!=0||a.pace!=0||a.skill!=""||a.camera!=""||a.outcome!=""||a.ranged!=""||a.form!=""||a.shift!=0)x.FightChange(made.id,"副导演的调整",b=>Options(b,a));
                    }});
                    break;}
                case "change":{
                    string which=a.beat>0?"第 "+a.beat+" 招":a.beat<0?"上一招":"选中的这一招";
                    string extras=Extras(a);if(extras=="")break;
                    plan.steps.Add(new Step{label=which+extras,apply=x=>{var t=Target(a.beat);if(t!=null)x.FightChange(t.id,"副导演的调整",b=>Options(b,a));}});
                    break;}
                case "remove":{
                    string which=a.beat>0?"第 "+a.beat+" 招":a.beat<0?"上一招":"选中的这一招";
                    plan.steps.Add(new Step{label="删掉"+which,apply=x=>{var t=Target(a.beat);if(t!=null)x.FightRemoveBeat(t.id);}});
                    break;}
            }
        }
        return plan;
    }
}
