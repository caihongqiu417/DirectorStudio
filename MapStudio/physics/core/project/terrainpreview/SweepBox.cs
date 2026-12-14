using System;
using System.IO;
using System.Text.Json;

static class SweepBox {
    public static void Main(string[] args) {
        using var input=new BinaryReader(Console.OpenStandardInput());
        int count=int.Parse(args[0]);
        var pair=new Mesh[]{new(),new()};
        for(int f=0;f<count;f++){
            int n=input.ReadInt32();
            if(n<8||n>128*1024*1024)throw new InvalidDataException("Size");
            using var r=new BinaryReader(new MemoryStream(input.ReadBytes(n)));
            foreach(var m in pair)m.Load(r);
            if(r.BaseStream.Position!=n)throw new InvalidDataException("Partial frame");
            if(f==0)continue;
            var audit=new Measure(pair,0,1,f==count-1);
            Console.WriteLine(JsonSerializer.Serialize(new {tick=f-1,audit.checks,audit.rows}));
        }
        if(input.BaseStream.ReadByte()!=-1)throw new InvalidDataException("Extra bytes");
    }
}
