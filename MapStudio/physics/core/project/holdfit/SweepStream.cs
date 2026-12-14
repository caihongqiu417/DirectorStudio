// Re-use the existing sweep implementation. One uncompressed frame in memory.
using System;
using System.IO;
using System.Text.Json;
using System.Collections.Generic;

static class SweepStream {
    public static void Main(string[] args) {
        using var input=new BinaryReader(Console.OpenStandardInput());
        int n=int.Parse(args[0]);
        Mesh[] meshes={new(),new(),new(),new(),new()};
        for (int tick=0;tick<n;tick++){
            int size=input.ReadInt32();
            if(size<4 || size>128*1024*1024)throw new InvalidDataException("Frame size");
            using var reader=new BinaryReader(new MemoryStream(input.ReadBytes(size)));
            if(reader.ReadInt32()!=tick)throw new InvalidDataException("Order");
            foreach(var m in meshes)m.Load(reader);
            if(reader.BaseStream.Position!=size)throw new InvalidDataException("Truncated frame");
            if(tick==0)continue;
            var rows=new List<object>();
            int checks=0;
            for(int a=0;a<5;a++)for(int b=a+1;b<5;b++){
                var pair=new Measure(meshes,a,b,tick==n-1);
                rows.AddRange(pair.rows);
                checks+=pair.checks;
            }
            Console.WriteLine(JsonSerializer.Serialize(new {tick=tick-1,checks,rows}));
        }
        if(input.BaseStream.ReadByte()!=-1)throw new InvalidDataException("Trailing bytes");
    }
}
