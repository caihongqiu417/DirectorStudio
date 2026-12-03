Shader "DirectorStudio/Pose Silhouette"
{
    Properties { _MainTex("Cutout",2D)="white"{} _Cutoff("Cutout",Float)=0 _Color("Tint",Color)=(1,1,1,1) }
    SubShader { Pass {
        Cull Off ZWrite On
        CGPROGRAM
        #pragma vertex vert
        #pragma fragment frag
        #include "UnityCG.cginc"
        sampler2D _MainTex;float4 _MainTex_ST,_Color;float _Cutoff;
        struct V {float4 pos:SV_POSITION;float2 uv:TEXCOORD0;};
        V vert(appdata_base v){V o;o.pos=UnityObjectToClipPos(v.vertex);o.uv=TRANSFORM_TEX(v.texcoord,_MainTex);return o;}
        float4 frag(V i):SV_Target{clip(tex2D(_MainTex,i.uv).a*_Color.a-max(.05,_Cutoff));return 1;}
        ENDCG
    }}
}
