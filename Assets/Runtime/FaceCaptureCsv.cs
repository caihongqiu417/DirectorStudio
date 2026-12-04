using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

/* iOS Live Link Face 的离线 ARKit 权重。时间码的帧基与实际写出一行的频率可以不同。 */
public sealed class FaceCaptureCsv
{
    static readonly string[] Arkit = ("EyeBlinkLeft EyeLookDownLeft EyeLookInLeft EyeLookOutLeft EyeLookUpLeft EyeSquintLeft EyeWideLeft "+
        "EyeBlinkRight EyeLookDownRight EyeLookInRight EyeLookOutRight EyeLookUpRight EyeSquintRight EyeWideRight "+
        "JawForward JawRight JawLeft JawOpen MouthClose MouthFunnel MouthPucker MouthRight MouthLeft MouthSmileLeft MouthSmileRight "+
        "MouthFrownLeft MouthFrownRight MouthDimpleLeft MouthDimpleRight MouthStretchLeft MouthStretchRight MouthRollLower MouthRollUpper "+
        "MouthShrugLower MouthShrugUpper MouthPressLeft MouthPressRight MouthLowerDownLeft MouthLowerDownRight MouthUpperUpLeft MouthUpperUpRight "+
        "BrowDownLeft BrowDownRight BrowInnerUp BrowOuterUpLeft BrowOuterUpRight CheekPuff CheekSquintLeft CheekSquintRight NoseSneerLeft NoseSneerRight TongueOut").Split(' ');
    internal const int MaxBytes=128*1024*1024;
    internal byte[] bytes;
    readonly List<float[]> rows=new List<float[]>();
    readonly List<double> times=new List<double>();
    readonly List<string> codes=new List<string>();
    public string[] Channels {get;private set;}
    public string[] IgnoredColumns {get;private set;}
    public string FirstTimecode=>codes[0];
    public string LastTimecode=>codes[codes.Count-1];
    public string SourceName {get;private set;}
    public string SourceHash {get;private set;}
    public int SampleCount=>rows.Count;
    public double Duration=>times[times.Count-1];
    public double SourceFps {get;private set;}
    public bool HasTimecodes {get;private set;}
    public int ClampedValues {get;private set;}
    public double ObservedHz=>Duration>0?(SampleCount-1)/Duration:0;

    public static FaceCaptureCsv Read(string path,double fps,bool useTimecode=true)
    {
        if(new FileInfo(path).Length>MaxBytes)throw new InvalidDataException("单条面捕 CSV 上限为 128 MiB，请按场次拆分。");
        byte[] raw=File.ReadAllBytes(path);
        using(var reader=new StreamReader(new MemoryStream(raw,false),new UTF8Encoding(false,true),true))
            return Decode(reader,raw,Path.GetFileName(path),fps,useTimecode);
    }
    public static FaceCaptureCsv Parse(string text,double fps,string sourceName="",bool useTimecode=true)
    {
        if(text==null || Encoding.UTF8.GetByteCount(text)>MaxBytes)throw new InvalidDataException("面捕文本为空或超过 128 MiB。");
        using(var reader=new StringReader(text))return Decode(reader,Encoding.UTF8.GetBytes(text),Path.GetFileName(sourceName??""),fps,useTimecode);
    }
    internal static string Hash(byte[] data)
    {
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant();
    }
    static FaceCaptureCsv Decode(TextReader reader,byte[] raw,string name,double fps,bool useTimecode)
    {
        if(!(fps>=1 && fps<=240))throw new InvalidDataException("请输入 1–240 的源帧率。");
        var result=new FaceCaptureCsv{bytes=raw,SourceName=string.IsNullOrEmpty(name)?"面捕.csv":name,SourceHash=Hash(raw),SourceFps=fps,HasTimecodes=useTimecode};
        string line=reader.ReadLine();
        if(string.IsNullOrWhiteSpace(line))throw new InvalidDataException("CSV 缺少表头。");
        string[] header=Fields(line.TrimStart('\uFEFF'),1);
        if(header.Any(string.IsNullOrEmpty)||header.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=header.Length)
            throw new InvalidDataException("CSV 有空列名或重复列名。");
        int code=Array.FindIndex(header,h=>h.Equals("timecode",StringComparison.OrdinalIgnoreCase));
        int count=Array.FindIndex(header,h=>h.Equals("blendshapecount",StringComparison.OrdinalIgnoreCase));
        if(useTimecode && code<0)throw new InvalidDataException("此表没有 Timecode 列。若每行等距，可选择按行采样。");
        var columns=new List<int>();var names=new List<string>();var skipped=new List<string>();
        for(int i=0;i<header.Length;i++)
        {
            if(i==code||i==count)continue;
            string channel=Array.Find(Arkit,x=>x.Equals(header[i],StringComparison.OrdinalIgnoreCase));
            if(channel==null){skipped.Add(header[i]);continue;}
            columns.Add(i);names.Add(channel);
        }
        if(columns.Count==0)throw new InvalidDataException("没有识别到 ARKit 表情权重列。");
        result.Channels=names.ToArray();result.IgnoredColumns=skipped.ToArray();
        int number=1;double day=0,previous=0,firstTime=0;bool? drop=null;
        while((line=reader.ReadLine())!=null)
        {
            number++;if(string.IsNullOrWhiteSpace(line))continue;
            var cells=Fields(line,number);
            if(cells.Length!=header.Length)throw Bad(number,"列数与表头不同");
            if(count>=0 && (!int.TryParse(cells[count],NumberStyles.None,CultureInfo.InvariantCulture,out int howMany)||howMany<columns.Count||howMany>61))
                throw Bad(number,"BlendShapeCount 不匹配或当前行没有脸部跟踪数据");
            string tc=code<0?"":cells[code];double t;
            if(useTimecode)
            {
                bool thisDrop=tc.IndexOf(';')>=0;
                if(drop.HasValue && drop.Value!=thisDrop)throw Bad(number,"混用了丢帧和非丢帧时间码");
                drop=thisDrop;
                double clock=Timecode(tc,fps,number,thisDrop);
                double dayLength=(Math.Round(fps)*86400-(thisDrop?Math.Round(fps/15)*(1440-144):0))/fps;
                if(result.rows.Count>0 && previous>dayLength*.9 && clock<dayLength*.1)day+=dayLength;
                t=day+clock;previous=clock;
                if(result.rows.Count==0)firstTime=t;
                t-=firstTime;
                if(result.rows.Count>0 && t<=result.times[result.times.Count-1])throw Bad(number,"时间码重复或倒退");
            }
            else t=result.rows.Count/fps;
            var weights=new float[columns.Count];
            for(int i=0;i<columns.Count;i++)
            {
                if(!float.TryParse(cells[columns[i]],NumberStyles.Float,CultureInfo.InvariantCulture,out float v)||float.IsNaN(v)||float.IsInfinity(v))
                    throw Bad(number,names[i]+" 不是有限数值");
                if(v<0 || v>1)result.ClampedValues++;
                weights[i]=Math.Min(1,Math.Max(0,v));
            }
            result.times.Add(t);result.rows.Add(weights);result.codes.Add(tc);
        }
        if(result.SampleCount==0)throw new InvalidDataException("CSV 没有采样行。");
        return result;
    }

