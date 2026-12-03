Shader "DirectorStudio/Animatic"
{
    Properties { _MainTex("Board",2D)="black"{} }
    SubShader { Pass {
        Cull Off ZWrite Off ZTest Always
        CGPROGRAM
        #pragma vertex vert_img
        #pragma fragment frag
        #include "UnityCG.cginc"
        sampler2D _MainTex;
        float4 _Gate,_Crop;
        float4 frag(v2f_img i):SV_Target
        {
            float2 uv=(i.uv-_Gate.xy)/_Gate.zw;
            if(any(uv<0)||any(uv>1))return float4(0,0,0,1);
            return float4(tex2D(_MainTex,_Crop.xy+uv*_Crop.zw).rgb,1);
        }
        ENDCG
    } }
}
