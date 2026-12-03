Shader "Director/FilmGrade"
{
 Properties { _MainTex ("Source image", 2D) = "white" {} _FilmCube ("SDR 3D LUT", 3D) = "" {} }
 SubShader { Cull Off ZWrite Off ZTest Always
  Pass { CGPROGRAM
   #pragma vertex vert_img
   #pragma fragment grade
   #pragma target 3.5
   #include "UnityCG.cginc"
   sampler2D _MainTex;
   sampler3D _FilmCube;
   float _CubeSize; float3 _CubeMin,_CubeMax;
   int _Count; float4 _Stages[16],_ShadowTint,_HighlightTint;
   float _Skin;
   float Lum(float3 c){return dot(c,float3(.2126,.7152,.0722));}
   float3 Tint(float3 color){return color/max(.01,Lum(color));}
   float SkinWeight(float3 c){
     float3 rg=c/max(.00001,c.r+c.g+c.b);
     return smoothstep(.34,.44,rg.r)*(1-smoothstep(.57,.66,rg.r))*smoothstep(.016,.075,rg.g-rg.b)*_Skin;
   }
   float3 ToSRGB(float3 x){return lerp(12.92*x,1.055*pow(x,1.0/2.4)-.055,step(.0031308,x));}
   float3 FromSRGB(float3 x){return lerp(x/12.92,pow((x+.055)/1.055,2.4),step(.04045,x));}
   float3 CubeTexel(float3 cell){return tex3Dlod(_FilmCube,float4((cell+.5)/_CubeSize,0)).rgb;}
   float3 CubeSample(float3 encoded)
   {
     float3 grid=saturate((encoded-_CubeMin)/(_CubeMax-_CubeMin))*(_CubeSize-1);
     float3 cell=min(floor(grid),_CubeSize-2),f=grid-cell;
     // 在包含此颜色的四面体中取四个顶点。R 索引对应纹理 x。
     const float3 X=float3(1,0,0),Y=float3(0,1,0),Z=float3(0,0,1);
     float3 a,b,t;
     if(f.x>=f.y){
       if(f.y>=f.z){a=X;b=Y;t=f.xyz;} else if(f.x>=f.z){a=X;b=Z;t=f.xzy;} else{a=Z;b=X;t=f.zxy;}
     }else{
       if(f.x>=f.z){a=Y;b=X;t=f.yxz;} else if(f.y>=f.z){a=Y;b=Z;t=f.yzx;} else{a=Z;b=Y;t=f.zyx;}
     }
     float3 c0=CubeTexel(cell),c1=CubeTexel(cell+a),c2=CubeTexel(cell+a+b),c3=CubeTexel(cell+1);
     return c0+(c1-c0)*t.x+(c2-c1)*t.y+(c3-c2)*t.z;
   }
   float4 grade(v2f_img i):SV_Target
   {
    float3 c=max(0,tex2D(_MainTex,i.uv).rgb);
    float skin=SkinWeight(c);
    for(int k=0;k<_Count;k++){
      float a=_Stages[k].y;int op=(int)_Stages[k].x;
      float l=Lum(c);
      if(op==0)c*=exp2(a);
      else if(op==1)c*=pow(max(.00001,l)/.18,clamp(a,-.8,1));
      else if(op==2)c=lerp(l.xxx,c,max(0,1+a*(1-.65*skin)));
      else if(op==3){
        float3 pigment=lerp(Tint(_ShadowTint.rgb),Tint(_HighlightTint.rgb),smoothstep(.055,.78,l));
        c*=lerp(float3(1,1,1),pigment,saturate(a)*(1-.8*skin));
      }
      else if(op==4)c+=a*.15*(1-saturate(l));
      else if(op==5)c*=exp2(float3(.25,.03,-.28)*a*(1-.65*skin));
      else if(op==6){
        float3 encoded=ToSRGB(saturate(c));
        float3 graded=saturate(CubeSample(encoded));
        c=FromSRGB(lerp(encoded,graded,saturate(a)))+max(c-1,0);
        skin=SkinWeight(c);
      }
      c=max(c,0);
    }
    return float4(c,1);
   }
  ENDCG }
 }
}
