using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UIElements;

/* 导演台的属性区：和招式属性共用右栏、同一套卡片样式，不再有单独的「精修面板」。
   所有写入都走 DirectorApp 的编辑动作，撤销、重做和保存与时间线上的修改完全相同。 */
public sealed partial class DirectorDesk
{
    static readonly CultureInfo Num=CultureInfo.InvariantCulture;
    string inspectorKey="";

    void FillContextInspector()
    {
        inspector.Clear();
        var p=app.Project;
        var head=Box(inspector,"insp-head");
        head.Add(Icon("adjustments"));
        var title=new Label("属性");title.AddToClassList("insp-title");head.Add(title);

        if(tab=="cast"){
            var actor=app.Project.actors.Find(a=>a.id==acting);
            if(actor==null){Note("在左侧点一位演员");return;}
            Section("演员");
            Field("名字",actor.name,v=>app.Edit("改演员名",()=>actor.name=v));
            Field("朝向（度）",actor.yaw.ToString("0.#",Num),v=>{
                if(float.TryParse(v,NumberStyles.Float,Num,out var d))app.Edit("改起始朝向",()=>actor.yaw=d);});
        Row("起点（米）",
            Field("X",actor.position.x.ToString("0.##",Num),v=>Shift(actor,0,v),false),
            Field("Z",actor.position.z.ToString("0.##",Num),v=>Shift(actor,2,v),false));
            Note("器材与骨骼映射在对应功能页里改。");
            return;
        }
        if(tab=="camera"){
            var shot=p.ShotAt(app.Frame);
            if(shot==null){Note("当前帧还没有镜头");return;}
            Section("当前镜头");
            Field("名称",shot.name,v=>app.Edit("改镜头名",()=>shot.name=v));
            Field("起拍帧",shot.start.ToString(Num),v=>{
                if(int.TryParse(v,NumberStyles.Integer,Num,out var f))app.Edit("改镜头起点",()=>shot.start=Mathf.Max(0,f));});
            var key=shot.keys.Count>0?shot.keys[shot.keys.Count-1]:null;
            if(key==null){Note("这个镜头还没有机位键");return;}
            Row("镜头",
                Field("焦距",key.focal.ToString("0.#",Num),v=>{
                    if(float.TryParse(v,NumberStyles.Float,Num,out var f))app.Edit("改焦距",()=>key.focal=Mathf.Clamp(f,12,250));},false),
                Field("光圈",key.aperture.ToString("0.##",Num),v=>{
                    if(float.TryParse(v,NumberStyles.Float,Num,out var f))app.Edit("改光圈",()=>key.aperture=Mathf.Clamp(f,.7f,32));},false));
            return;
        }
        if(tab=="stage"){
            var s=p.stage;
            Section("片场");
            Row("时间",
                Button("白天",Mathf.Abs(s.hour-13)<.2f,()=>app.FightStage(s.set,13,s.rain)),
                Button("夜晚",s.hour>=19,()=>app.FightStage(s.set,21.5f,s.rain)));
            Row("天气",
                Button("晴",s.rain<=.05f,()=>app.FightStage(s.set,s.hour,0)),
                Button("雨",s.rain>.05f,()=>app.FightStage(s.set,s.hour,.55f)));
            return;
        }
        Note("选一项再改属性");
    }

    void Shift(CastActor actor,int axis,string text)
    {
        if(!float.TryParse(text,NumberStyles.Float,Num,out var v))return;
        app.Edit("改起点",()=>{
            var at=axis==0?new Vector3(v,actor.position.y,actor.position.z):new Vector3(actor.position.x,actor.position.y,v);
            actor.position=at;
            var start=actor.path.Find(k=>k.frame==0);
            if(start!=null)start.position=at;
        });
    }
    void Section(string text){
        var l=new Label(text){pickingMode=PickingMode.Ignore};l.AddToClassList("insp-section");inspector.Add(l);}
    void Note(string text){
        var l=new Label(text){pickingMode=PickingMode.Ignore};l.AddToClassList("result");inspector.Add(l);}
    void Row(string label,VisualElement a,VisualElement b){
        // 标签一行、控件一行，上下排；窄栏里不会把标签挤没，也不会把输入框推出边界。
        var group=Box(inspector,"field");
        var l=new Label(label){pickingMode=PickingMode.Ignore};l.AddToClassList("field-label");group.Add(l);
        var pair=Box(group,"field-pair");pair.style.flexDirection=FlexDirection.Row;pair.Add(a);pair.Add(b);}
    VisualElement Button(string text,bool on,Action click){
        var b=new Button(click){text=text};b.AddToClassList("chip");if(on)b.AddToClassList("on");return b;}
    // 单独使用时直接挂进右栏；Row 里成对使用时由调用方挂到 .field-pair 下。
    VisualElement Field(string label,string value,Action<string> commit,bool attach=true){
        var box=Box(attach?inspector:null,"field");
        var l=new Label(label){pickingMode=PickingMode.Ignore};l.AddToClassList("field-label");box.Add(l);
        var f=new TextField{value=value};f.AddToClassList("field-input");box.Add(f);
        f.RegisterCallback<KeyDownEvent>(e=>{
            if(e.keyCode==KeyCode.Return||e.keyCode==KeyCode.KeypadEnter){commit(f.value);e.StopPropagation();}
        },TrickleDown.TrickleDown);
        f.RegisterCallback<FocusOutEvent>(_=>commit(f.value));
        return box;
    }
}
