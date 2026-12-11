using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using UnityEngine;

[Serializable]
public sealed class ProjectPublication
{
    public string author="",description="",credits="";
    public List<ProjectNotice> notes=new List<ProjectNotice>();
}
[Serializable]
public sealed class ProjectNotice {public string name="",text="";}

internal static class ProjectPackageCredits
{
    [Serializable] sealed class GlbHeader {public GlbInfo asset;}
    [Serializable] sealed class GlbInfo {public string copyright;public GlbExtras extras;}
    [Serializable] sealed class GlbExtras {public string source,license;}
    static readonly Dictionary<string,string> bundled=new Dictionary<string,string>{
        {"570f130dbb5a19f0ba69c5953b9dbf3ddcb79890d06e9851bd11333c5d644239","Einar.txt"},
        {"87b119831269f3e841832ae37358843955160050810b9070b71aa0ab429a33ea","Sintel.txt"},
        {"e90de7996f7929ec4c75c89ecc112ed65580126cde941ea3cfb8ccf039fe8b31","ElliePerformance.txt"},
        {"ae89695479ad997f09ebea8060a5ad01312ad8fe7ffb92f73b4e895109feecd2","AntiqueCamera.txt"},
        {"03ed6d883e41ecb7e0118f4a389fdd659ece52392ec33bee7e769d27f9254f77","JointShapeStudy.txt"},
        {"e7e62cc63c9e6a6f1da8dd3640d5dfacecca0eff8e9361607cc44245ce1fd0b5","MandarinLipStudy.txt"},
        {"91659c1c76387cc142784782ec9b3ee2e1d9467919ce2bb2deca528d758e9125","MandarinLipStudy.txt"}
    };
    static string GlbCredit(string file)
    {
        using(var input=File.OpenRead(file))using(var reader=new BinaryReader(input))
        {
            if(input.Length<20 || reader.ReadUInt32()!=0x46546c67 || reader.ReadUInt32()!=2)return "";
            reader.ReadUInt32();int bytes=reader.ReadInt32();uint kind=reader.ReadUInt32();
            if(kind!=0x4e4f534a || bytes<=0 || bytes>16*1024*1024||bytes>input.Length-20)return "";
            GlbInfo info;
            try {info=JsonUtility.FromJson<GlbHeader>(Encoding.UTF8.GetString(reader.ReadBytes(bytes)))?.asset;}
            catch(ArgumentException){return "";}
            if(info==null)return "";
            return string.Join("　",new[]{info.copyright,info.extras?.source,info.extras?.license}.Where(v=>!string.IsNullOrWhiteSpace(v)));
        }
    }
    static string Digest(string file)
    {
        using(var hash=SHA256.Create())using(var input=File.OpenRead(file))return BitConverter.ToString(hash.ComputeHash(input)).Replace("-","").ToLowerInvariant();
    }
    internal static void Write(DirectorProject doc,string root)
    {
        var publication=doc.publication;var text=new StringBuilder();var licenses=new SortedSet<string>(StringComparer.Ordinal);
        text.AppendLine(doc.title);text.AppendLine();
        if(!string.IsNullOrWhiteSpace(publication?.author))text.AppendLine("作品作者　"+publication.author);
        if(!string.IsNullOrWhiteSpace(publication?.description))text.AppendLine(publication.description);
        text.AppendLine("在同版本导演片场的「作品文件 → 打开作品包」中继续编辑。普通 ZIP 工具也可解压，再打开 project.director。");
        var actors=doc.actors.Where(a=>!ImportedCastGlb.Has(a.asset)).Select(a=>a.asset).Distinct().ToArray();
        if(actors.Length>0)text.AppendLine("客户端内置演员　"+string.Join("、",actors));
        var props=doc.props.Where(p=>!PropGlb.IsReference(p.asset)).Select(p=>p.asset).Distinct().ToArray();
        if(props.Length>0)text.AppendLine("客户端内置道具　"+string.Join("、",props));
        text.AppendLine("内置演员与场地由接收方客户端提供，来源说明随软件发行。导入的模型、图像与录音分别沿用原作者的许可。");
        var models=PropGlb.References(doc).ToArray();
        if(models.Length>0)text.AppendLine().AppendLine("外部模型");
        foreach(var key in models)
        {
            string name=PropGlb.Name(key),hash=Path.GetFileNameWithoutExtension(name);
            string source=doc.importedCast?.Find(a=>a.asset==key)?.sourceName;
            if(string.IsNullOrWhiteSpace(source))source=doc.props.Find(p=>p.asset==key)?.name;
            text.AppendLine((string.IsNullOrWhiteSpace(source)?"模型":source)+"　Models/"+name);
            string credit=GlbCredit(Path.Combine(root,"Models",name));
            if(credit!="")text.AppendLine(credit);
            string recordedCredit=doc.importedCast?.Find(a=>a.asset==key)?.credit;
            if(!string.IsNullOrWhiteSpace(recordedCredit))text.AppendLine(recordedCredit);
            if(bundled.TryGetValue(hash,out var license))licenses.Add(license);
        }
        if(doc.importedMotions?.Count>0)
        {
            text.AppendLine().AppendLine("外部动作");
            foreach(var motion in doc.importedMotions)
            {
                text.AppendLine(motion.name+"　"+MotionBvhMedia.Relative(motion.asset));
                if(!string.IsNullOrWhiteSpace(motion.credit))text.AppendLine(motion.credit);
            }
        }
        var sounds=doc.dialogue.Where(c=>!string.IsNullOrEmpty(c.audio)).ToArray();
        if(sounds.Length>0)text.AppendLine().AppendLine("录音");
        foreach(var group in sounds.GroupBy(c=>c.audio))
        {
            text.AppendLine(group.Key);
            foreach(var credit in group.Select(c=>c.audioCredit).Where(c=>!string.IsNullOrWhiteSpace(c)).Distinct())text.AppendLine(credit);
            if(bundled.TryGetValue(Digest(Path.Combine(root,group.Key)),out var license))licenses.Add(license);
        }
        if(!string.IsNullOrWhiteSpace(publication?.credits))text.AppendLine().AppendLine("作者补充署名").AppendLine(publication.credits);
        string folder=Path.Combine(root,"Credits");
        foreach(string name in licenses)
        {
            Directory.CreateDirectory(folder);
            File.Copy(Path.Combine(Application.streamingAssetsPath,"Licenses",name),Path.Combine(folder,name));
            text.AppendLine("素材来源附件　Credits/"+name);
        }
        if(publication?.notes!=null)for(int i=0;i<publication.notes.Count;i++)
        {
            var note=publication.notes[i];if(note==null)continue;
            string name="作者附录-"+(i+1).ToString("000")+".txt";Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder,name),note.text??"",new UTF8Encoding(false));
            text.AppendLine("作者附录　"+note.name+"　Credits/"+name);
        }
        File.WriteAllText(Path.Combine(root,ProjectPackage.Readme),text.ToString(),new UTF8Encoding(false));
    }
}
