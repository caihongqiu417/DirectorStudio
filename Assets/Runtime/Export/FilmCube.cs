using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using UnityEngine;

/* SDR .cube 的样本顺序为 R 最快、B 最慢。工程只保存内容哈希；原文件进入 LookMedia。 */
internal sealed class FilmCube
{
    internal const int MaximumBytes = 32 * 1024 * 1024;
    internal int size;
    internal Vector3 low = Vector3.zero, high = Vector3.one;
    internal Color[] colors;

    internal static FilmCube Parse(byte[] bytes)
    {
        if(bytes.Length>MaximumBytes)throw new InvalidDataException("单份 .cube 不能超过 32 MB。");
        var result=new FilmCube();
        int row=0,sample=0;
        bool haveMin=false,haveMax=false;
        using(var input=new StreamReader(new MemoryStream(bytes),Encoding.UTF8,true)){
            string line;
            while((line=input.ReadLine())!=null){
                row++;
                int comment=line.IndexOf('#');
                if(comment>=0)line=line.Substring(0,comment);
                line=line.Trim();
                if(line.Length==0)continue;
                var fields=line.Split((char[])null,StringSplitOptions.RemoveEmptyEntries);
                string tag=fields[0].ToUpperInvariant();
                if(tag=="TITLE")continue;
                if(tag=="LUT_1D_SIZE"||tag=="LUT_1D_INPUT_RANGE")throw Error(row,"请选择独立的 3D 表，此处不接受 1D 整形曲线。");
                if(tag=="LUT_3D_SIZE"){
                    int n;
                    if(result.colors!=null||fields.Length!=2||!int.TryParse(fields[1],NumberStyles.None,CultureInfo.InvariantCulture,out n)||n<2||n>65)
                        throw Error(row,"LUT_3D_SIZE 应为 2–65 的单个整数。");
                    result.size=n;result.colors=new Color[n*n*n];continue;
                }
                if(tag=="DOMAIN_MIN"||tag=="DOMAIN_MAX"||tag=="LUT_3D_INPUT_RANGE"){
                    if(sample!=0)throw Error(row,"输入范围应写在样本前。");
                    if(tag=="LUT_3D_INPUT_RANGE"){
                        if(fields.Length!=3||haveMin||haveMax)throw Error(row,"重复或无效的输入范围。");
                        result.low=Vector3.one*Number(fields[1],row);result.high=Vector3.one*Number(fields[2],row);haveMin=haveMax=true;
                    }else{
                        if(fields.Length!=4)throw Error(row,"输入范围需要 R、G、B 三个数值。");
                        var value=Triplet(fields,1,row);
                        if(tag=="DOMAIN_MIN"&&!haveMin){result.low=value;haveMin=true;}
                        else if(tag=="DOMAIN_MAX"&&!haveMax){result.high=value;haveMax=true;}
                        else throw Error(row,"输入范围重复。");
                    }
                    continue;
                }
                if(result.colors==null||fields.Length!=3||sample>=result.colors.Length)throw Error(row,"缺少表尺寸、表行无效或样本过多。");
                var rgb=Triplet(fields,0,row);
                result.colors[sample++]=new Color(rgb.x,rgb.y,rgb.z,1);
            }
        }
        if(result.colors==null||sample!=result.colors.Length)throw Error(row,"样本数须等于 LUT_3D_SIZE 的三次方。");
        if(result.high.x<=result.low.x||result.high.y<=result.low.y||result.high.z<=result.low.z)
            throw Error(row,"各通道的 DOMAIN_MAX 必须大于 DOMAIN_MIN。");
        return result;
    }
    static InvalidDataException Error(int row,string message){return new InvalidDataException(".cube 第 "+row+" 行 · "+message);}
    static float Number(string text,int row)
    {
        float v;if(!float.TryParse(text,NumberStyles.Float,CultureInfo.InvariantCulture,out v)||float.IsNaN(v)||float.IsInfinity(v))throw Error(row,"需要有限的浮点数。");
        return v;
    }
    static Vector3 Triplet(string[] values,int i,int row){return new Vector3(Number(values[i],row),Number(values[i+1],row),Number(values[i+2],row));}

    // ---- 工程、恢复草稿与可独立传递的风格包 ----
    internal static byte[] ReadFile(string path)
    {
        if(new FileInfo(path).Length>MaximumBytes)throw new InvalidDataException("单份 .cube 不能超过 32 MB。");
        return File.ReadAllBytes(path);
    }
    internal static string Store(byte[] bytes,string expected=null)
    {
        Parse(bytes);
        string file;
        using(var hash=SHA256.Create())file=BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-","").ToLowerInvariant()+".cube";
        string key="LookMedia/"+file;
        if(expected!=null&&key!=expected)throw new InvalidDataException("风格包 LUT 内容与引用哈希不同。");
        var cache=Path.Combine(Application.persistentDataPath,"风格参考");
        Directory.CreateDirectory(cache);string dest=Path.Combine(cache,file);
        if(!File.Exists(dest))File.WriteAllBytes(dest,bytes);
        return key;
    }
    internal static string Resolve(string key,string projectPath)
    {
        if(string.IsNullOrEmpty(key)||key.Length!=79||!key.StartsWith("LookMedia/",StringComparison.Ordinal)||!key.EndsWith(".cube",StringComparison.Ordinal))
            throw new InvalidDataException("LUT 引用必须是工程内的内容哈希。");
        for(int i=10;i<74;i++){char c=key[i];if(!(c>='0'&&c<='9'||c>='a'&&c<='f'))throw new InvalidDataException("无效的 LUT 哈希。");}
        return LookReferences.Resolve(key,projectPath);
    }
    internal static IEnumerable<string> Keys(FilmLook look)
    {
        if(look==null||look.nodes==null)yield break;
        foreach(var n in look.nodes)if(n!=null&&n.kind=="Cube"&&!string.IsNullOrEmpty(n.cube))yield return n.cube;
    }
}
