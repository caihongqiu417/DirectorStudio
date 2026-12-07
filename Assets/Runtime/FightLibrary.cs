using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using UnityEngine;

/* 对战的一拍：谁、用哪一招、打谁、想要什么结果。其余（补步、对位、受击、顿帧、特效、镜头）由片场推算。 */
[Serializable]
public sealed class FightBeat
{
    public string id="",attacker="",defender="",move="";
    public int frame;
    // auto 由招式自带的结果决定；hit 命中，block 格挡，dodge 闪开，miss 落空
    public string outcome="auto";
    public float power=1;
    // 出手的快慢。只拉长或压短出手这一段，不动起始帧；大于 1 更慢。
    public float pace=1;
    // 追到够得着的位置。关掉后只在原地出手，够不到就落空。
    public bool chase=true;
    // 远程技能：原地出手，飞行体飞向对手
    public bool ranged;
    // 远程技能的样子：orb 飞弹、wave 剑气、strike 落雷、pillar 光柱、spikes 冰锥、tornado 旋风
    public string form="";
    public string skill="",camera="";
}

[Serializable] public sealed class FightHit { public float t; public string limb=""; }

[Serializable]
public sealed class FightMove
{
    public string id="",name="",kind="",limb="",pair="",pairOf="",result="",height="mid",credit="";
    public float duration,standHip,ankle,windup,contact,recover,power=1;
    public bool loop,weapon,combo;
    // 连招里的每一次出手：源动作的秒数和发力的手脚
    public List<FightHit> hits=new List<FightHit>();
    public bool IsAttack=>kind=="attack";
}

/* 排演的结果：一次接触发生在哪一帧、哪里、多重、是什么结果。特效、镜头、声音只读这一份。 */
public sealed class FightImpact
{
    public int frame;public float time,power;
    public string attacker,defender,kind,limb,move,beat,skill,height;
    public Vector3 point,direction;
    public int stop;
    public bool weapon;
    public float launch=-1,ground;                    // 远程技能离手的对战秒；没有飞行体时为 -1
    public Vector3 origin;
    public string form="";
}

/* 出手前的一小段冲步，供尘土和速度线使用。 */
public sealed class FightDash
{
    public string actor;public float start,end,ground;
    public Vector3 from,to;
}

/* 随客户端分发的招式库。目录和每条动捕按需读取，动捕在首次用到时解析。 */
internal static class FightLibrary
{
    [Serializable] sealed class Catalog { public int fps=60; public List<FightMove> moves=new List<FightMove>(); }
    static Dictionary<string,FightMove> moves;
    static List<FightMove> ordered;
    static readonly Dictionary<string,BvhClip> clips=new Dictionary<string,BvhClip>();
    internal static string Folder=>Path.Combine(Application.streamingAssetsPath,"Fight");

    static void Load()
    {
        if(moves!=null)return;
        moves=new Dictionary<string,FightMove>();ordered=new List<FightMove>();
        string file=Path.Combine(Folder,"moves.json");
        if(!File.Exists(file))return;
        var catalog=JsonUtility.FromJson<Catalog>(File.ReadAllText(file,Encoding.UTF8));
        foreach(var m in catalog.moves){moves[m.id]=m;ordered.Add(m);}
    }
    internal static IReadOnlyList<FightMove> All{get{Load();return ordered;}}
    internal static FightMove Find(string id){Load();return id!=null && moves.TryGetValue(id,out var m)?m:null;}
    internal static BvhClip Clip(string id)
    {
        if(!clips.TryGetValue(id,out var clip)){
            clip=BvhClip.Parse(File.ReadAllText(Path.Combine(Folder,"Moves",id+".bvh"),Encoding.ASCII));
            clips.Add(id,clip);
        }
        return clip;
    }
}
