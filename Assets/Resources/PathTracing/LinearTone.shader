Shader "Director/PathTracing/LinearTone"
{
    Properties { _MainTex ("Linear radiance", 2D) = "black" {} }
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            sampler2D _MainTex;
            float4 frag(v2f_img i):SV_Target
            {
                float3 hdr=max(0,tex2D(_MainTex,i.uv).rgb);
                float3 display=saturate(hdr*(2.51*hdr+.03)/(hdr*(2.43*hdr+.59)+.14));
                return float4(display,1);
            }
            ENDCG
        }
    }
}