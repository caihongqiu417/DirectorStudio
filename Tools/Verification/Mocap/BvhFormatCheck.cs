using System;
using System.Globalization;
using System.IO;
using UnityEngine;

internal static class BvhFormatCheck
{
    static void Assert(bool test, string message) { if (!test) throw new Exception(message); }
    static void Reject(string text)
    {
        try { BvhClip.Parse(text); }
        catch (InvalidDataException) { return; }
        throw new Exception("损坏的文件通过了解析");
    }
    static int Main(string[] args)
    {
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        const string simple = "HIERARCHY ROOT rig:Hips{ OFFSET 0 0 1 CHANNELS 3 Yposition Zrotation Xrotation "+
            "JOINT Lower Arm{OFFSET 0 2 0 CHANNELS 1 Zposition End Site{OFFSET 1 0 3}}} "+
            "MOTION Frames:2 Frame Time : 0.5 4 90 90 1  8 -90 0 3";
        BvhClip small = BvhClip.Parse("\uFEFF"+simple);
        var q = new Quaternion[2];
        var p = new Vector3[2];
        small.Sample(-1,q,p);
        Vector3 turn = q[0]*Vector3.up;
        Assert(small.Names[1]=="Lower Arm" && small.Names[0]=="rig:Hips" && small.Parents[1]==0,"骨名、父索引");
        Assert(small.Offsets[0].z==-1 && small.EndOffsets[1].z==-3 && p[1].z==-1 && p[0].y==4,"源长度、反射轴");
        Assert(Math.Abs(turn.z+1)<1e-5 && Math.Abs(turn.x)<1e-5,"通道顺序");
        small.Sample(5,q,p);
        Assert(p[0].y==8 && p[1].z==-3 && small.Duration==.5f,"末帧夹取");
        Reject(simple.Replace("Frames:2","Frames:3"));
        Reject(simple.Replace("Frames:2","Frames:1"));
        Reject(simple.Replace("0.5","NaN"));
        Reject(simple.Replace("Yposition Zrotation","Zrotation Zrotation"));
        Reject(simple.Replace("Frames:2","Frames:2000000000"));
        Reject(simple.Replace("1  8","NaN  8"));
        bool cancelled=false;
        try { BvhClip.Parse(simple,new System.Threading.CancellationToken(true)); }
        catch(OperationCanceledException){ cancelled=true; }
        Assert(cancelled,"已取消的导入不应开始分配帧数据");

        using(var output = new StreamWriter(args[0],false,new System.Text.UTF8Encoding(false)))
        {
            for(int i=1;i<args.Length;i++)
            {
                var clip = BvhClip.Parse(File.ReadAllText(args[i]));
                var rotations = new Quaternion[clip.Names.Length];
                var positions = new Vector3[clip.Names.Length];
                foreach(int frame in new[]{0,clip.FrameCount-1})
                {
                    // 外部 Mono 环境只查精确帧。跨帧插值另由正式 Player 时间线验证。
                    clip.Sample(frame==0 ? 0 : clip.Duration,rotations,positions);
                    for(int j=0;j<clip.Names.Length;j++)
                    {
                        var r=rotations[j];var pos=positions[j];var o=clip.Offsets[j];
                        output.WriteLine(string.Join("\t",Path.GetFileName(args[i]),clip.FrameCount,frame,
                            clip.Names[j],clip.Parents[j],o.x,o.y,o.z,r.x,r.y,r.z,r.w,pos.x,pos.y,pos.z));
                    }
                }
                Console.WriteLine("{0}  {1} joints, {2} frames, {3:R}s",Path.GetFileName(args[i]),clip.Names.Length,clip.FrameCount,clip.Duration);
            }
        }
        Console.WriteLine("BVH format and malformed input checks PASS");
        return 0;
    }
}
