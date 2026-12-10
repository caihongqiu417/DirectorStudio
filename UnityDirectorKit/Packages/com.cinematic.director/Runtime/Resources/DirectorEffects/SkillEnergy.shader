Shader "CinematicDirector/SkillEnergy"
{
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True" }
        Pass
        {
            Cull Off
            ZWrite Off
            Blend SrcAlpha One
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            struct Input
            {
                float4 vertex : POSITION;
                float4 tangent : TANGENT;
                float2 uv : TEXCOORD0;
                float4 color : COLOR;
            };
            struct Pixel
            {
                float4 position : SV_POSITION;
                float2 uv : TEXCOORD0;
                float4 color : COLOR;
            };
            Pixel vert(Input input)
            {
                float3 center = mul(unity_ObjectToWorld, input.vertex).xyz;
                float3 axis = UnityObjectToWorldDir(input.tangent.xyz);
                float3 towardCamera = normalize(_WorldSpaceCameraPos - center);
                float3 side = cross(axis, towardCamera);
                float squared = dot(side, side);
                side = squared > 0.00001 ? side * rsqrt(max(squared, 0.00001)) : UNITY_MATRIX_V[0].xyz;
                Pixel o;
                o.position = UnityWorldToClipPos(center + side * input.tangent.w);
                o.uv = input.uv;
                o.color = input.color;
                return o;
            }
            float4 frag(Pixel p) : SV_Target
            {
                float dist = abs(p.uv.x);
                float glow = exp2(-4.5 * dist * dist);
                float core = exp2(-34.0 * dist * dist);
                float3 light = p.color.rgb * (0.38 + 1.25 * glow) + core * 0.75;
                return float4(light, saturate(p.color.a * (glow + 0.18 * core) * (1.0 - dist * dist)));
            }
            ENDCG
        }
    }
}

