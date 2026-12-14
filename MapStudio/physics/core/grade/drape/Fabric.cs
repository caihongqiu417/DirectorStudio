// Link the same nearest-face and linear sweep implementations used to check handovers.
using System;
using System.IO;
using System.Reflection;
using System.Text.Json;

static class Fabric {
    static readonly Type Gap=typeof(AllPairs).GetNestedType("Closest",BindingFlags.NonPublic);
    public static void Main(string[] args){
        int n=int.Parse(args[0]);
        if(n<2)throw new InvalidDataException("Missing frames");
        using var input=new BinaryReader(Console.OpenStandardInput());
        Mesh[] surfaces={new(),new()};
        for(int t=0;t<n;t++){
            int size=input.ReadInt32();
            if(size<4||size>128*1024*1024)throw new InvalidDataException("Frame length");
            using var frame=new BinaryReader(new MemoryStream(input.ReadBytes(size),false));
            if(frame.ReadInt32()!=t)throw new InvalidDataException("Frame order");
            foreach(var mesh in surfaces)mesh.Load(frame);
            if(frame.BaseStream.Position!=size)throw new InvalidDataException("Frame payload");
            var closest=Activator.CreateInstance(Gap,surfaces[0],surfaces[1]);
            double mm=Math.Sqrt((double)Gap.GetField("squared").GetValue(closest))*1000;
            int i=(int)Gap.GetField("i").GetValue(closest),j=(int)Gap.GetField("j").GetValue(closest);
            var part=surfaces[0].material[i];
            var interval=t>0?new Measure(surfaces,0,1,t==n-1):null;
            Console.WriteLine(JsonSerializer.Serialize(new {tick=t,i,j,part,mm,checks=interval?.checks??0,
                flags=interval?.rows.Count??0,example=interval?.rows.Count>0?interval.rows[0]:null}));
        }
        if(input.BaseStream.ReadByte()!=-1)throw new InvalidDataException("Unexpected trailing bytes");
    }
}
