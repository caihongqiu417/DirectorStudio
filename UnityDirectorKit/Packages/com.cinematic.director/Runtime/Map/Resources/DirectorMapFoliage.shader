Shader "CinematicDirector/Map Foliage"
{
    Properties
    {
        _MainTex("Colour and coverage",2D)="white"{}
        _Color("Tint",Color)=(1,1,1,1)
        _Cutoff("Leaf coverage",Range(0,1))=.25
        _Cliff("Rock weathering",Float)=0
    }
    SubShader
    {
        Tags { "Queue"="AlphaTest" "RenderType"="TransparentCutout" }
        Cull Off
        CGPROGRAM
        #pragma surface surf Lambert alphatest:_Cutoff addshadow fullforwardshadows
        #pragma target 3.5
        #pragma multi_compile_instancing
        sampler2D _MainTex;
        fixed4 _Color;
        float _Cliff;
        struct Input {float2 uv_MainTex;float3 worldNormal;};
        void surf(Input i,inout SurfaceOutput o)
        {
            fixed4 c=tex2D(_MainTex,i.uv_MainTex)*_Color;
            o.Albedo=c.rgb*.74;
            if(_Cliff>.5)
            {
                float stone=dot(c.rgb,float3(.25,.64,.11));
                float up=saturate(normalize(i.worldNormal).y);
                float moss=smoothstep(.33,.86,up)*smoothstep(.15,.55,stone)*.49;
                o.Albedo=lerp(stone*float3(.84,.91,.97),stone*float3(.58,.76,.37),moss)*.82;
            }
            o.Alpha=c.a;
        }
        ENDCG
    }
    Fallback "Transparent/Cutout/Diffuse"
}
