// Use the existing sleeve renderer unchanged. The wider shot and its close
// camera track come from the preceding pair, not from the new shoulder pose.
using System;
using System.IO;
using System.Collections.Generic;
using System.Numerics;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;

static class Columns {
    static Type Nested(string name)=>Assembly.LoadFrom(Path.Combine(AppContext.BaseDirectory,"Sleeve.dll"))
        .GetType("Sleeve",true).GetNestedType(name,BindingFlags.NonPublic);
    static readonly Type Camera=Nested("Camera"),Capture=Nested("Capture");
    static readonly MethodInfo Next=Capture.GetMethod("Next"),Fit=Capture.GetMethod("Fit"),Paint=Camera.GetMethod("Paint");
    static readonly FieldInfo First=Capture.GetField("first"),Last=Capture.GetField("last"),Wrists=Capture.GetField("wrists");
    static void Require(bool value){if(!value)throw new InvalidDataException("Paired camera or image mismatch");}
    static void Main(string[] args){
        var config=JsonSerializer.Deserialize<JsonElement>(Console.OpenStandardInput());
        string Value(string k)=>config.GetProperty(k).GetString();
        int Number(string k)=>config.GetProperty(k).GetInt32();
        int giver=Number("target"),first=Number("first"),last=Number("last");
        IDisposable Open(string name){
            var stream=(IDisposable)Activator.CreateInstance(Capture,Value(name),Value(name+"Arm"),giver,Value("rim"),Value("glove"));
            Require(first==(int)First.GetValue(stream)&&last==(int)Last.GetValue(stream));
            return stream;
        }
        Vector3 axis=new(config.GetProperty("dx").GetSingle(),0,config.GetProperty("dz").GetSingle());
        var cameras=new object[]{Activator.CreateInstance(Camera,1,axis),Activator.CreateInstance(Camera,-1,axis)};
        var focus=new Vector3[last+1];
        foreach(string k in new[]{"anchor","former"}){
            using var cap=Open(k);
            for(int t=first;t<=last;t++){
                Next.Invoke(cap,new object[]{t});
                if(k=="anchor")focus[t]=((Vector3[])Wrists.GetValue(cap))[giver];
                foreach(var camera in cameras)Fit.Invoke(cap,new[]{camera});
            }
        }
        using var prior=Open("former");
        using var left=Open("left");
        using var right=Open("right");
        using var reference=new MemoryStream();
        using var pixels=new MemoryStream();
        using var output=Console.OpenStandardOutput();
        var rows=new List<object>();
        var checks=new List<object>();
        for(int tick=first;tick<=last;tick++){
            foreach(var stream in new[]{prior,left,right})Next.Invoke(stream,new object[]{tick});
            for(int k=0;k<cameras.Length;k++){
                int side=k==0?1:-1;
                object Draw(MemoryStream dst,IDisposable cap){
                    dst.SetLength(0);
                    Paint.Invoke(cameras[k],new object[]{dst,cap,focus[tick],false});
                    return Paint.Invoke(cameras[k],new object[]{dst,cap,focus[tick],true});
                }
                var expected=Draw(reference,prior);
                foreach(var stream in new[]{left,right}){
                    var view=Draw(pixels,stream);
                    var bytes=pixels.GetBuffer().AsSpan(0,(int)pixels.Length);
                    if(stream==left){
                        Require(bytes.SequenceEqual(reference.GetBuffer().AsSpan(0,(int)reference.Length)));
                        Require(JsonSerializer.Serialize(expected)==JsonSerializer.Serialize(view));
                        checks.Add(new {tick,side,sha=Convert.ToHexStringLower(SHA256.HashData(bytes))});
                    }
                    rows.Add(new {tick,side,trial=stream==right,view});
                    output.Write(bytes);
                }
            }
        }
        File.WriteAllText(args[0],JsonSerializer.Serialize(rows));
        File.WriteAllText(args[1],JsonSerializer.Serialize(checks));
    }
}
