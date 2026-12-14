using System;
using System.IO;
using System.Text.Json;
static class Probe {
    public static void Main(string[] args){
        using var input=new BinaryReader(Console.OpenStandardInput());
        int n=int.Parse(args[0]);
        Mesh[] mesh={new(),new()};
        for(int t=0;t<n;t++){
            int size=input.ReadInt32();
            if(size<=0||size>1<<24)throw new InvalidDataException();
            using var r=new BinaryReader(new MemoryStream(input.ReadBytes(size),false));
            if(r.ReadInt32()!=t)throw new InvalidDataException();
            foreach(var m in mesh)m.Load(r);
            if(r.BaseStream.Position!=size)throw new InvalidDataException();
            if(t==0)continue;
            var hits=new Measure(mesh,0,1,t==n-1);
            Console.WriteLine(JsonSerializer.Serialize(new{tick=t,hits.checks,hits.rows}));
        }
        if(input.BaseStream.ReadByte()!=-1)throw new InvalidDataException();
    }
}
