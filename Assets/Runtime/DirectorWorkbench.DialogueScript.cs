using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string scriptText="",scriptA="",scriptB="",scriptNewActor="";
    bool scriptLabelled=true,scriptAppend;
    int scriptRate=5,scriptGap,scriptRevision;
    Vector2 scriptInputScroll,scriptLineScroll;
    DirectorProject scriptOwner;
    DirectorDialogueScript scriptPreview;
    bool showDialoguePreview=true;
    GUIStyle dialogueText,dialogueOutline;
    const string ScriptExample="甲：船还会来吗？\n乙：灯还亮着。\n甲：那就再等一会儿。";

    void DrawDialoguePreview()
    {
        if(!showDialoguePreview||Event.current.type!=EventType.Repaint)return;
        string words="";int left=0;
        foreach(var line in P.dialogue)
        {
            int remaining=line.start+line.length-Frame;
            if(Frame<line.start||remaining<=0||string.IsNullOrWhiteSpace(line.text))continue;
            words+=(words.Length==0?"":"\n")+line.text;left=Math.Max(left,remaining);
        }
        if(words.Length==0)return;
        if(dialogueText==null)
        {
            dialogueText=new GUIStyle(m_Skin.Label){alignment=TextAnchor.LowerCenter,wordWrap=true};
            dialogueOutline=new GUIStyle(dialogueText);
        }
        // 字幕只画进工作台视口，交付的 SRT 保留可单独编辑的时码。
        float alpha=m_App.Playing?Mathf.Clamp01(left/(float)Mathf.Max(1,Mathf.RoundToInt(P.fps*.12f))):1;
        dialogueText.fontSize=dialogueOutline.fontSize=Mathf.Clamp(Mathf.RoundToInt(m_Film.height*.055f),15,32);
        dialogueText.normal.textColor=new Color(1,1,1,alpha);dialogueOutline.normal.textColor=new Color(.03f,.03f,.03f,alpha);
        var area=new Rect(m_Film.x+m_Film.width*.07f,m_Film.y+m_Film.height*.59f,m_Film.width*.86f,m_Film.height*.34f);
        var caption=new GUIContent(words);
        foreach(var offset in new[]{Vector2.left,Vector2.right,Vector2.up,Vector2.down})
        {
            var border=area;border.position+=offset*1.2f;dialogueOutline.Draw(border,caption,false,false,false,false);
        }
        dialogueText.Draw(area,caption,false,false,false,false);
    }

    void OpenDialogueScript()
    {
        if(scriptOwner!=P)
        {
            scriptOwner=P;scriptText="";scriptA=scriptB=scriptNewActor="";
            scriptInputScroll=scriptLineScroll=Vector2.zero;scriptGap=Mathf.RoundToInt(P.fps*.25f);
        }
        scriptAppend=P.dialogue.Count>0;m_App.Seek(Frame);scriptPreview=null;m_Modal=Modal.DialogueScript;
    }
    string ScriptChoice(Rect box,string value,string[] choices,Func<string,string> display)
    {
        if(choices.Length==0)return "";
        int index=Array.IndexOf(choices,value);if(index<0)index=0;
        if(B(new Rect(box.x,box.y,29,box.height),"‹"))index=(index+choices.Length-1)%choices.Length;
        if(B(new Rect(box.xMax-29,box.y,29,box.height),"›"))index=(index+1)%choices.Length;
        Text(new Rect(box.x+31,box.y,box.width-62,box.height),display(choices[index]),m_Skin.Center);
        return choices[index];
    }
    void DialogueScriptDialog()
    {
        if(scriptOwner!=P){m_Modal=Modal.None;return;}
        float w=Mathf.Min(870,m_Width-44),h=Mathf.Min(532,m_Height-44);
        var box=new Rect((m_Width-w)/2,(m_Height-h)/2,w,h);Surface(box);
        Text(new Rect(box.x+16,box.y+8,w-140,31),"双人对白本",m_Skin.Heading);
        if(B(new Rect(box.xMax-79,box.y+8,63,28),"关闭")){m_Modal=Modal.None;return;}
        var pair=new Rect(box.x+16,box.y+50,w-32,30);
        bool changed=false;
        if(P.actors.Count<2)
        {
            var available=m_App.Stage.ActorAssets();
            var part=Part(pair,0,2);
            scriptNewActor=ScriptChoice(part,scriptNewActor,available,AssetDisplayName);
            if(available.Length>0&&B(Part(pair,1,2),P.actors.Count==0?"添加这位演员演甲":"添加这位演员演乙",false,true))
            {
                AddActor(scriptNewActor);changed=true;
                if(P.actors.Count==1)scriptNewActor=available.FirstOrDefault(a=>a!=scriptNewActor)??scriptNewActor;
            }
        }
        else
        {
            var ids=P.actors.Select(a=>a.id).ToArray();
            string first=ScriptChoice(Part(pair,0,2),scriptA,ids,id=>"甲　"+ContactActorName(id));
            string[] others=ids.Where(id=>id!=first).ToArray();
            string second=ScriptChoice(Part(pair,1,2),scriptB,others,id=>"乙　"+ContactActorName(id));
            changed=scriptA!=first||scriptB!=second;scriptA=first;scriptB=second;
        }
        var options=new Rect(pair.x,pair.yMax+10,pair.width,28);
        if(B(Part(options,0,4),"按人名或甲乙",scriptLabelled)&&!scriptLabelled){scriptLabelled=true;changed=true;}
        if(B(Part(options,1,4),"逐行轮流说",!scriptLabelled)&&scriptLabelled){scriptLabelled=false;changed=true;}
        if(B(Part(options,2,4),"从当前帧开始",!scriptAppend)&&scriptAppend){scriptAppend=false;changed=true;}
        if(B(Part(options,3,4),"接在末句后",scriptAppend)&&!scriptAppend){scriptAppend=true;changed=true;}
        var tempo=new Rect(pair.x,options.yMax+7,pair.width,26);
        int rate=int.Parse(ScriptChoice(Part(tempo,0,2),scriptRate.ToString(),new[]{"2","3","4","5","6","8","10"},n=>"语速　"+n+" 字或英文词／秒"));
        int[] gapChoices=new[]{0,Mathf.RoundToInt(P.fps*.125f),Mathf.RoundToInt(P.fps*.25f),Mathf.RoundToInt(P.fps*.5f),P.fps,2*P.fps}.Distinct().ToArray();
        int gap=int.Parse(ScriptChoice(Part(tempo,1,2),scriptGap.ToString(),gapChoices.Select(n=>n.ToString()).ToArray(),n=>"句间停顿　"+n+" 帧"));
        changed|=rate!=scriptRate||gap!=scriptGap;scriptRate=rate;scriptGap=gap;
        var content=new Rect(pair.x,tempo.yMax+12,pair.width,box.yMax-tempo.yMax-84);
        var left=Part(content,0,2);var right=Part(content,1,2);
        Text(new Rect(left.x,left.y,left.width,23),scriptLabelled?"每行用「甲：台词」或「演员名：台词」":"每行一句，由甲开始轮流说",m_Skin.Detail);
        var input=new Rect(left.x,left.y+27,left.width,left.height-57);
        var style=new GUIStyle(m_Skin.Field){wordWrap=true,alignment=TextAnchor.UpperLeft};
        float height=Mathf.Max(input.height,style.CalcHeight(new GUIContent(scriptText+"\n"),input.width-18));
        scriptInputScroll=GUI.BeginScrollView(input,scriptInputScroll,new Rect(0,0,input.width-18,height));
        GUI.SetNextControlName("dialogueScriptInput");
        string typed=GUI.TextArea(new Rect(0,0,input.width-18,height),scriptText,style);
        GUI.EndScrollView();
        if(typed!=scriptText){changed=true;scriptText=typed;}
        // IMGUI 按控件提交顺序派发键盘。示例按钮在正文之后，输入首字时可继续打字。
        if(scriptText.Length==0&&B(new Rect(left.xMax-85,left.yMax-24,85,24),"填入示例"))
        {scriptText=scriptLabelled?ScriptExample:ScriptExample.Replace("甲：","").Replace("乙：","");changed=true;}
        int start=scriptAppend?DirectorDialogueScript.AfterLast(P,Frame,gap):Frame;
        if(changed||scriptPreview==null||scriptRevision!=m_App.Revision)
        {
            scriptRevision=m_App.Revision;
            scriptPreview=DirectorDialogueScript.Preview(P,P.actors.Find(a=>a.id==scriptA),P.actors.Find(a=>a.id==scriptB),scriptText,scriptLabelled,start,rate,gap);
        }
        var plan=scriptPreview;
        Text(new Rect(right.x+6,right.y,right.width-12,23),"字幕预排　·　每句至少 0.75 秒",m_Skin.Detail);
        var window=new Rect(right.x,right.y+27,right.width,right.height-28);Fill(window,DirectorWorkbenchSkin.Well);
        float rowWidth=window.width-20;
        scriptLineScroll=GUI.BeginScrollView(window,scriptLineScroll,new Rect(0,0,rowWidth,Mathf.Max(window.height,plan.lines.Count*45)));
        int lo=Mathf.Max(0,Mathf.FloorToInt(scriptLineScroll.y/45)),hi=Mathf.Min(plan.lines.Count,Mathf.CeilToInt((scriptLineScroll.y+window.height)/45));
        for(int i=lo;i<hi;i++)
        {
            var line=plan.lines[i];float y=i*45;
            Text(new Rect(8,y,rowWidth-15,22),ContactActorName(line.actor)+"　"+line.start+"–"+(line.start+line.length-1)+" 帧",m_Skin.Small);
            Text(new Rect(8,y+20,rowWidth-15,22),line.text,m_Skin.Label);
        }
        GUI.EndScrollView();
        var foot=new Rect(pair.x,box.yMax-48,pair.width,33);
        string status=plan.Writable?plan.lines.Count+" 句　·　第 "+start+"–"+(plan.end-1)+" 帧"+(plan.end>P.duration?"　·　延长至 "+plan.end+" 帧":""):plan.issue;
        Text(new Rect(foot.x,foot.y,foot.width-168,foot.height),status,m_Skin.Detail);
        bool enabled=GUI.enabled;GUI.enabled=enabled&&plan.Writable;
        if(B(new Rect(foot.xMax-160,foot.y,160,foot.height),"写入对白轨",false,true))
        {
            int index=P.dialogue.Count;
            Commit("写入双人对白本 · "+plan.lines.Count+" 句",()=>plan.Write(P));
            var first=P.dialogue[index];Select(View.Dialogue,first.id);m_App.Seek(first.start);
            m_Modal=Modal.None;scriptText="";scriptInputScroll=scriptLineScroll=Vector2.zero;
        }
        GUI.enabled=enabled;
    }
}
