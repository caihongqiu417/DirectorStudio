using System;
using System.Globalization;
using System.IO;
using System.Text;
using UnityEngine;

/* Radiance RGBE 保存每像素的三个尾数和共用指数。上传线性半浮点，保留比白色亮的光源。 */
internal static class RadianceMap
{
    static readonly ushort[] half=BuildTable();

    static ushort[] BuildTable()
    {
        var table=new ushort[65536];
        for(int e=1;e<256;e++){
            double unit=Math.Pow(2,e-136);
            for(int v=0;v<256;v++)table[(e<<8)+v]=Mathf.FloatToHalf((float)Math.Min(65504,v*unit));
        }
        return table;
    }

    internal static Texture2D Load(string path)
    {
        using(var input=new BinaryReader(File.OpenRead(path))){
            string Line(){
                var text=new StringBuilder();
                for(int i=0;i<4096;i++){byte b=input.ReadByte();if(b==10)return text.ToString().TrimEnd('\r');text.Append((char)b);}
                throw new InvalidDataException("HDR 标头的行过长。");
            }
            string magic=Line();
            if(magic!="#?RADIANCE"&&magic!="#?RGBE")throw new InvalidDataException("请选择 Radiance RGBE 全景 HDR。");
            string line;bool rgbe=false;
            while((line=Line())!="")if(line=="FORMAT=32-bit_rle_rgbe")rgbe=true;
            if(!rgbe)throw new InvalidDataException("该 HDR 的颜色编码不受支持。");
            var dims=Line().Split(new[]{' ','\t'},StringSplitOptions.RemoveEmptyEntries);
            if(dims.Length!=4||(dims[0]!="-Y"&&dims[0]!="+Y")||(dims[2]!="+X"&&dims[2]!="-X")||
               !int.TryParse(dims[1],NumberStyles.None,CultureInfo.InvariantCulture,out int h)||!int.TryParse(dims[3],NumberStyles.None,CultureInfo.InvariantCulture,out int w)||
               w<2||h<1||w>8192||h>4096||w!=h*2)throw new InvalidDataException("请使用 2:1 经纬全景，最大 8192 × 4096 像素。");
            var map=new Texture2D(w,h,TextureFormat.RGBAHalf,false,true){name=Path.GetFileNameWithoutExtension(path),wrapModeU=TextureWrapMode.Repeat,wrapModeV=TextureWrapMode.Clamp,filterMode=FilterMode.Bilinear};
            try{
                var pixels=map.GetRawTextureData<ushort>();var row=new byte[w*4];
                void Write(int x,int y,int r,int g,int b,int exponent){
                    int ix=dims[2]=="+X"?x:w-x-1,iy=dims[0]=="-Y"?h-y-1:y;
                    int i=4*(iy*w+ix),e=exponent<<8;
                    pixels[i]=half[e+r];pixels[i+1]=half[e+g];pixels[i+2]=half[e+b];pixels[i+3]=0x3c00;
                }
                for(int y=0;y<h;y++){
                    int r=input.ReadByte(),g=input.ReadByte(),b=input.ReadByte(),e=input.ReadByte();
                    if(w>=8&&r==2&&g==2&&b<128){
                        if((b*256+e)!=w)throw new InvalidDataException("HDR 扫描行宽度不一致。");
                        for(int c=0;c<4;c++){
                            int x=0;
                            while(x<w){
                                int code=input.ReadByte(),count=code>128?code-128:code;
                                if(count==0||x+count>w)throw new InvalidDataException("HDR 的像素段长度无效。");
                                int at=c*w+x;
                                if(code>128){byte v=input.ReadByte();for(int j=0;j<count;j++)row[at+j]=v;}
                                else for(int j=0;j<count;j++)row[at+j]=input.ReadByte();
                                x+=count;
                            }
                        }
                        for(int x=0;x<w;x++)Write(x,y,row[x],row[w+x],row[2*w+x],row[3*w+x]);
                    }else{
                        int x=0,shift=0,pr=0,pg=0,pb=0,pe=0;
                        while(x<w){
                            if(r==1&&g==1&&b==1){
                                long n=(long)e<<shift;
                                if(x==0||shift>24||n>w-x)throw new InvalidDataException("HDR 的旧式重复段无效。");
                                for(int j=0;j<n;j++)Write(x++,y,pr,pg,pb,pe);
                                shift+=8;
                            }else{Write(x++,y,r,g,b,e);pr=r;pg=g;pb=b;pe=e;shift=0;}
                            if(x<w){r=input.ReadByte();g=input.ReadByte();b=input.ReadByte();e=input.ReadByte();}
                        }
                    }
                }
                map.Apply(false,true);return map;
            }catch{UnityEngine.Object.Destroy(map);throw;}
        }
    }
}
