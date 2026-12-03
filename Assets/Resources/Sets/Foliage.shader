Shader "DirectorStudio/Coastal Grass"
{
 Properties { _MainTex("Albedo and cutout",2D)="white"{} _Color("Color",Color)=(.83,.87,.72,1) _Cutoff("Leaf edge",Range(0,1))=.38 }
 SubShader { Tags { "Queue"="AlphaTest" "RenderType"="TransparentCutout" } Cull Off
  CGPROGRAM
  #pragma surface surf Lambert alphatest:_Cutoff addshadow vertex:vert
  #pragma target 3.0
  sampler2D _MainTex;fixed4 _Color;float _DirectorClock,_DirectorWind;
  struct Input {float2 uv_MainTex;};
  void vert(inout appdata_full v){
   float3 w=mul(unity_ObjectToWorld,v.vertex).xyz;
   float sway=sin(_DirectorClock*1.7+w.x*1.1+w.z*.8);
   v.vertex.x+=sway*.012*_DirectorWind*saturate(v.vertex.y*4);
  }
  void surf(Input i,inout SurfaceOutput o){fixed4 c=tex2D(_MainTex,i.uv_MainTex);o.Albedo=c.rgb*_Color.rgb;o.Alpha=c.a;o.Emission=c.rgb*.028;}
  ENDCG
 }
 Fallback "Transparent/Cutout/Diffuse"
}
