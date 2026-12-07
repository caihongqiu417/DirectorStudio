Shader "DirectorStudio/Film Post"
{
 Properties { _MainTex ("Scene", 2D) = "black" {} _Bloom ("Bloom", 2D) = "black" {} }
 SubShader {
  Cull Off ZWrite Off ZTest Always
  CGINCLUDE
  #include "UnityCG.cginc"
  sampler2D _MainTex,_Bloom; float4 _MainTex_TexelSize;
  float _Threshold,_Knee,_BloomGain,_Vignette,_Filmic,_Exposure,_Radial,_Chroma,_Flash;
  float4 _Center,_FlashTint,_Ripple;
  struct v2f { float4 pos:SV_POSITION; float2 uv:TEXCOORD0; };
  v2f vert(appdata_img v){ v2f o; o.pos=UnityObjectToClipPos(v.vertex); o.uv=v.texcoord; return o; }
  half3 Box(float2 uv,float d){
    float4 o=_MainTex_TexelSize.xyxy*float4(-d,-d,d,d);
    return (tex2D(_MainTex,uv+o.xy).rgb+tex2D(_MainTex,uv+o.zy).rgb+tex2D(_MainTex,uv+o.xw).rgb+tex2D(_MainTex,uv+o.zw).rgb)*.25;
  }
  ENDCG
  // 0 取高光并缩小一半
  Pass { CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   half4 frag(v2f i):SV_Target {
     half3 c=min(Box(i.uv,1),40);
     half b=max(c.r,max(c.g,c.b));
     half soft=clamp(b-_Threshold+_Knee,0,2*_Knee); soft=soft*soft/(4*_Knee+1e-4);
     return half4(c*max(soft,b-_Threshold)/max(b,1e-4),1);
   } ENDCG }
  // 1 逐级缩小
  Pass { CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   half4 frag(v2f i):SV_Target { return half4(Box(i.uv,1),1); } ENDCG }
  // 2 逐级放大并叠回上一级
  Pass { Blend One One
   CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   half4 frag(v2f i):SV_Target { return half4(Box(i.uv,.5),1); } ENDCG }
  // 3 合成：冲击时的径向模糊与色散、泛光、闪白、暗角、电影色调
  Pass { CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   half4 frag(v2f i):SV_Target {
     float2 uv=i.uv;
     if(_Ripple.z>.00005){   // 冲击波：一圈向外扩散的折射
       float2 d=(uv-_Center.xy)*float2(_Ripple.w,1); float r=length(d);
       float band=(r-_Ripple.x)/max(.001,_Ripple.y);
       uv+=normalize(d+1e-5)*float2(1/_Ripple.w,1)*exp(-band*band)*_Ripple.z*sign(-band);
     }
     float2 to=uv-_Center.xy;
     half3 c=0;
     if(_Radial>.0005){ for(int k=0;k<8;k++)c+=tex2D(_MainTex,_Center.xy+to*(1-_Radial*k/8.0)).rgb; c/=8; }
     else c=tex2D(_MainTex,uv).rgb;
     if(_Chroma>.0005){
       c.r=lerp(c.r,tex2D(_MainTex,uv+to*_Chroma).r,.85);
       c.b=lerp(c.b,tex2D(_MainTex,uv-to*_Chroma).b,.85);
     }
     c+=tex2D(_Bloom,uv).rgb*_BloomGain;
     c+=_FlashTint.rgb*_Flash;
     c*=_Exposure;
     float2 centered=uv-.5;
     c*=1-_Vignette*smoothstep(.10,.62,dot(centered,centered)*1.55);
     if(_Filmic>.5)c=saturate((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14));
     return half4(c,1);
   } ENDCG }
  // 4 快门：把一帧里的几个时刻按权重叠在一起
  Pass { Blend One One
   CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   float _Weight;
   half4 frag(v2f i):SV_Target { return half4(tex2D(_MainTex,i.uv).rgb*_Weight,_Weight); } ENDCG }
 }
}
