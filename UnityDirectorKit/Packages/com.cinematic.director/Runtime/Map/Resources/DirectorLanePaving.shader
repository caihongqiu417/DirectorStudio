Shader "CinematicDirector/Lane Paving"
{
    Properties { _MainTex("Stone detail",2D)="gray"{} _Blockout("Blockout",Float)=0 }
    SubShader
    {
        Tags { "RenderType"="Opaque" "Queue"="Geometry+1" }
        Offset -1,-1
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows
        #pragma target 3.5
        sampler2D _MainTex;
        float _Blockout;
        struct Input { float2 uv_MainTex; float4 color:COLOR; };
        void surf(Input i,inout SurfaceOutputStandard o)
        {
            float2 p=i.uv_MainTex;
            float edge=smoothstep(.83,.91,i.color.r);
            float2 block=p/float2(.44,.33);
            block.x+=.5*fmod(floor(block.y),2);
            float2 border=min(frac(block),1-frac(block));
            float mortar=smoothstep(.015,.09,min(border.x,border.y));
            float textureValue=dot(tex2D(_MainTex,p*1.28).rgb,float3(.24,.60,.16));
            float detail=.86+.45*textureValue;
            float3 slab=lerp(float3(.52,.39,.25),float3(.72,.61,.44),mortar)*detail;
            float3 shoulder=lerp(float3(.27,.30,.24),float3(.51,.48,.35),smoothstep(.03,.10,min(frac(p.y*2.8),1-frac(p.y*2.8))));
            float3 rgb=lerp(slab,shoulder,edge);
            float plank=smoothstep(.013,.09,min(frac(p.y*4.4),1-frac(p.y*4.4)));
            rgb=lerp(rgb,lerp(float3(.39,.26,.13),float3(.65,.47,.27),plank)*detail,i.color.a*.85);
            rgb=lerp(rgb*.89,float3(.65,.68,.64),_Blockout*.65);
            #ifndef UNITY_COLORSPACE_GAMMA
                rgb=GammaToLinearSpace(rgb);
            #endif
            o.Albedo=rgb; o.Smoothness=.14; o.Metallic=0;
        }
        ENDCG
    }
    Fallback "Diffuse"
}
