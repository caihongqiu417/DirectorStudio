Shader "Hidden/Director/GazePick"
{
    Properties
    {
        _MainTex ("Opacity", 2D) = "white" {}
        _Color ("Tint", Color) = (1,1,1,1)
        _Cutoff ("Cutout", Range(0,1)) = 0.5
        _DirectorPickId ("Selection", Float) = 0
    }
    CGINCLUDE
    #include "UnityCG.cginc"
    sampler2D _MainTex;
    float4 _MainTex_ST, _Color;
    float _DirectorPickId, _Cutoff;
    struct PickVertex { float4 clip : SV_POSITION; float3 world : TEXCOORD0; float2 uv : TEXCOORD1; };
    PickVertex vert(appdata_base input)
    {
        PickVertex output;
        output.clip=UnityObjectToClipPos(input.vertex);
        output.world=mul(unity_ObjectToWorld,input.vertex).xyz;
        output.uv=TRANSFORM_TEX(input.texcoord,_MainTex);
        return output;
    }
    float4 solid(PickVertex input) : SV_Target { return float4(input.world,_DirectorPickId); }
    float4 cutout(PickVertex input) : SV_Target
    {
        clip(tex2D(_MainTex,input.uv).a*_Color.a-_Cutoff);
        return solid(input);
    }
    float4 translucent(PickVertex input) : SV_Target
    {
        // 半透明片只在有可见覆盖时参与选取。完全透明处可以点到玻璃或发片后方。
        clip(tex2D(_MainTex,input.uv).a*_Color.a-0.01);
        return solid(input);
    }
    ENDCG
    SubShader { Tags { "RenderType"="Opaque" } Pass { Cull Back ZWrite On
        CGPROGRAM
        #pragma vertex vert
        #pragma fragment solid
        ENDCG
    } }
    SubShader { Tags { "RenderType"="TransparentCutout" } Pass { Cull Off ZWrite On
        CGPROGRAM
        #pragma vertex vert
        #pragma fragment cutout
        ENDCG
    } }
    SubShader { Tags { "RenderType"="Transparent" } Pass { Cull Off ZWrite On
        CGPROGRAM
        #pragma vertex vert
        #pragma fragment translucent
        ENDCG
    } }
}
