Shader "Cinematic Director/Panorama"
{
    Properties
    {
        _MainTex("360 Panorama",2D)="black" {}
        _Yaw("Rotation in turns",Float)=0
        _Gain("Linear gain",Float)=1
        _LinearImage("Linear source",Float)=0
    }
    SubShader
    {
        Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" }
        Cull Off ZWrite Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            sampler2D _MainTex;
            float _Yaw,_Gain,_LinearImage;
            struct Varyings {float4 clip:SV_POSITION;float3 direction:TEXCOORD0;};
            Varyings vert(float4 position:POSITION)
            {
                Varyings o;
                o.clip=UnityObjectToClipPos(position);
                o.direction=position.xyz;
                return o;
            }
            float4 frag(Varyings input):SV_Target
            {
                float3 d=normalize(input.direction);
                // 正前方 +Z 对应图中央，正上方对应顶边。水平方向环绕，仰角限制在两极内。
                float2 uv=float2(.5+atan2(d.x,d.z)/(2*UNITY_PI)-_Yaw,.5+asin(clamp(d.y,-1,1))/UNITY_PI);
                float3 color=tex2D(_MainTex,uv).rgb;
                #ifdef UNITY_COLORSPACE_GAMMA
                if(_LinearImage<.5)color=GammaToLinearSpace(color);
                color=LinearToGammaSpace(max(color*_Gain,0));
                #else
                color*=_Gain;
                #endif
                return float4(color,1);
            }
            ENDCG
        }
    }
}
