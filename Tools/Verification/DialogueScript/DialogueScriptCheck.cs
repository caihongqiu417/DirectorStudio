using System;
using System.Linq;
using System.Text;

internal static class DialogueScriptCheck
{
    static void Check(bool ok,string why){if(!ok)throw new Exception(why);}
    public static int Main()
    {
        Console.OutputEncoding=Encoding.UTF8;
        var project=new DirectorProject{duration=24};
        var a=new CastActor{id="pilot",name="沈渡"};
        var b=new CastActor{id="artist",name="闻绫"};
        project.actors.Add(a);project.actors.Add(b);
        var existing=new DialogueCue{id="old",actor=a.id,text="请进。",start=0,length=12,audio="Media/recording.wav"};
        project.dialogue.Add(existing);
        string input="甲：灯还亮着。\r\n\r\n闻绫: I'll wait.\n乙：你看，18:00。";
        var blocked=DirectorDialogueScript.Preview(project,a,b,input,true,0,5,6);
        Check(!blocked.Writable&&blocked.issue.Contains("0 帧已有对白"),"没有指明与原对白重叠的帧");
        int start=DirectorDialogueScript.AfterLast(project,0,6);
        var plan=DirectorDialogueScript.Preview(project,a,b,input,true,start,5,6);
        Check(plan.Writable&&start==18&&plan.lines.Count==3,"预排条数或追加位置有误");
        Check(project.dialogue.Count==1&&project.duration==24,"预览改变了原工程");
        Check(plan.lines.Select(x=>x.actor).SequenceEqual(new[]{a.id,b.id,b.id}),"同一演员连续两句或别名映射错误");
        Check(plan.lines[2].text=="你看，18:00。"&&plan.lines.All(x=>x.id==""),"冒号或预览编号错误");
        Check(plan.lines[0].start==18&&plan.lines[0].length==20&&plan.lines[1].start==44&&plan.lines[1].length==18,"单位/停顿换算错误");
        plan.Write(project);
        Check(project.dialogue[0]==existing&&existing.audio=="Media/recording.wav"&&project.dialogue.Skip(1).All(x=>x.audio==""),"改动了已有录音");
        Check(project.dialogue.Select(x=>x.id).Distinct().Count()==4&&project.duration==plan.end,"工程时长或单句 ID 错误");
        Console.WriteLine("labelled "+string.Join(" | ",plan.lines.Select(l=>l.actor+" "+l.start+"-"+(l.start+l.length-1)+" "+l.text)));
        var plain=DirectorDialogueScript.Preview(project,a,b,"我说：来吗？\n18:00\nFine!",false,project.duration,8,0);
        Check(plain.Writable&&plain.lines[0].text=="我说：来吗？"&&plain.lines[1].text=="18:00","轮流说吞掉了正文冒号");
        Check(plain.lines.Select(x=>x.actor).SequenceEqual(new[]{a.id,b.id,a.id}),"轮流分配错误");
        var longer=DirectorDialogueScript.Preview(project,a,b,"甲：现在就走吗",true,1000,2,0);
        var faster=DirectorDialogueScript.Preview(project,a,b,"甲：现在就走吗",true,1000,8,0);
        Check(longer.lines[0].length>faster.lines[0].length,"改变速度没有影响预排时长");
        foreach(string bad in new[]{"陌生人：走","甲：","缺少标签"})
            Check(!DirectorDialogueScript.Preview(project,a,b,bad,true,500,5,0).Writable,"标签错误没有被指出");
        b.name=a.name;
        Check(!DirectorDialogueScript.Preview(project,a,b,"沈渡：谁？",true,500,5,0).Writable,"重名演员被默默分配");
        Check(!DirectorDialogueScript.Preview(project,a,b,"甲：到",true,86399,5,0).Writable,"超出工程长度");
        Check(DirectorDialogueScript.Preview(project,a,b,"甲：到",true,86382,5,0).end==86400,"工程末尾边界错误");
        Check(!DirectorDialogueScript.Preview(project,a,null,"甲：到",true,500,5,0).Writable,"缺第二人仍提交");
        Check(DirectorDialogueScript.AfterLast(project,200,3)==200,"播放头在末句之后却倒退");
        Console.WriteLine("ordinary editable cues="+project.dialogue.Count+" duration="+project.duration+" preserved="+existing.id+"; overlap, empty lines, missing actors, names, rate, punctuation, end boundary OK");
        return 0;
    }
}