    static InvalidDataException Bad(int row,string message)=>new InvalidDataException("CSV 第 "+row+" 行："+message+"。");
    static double Timecode(string text,double fps,int line,bool drop)
    {
        string[] parts=text.Replace(';',':').Split(':');int nominal=(int)Math.Round(fps);
        int Integer(string s)=>int.TryParse(s,NumberStyles.None,CultureInfo.InvariantCulture,out int i)?i:-1;
        if(parts.Length!=4)throw Bad(line,"需要 HH:MM:SS:FF 或带小数的子帧时间码");
        int h=Integer(parts[0]),m=Integer(parts[1]),s0=Integer(parts[2]);
        if(h<0||h>23||m<0||m>59||s0<0||s0>59||
            !double.TryParse(parts[3],NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out double f)||!(f>=0&&f<nominal))
            throw Bad(line,"时间码超出所设帧基");
        int minute=h*60+m;int omitted=0;
        if(drop)
        {
            if(text.LastIndexOf(';')!=text.LastIndexOfAny(new[]{':',';'})||
               (nominal!=30&&nominal!=60)||Math.Abs(fps-nominal*1000.0/1001)>.002)
                throw Bad(line,"分号时间码需用 29.97 或 59.94 fps");
            int skip=nominal/15;
            if(m%10!=0&&s0==0&&f<skip)throw Bad(line,"时间码使用了本分钟已跳过的帧号");
            omitted=(minute-minute/10)*skip;
        }
        return (((h*3600+m*60+s0)*nominal)+f-omitted)/fps;
    }
    static string[] Fields(string line,int number)
    {
        if(line.IndexOf('"')<0)return line.Split(',').Select(v=>v.Trim()).ToArray();
        var fields=new List<string>();int i=0;
        while(true)
        {
            string value;
            if(i<line.Length&&line[i]=='"')
            {
                i++;var field=new StringBuilder();bool closed=false;
                while(i<line.Length){char c=line[i++];if(c!='"'){field.Append(c);continue;}
                    if(i<line.Length&&line[i]=='"'){i++;field.Append('"');continue;}closed=true;break;}
                if(!closed||i<line.Length&&line[i]!=',')throw Bad(number,"引号格式错误");
                value=field.ToString().Trim();
            }
            else
            {
                int end=line.IndexOf(',',i);if(end<0)end=line.Length;
                value=line.Substring(i,end-i).Trim();if(value.Contains("\""))throw Bad(number,"引号格式错误");i=end;
            }
            fields.Add(value);if(i>=line.Length)break;i++;
        }
        return fields.ToArray();
    }
    public double TimeAt(int row)=>times[row];
    public string TimecodeAt(int row)=>codes[row];
    public float ValueAt(int row,int channel)=>rows[row][channel];
    public int ProjectFrames(int first,int last,int projectFps)=>checked(1+(int)Math.Ceiling(Math.Max(0,(TimeAt(last)-TimeAt(first))*projectFps-.00001)));
    public float Sample(int channel,double relativeSeconds)
    {
        int i=times.BinarySearch(relativeSeconds);
        if(i>=0)return rows[i][channel];
        i=~i;if(i==0)return rows[0][channel];if(i==times.Count)return rows[i-1][channel];
        double blend=(relativeSeconds-times[i-1])/(times[i]-times[i-1]);
        return (float)(rows[i-1][channel]+(rows[i][channel]-rows[i-1][channel])*blend);
    }
}
