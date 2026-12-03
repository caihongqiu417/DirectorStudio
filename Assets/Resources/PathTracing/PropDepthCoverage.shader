Shader "Hidden/Director/PropDepthCoverage"
{
    Properties { _Alone("Prop depth", 2D)="black"{} _Scene("Film depth", 2D)="black"{} }
    SubShader { Pass {
        Cull Off ZTest Always ZWrite Off
        CGPROGRAM
        #pragma vertex vert_img
        #pragma fragment frag
        #pragma target 4.0
        #include "UnityCG.cginc"
        Texture2D<float> _Alone, _Scene;

        float4 frag(v2f_img i) : SV_Target
        {
            // 两张纹理用相同的物理像素和深度格式生成。用 texel load 避免相邻轮廓间插值。
            int3 pixel=int3(i.pos.xy,0);
            float prop=_Alone.Load(pixel);
            #if defined(UNITY_REVERSED_Z)
            if(prop<=0)return float4(0,0,0,1);
            #else
            if(prop>=1)return float4(0,0,0,1);
            #endif
            float depth=_Scene.Load(pixel);
            bool same=abs(asint(prop)-asint(depth))<=1;
            return same ? float4(0,1,0,1) : float4(1,0,0,1);
        }
        ENDCG
    }}
}
