using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

/* 将创作者输入的对白预排成普通 DialogueCue。预览不写工程，录音和口型仍由单句检查器管理。 */
internal sealed class DirectorDialogueScript
{
    internal readonly List<DialogueCue> lines=new List<DialogueCue>();
    internal string issue="";
    internal int end=>lines.Count==0?0:lines[lines.Count-1].start+lines[lines.Count-1].length;
    internal bool Writable=>issue.Length==0&&lines.Count>0;

    internal static int AfterLast(DirectorProject p,int frame,int gap)
    {
        if(p.dialogue.Count==0)return frame;
        long last=p.dialogue.Max(c=>(long)c.start+c.length);
        return (int)Math.Min(int.MaxValue,Math.Max(frame,last+gap));
    }
    static int Units(string text)
    {
        // 中文逐字、英文按连续的拉丁字母或数字组计，标点与空格保留在字幕内。
        int count=0;bool inWord=false;
        var glyphs=StringInfo.GetTextElementEnumerator(text);
        while(glyphs.MoveNext())
        {
            string glyph=glyphs.GetTextElement();int code=char.ConvertToUtf32(glyph,0);
            bool latin=(code<=0x024f||code>=0x1e00&&code<=0x1eff)&&char.IsLetterOrDigit(glyph,0);
            if(latin){if(!inWord)count++;inWord=true;continue;}
            inWord=false;
            if(!char.IsWhiteSpace(glyph,0)&&!char.IsPunctuation(glyph,0)&&!char.IsControl(glyph,0))count++;
        }
        return Math.Max(1,count);
    }
    internal static DirectorDialogueScript Preview(DirectorProject p,CastActor first,CastActor second,string source,
        bool labelled,int start,int unitsPerSecond,int gap)
    {
        var plan=new DirectorDialogueScript();
        if(first==null||second==null||first.id==second.id){plan.issue="先给甲、乙分别选一位演员。";return plan;}
        if(string.IsNullOrWhiteSpace(source)){plan.issue="每行写一句台词。";return plan;}
        if(source.Length>65536){plan.issue="一次可排 65536 个字符，请将长剧本按场拆开。";return plan;}
        if(start<0||gap<0||unitsPerSecond<1||p.fps<1){plan.issue="检查起帧、语速与停顿。";return plan;}
        string[] rows=source.Replace("\r\n","\n").Replace('\r','\n').Split('\n');
        long frame=start;
        for(int i=0;i<rows.Length;i++)
        {
            string line=rows[i].Trim();
            if(line.Length==0)continue;
            var speaker=plan.lines.Count%2==0?first:second;
            if(labelled)
            {
                int at=line.IndexOfAny(new[]{'：',':'});
                if(at<=0){plan.issue="第 "+(i+1)+" 行缺少说话者，例如「甲：我到了」。";return plan;}
                string tag=line.Substring(0,at).Trim();
                if(tag=="甲")speaker=first;
                else if(tag=="乙")speaker=second;
                else if(tag==first.name&&tag!=second.name)speaker=first;
                else if(tag==second.name&&tag!=first.name)speaker=second;
                else {plan.issue="第 "+(i+1)+" 行的「"+tag+"」无法对应到唯一演员，可写甲或乙。";return plan;}
                line=line.Substring(at+1).Trim();
                if(line.Length==0){plan.issue="第 "+(i+1)+" 行还没有台词。";return plan;}
            }
            int length=(int)Math.Ceiling(Math.Max(.75,Units(line)/(double)unitsPerSecond)*p.fps);
            if(frame+length>86400){plan.issue="本段超出工程可编辑的 86400 帧。";return plan;}
            plan.lines.Add(new DialogueCue{actor=speaker.id,text=line,start=(int)frame,length=length});
            frame+=length+gap;
        }
        // 逐句检查半开区间，避免预排时盖住旧对白，仍允许作者利用已有停顿。
        var existing=p.dialogue.OrderBy(c=>c.start).ToArray();int cursor=0;
        foreach(var cue in plan.lines)
        {
            while(cursor<existing.Length&&(long)existing[cursor].start+existing[cursor].length<=cue.start)cursor++;
            if(cursor<existing.Length&&existing[cursor].start<cue.start+cue.length)
            {plan.issue="第 "+Math.Max(cue.start,existing[cursor].start)+" 帧已有对白。可改为「接在末句后」。";break;}
        }
        return plan;
    }
    internal void Write(DirectorProject project)
    {
        if(!Writable)throw new InvalidOperationException(issue);
        foreach(var line in lines)
            project.dialogue.Add(new DialogueCue{id=DirectorProject.Id(),actor=line.actor,text=line.text,start=line.start,length=line.length});
        project.duration=Math.Max(project.duration,end);
    }
}
