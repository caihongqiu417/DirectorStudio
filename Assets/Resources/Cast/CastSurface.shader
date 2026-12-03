Shader "Director/CastSurface" {
 Properties { _MainTex("Palette",2D)="white"{} _Color("Tint",Color)=(1,1,1,1) }
 SubShader {
  Tags { "RenderType"="Opaque" "Queue"="Geometry" }
  Pass {
   Tags { "LightMode"="ForwardBase" }
   CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   #pragma multi_compile_fwdbase
   #pragma multi_compile_fog
   #include "UnityCG.cginc"
   #include "Lighting.cginc"
   #include "AutoLight.cginc"
   sampler2D _MainTex; fixed4 _Color;
   struct Frag { float4 pos:SV_POSITION;float2 uv:TEXCOORD0;half3 normal:TEXCOORD1;
     float3 world:TEXCOORD2; SHADOW_COORDS(3) UNITY_FOG_COORDS(4) };
   Frag vert(appdata_base v) {
     Frag o;o.pos=UnityObjectToClipPos(v.vertex);o.uv=v.texcoord.xy;
     o.normal=UnityObjectToWorldNormal(v.normal);o.world=mul(unity_ObjectToWorld,v.vertex).xyz;
     TRANSFER_SHADOW(o); UNITY_TRANSFER_FOG(o,o.pos); return o;
   }
   fixed4 frag(Frag i):SV_Target {
     half3 normal=normalize(i.normal),light=normalize(UnityWorldSpaceLightDir(i.world));
     half diffuse=saturate(dot(normal,light)); UNITY_LIGHT_ATTENUATION(shadow,i,i.world);
     half3 ambient=max(half3(.23,.24,.26),ShadeSH9(half4(normal,1)));
     fixed4 color=tex2D(_MainTex,i.uv)*_Color;
     color.rgb*=ambient+_LightColor0.rgb*diffuse*shadow; UNITY_APPLY_FOG(i.fogCoord,color);return color;
   }
   ENDCG
  }
  UsePass "Legacy Shaders/VertexLit/SHADOWCASTER"
 }
}
