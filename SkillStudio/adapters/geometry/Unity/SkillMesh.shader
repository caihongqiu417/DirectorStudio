Shader "Hidden/SkillStudio/VertexCache" {
    Properties {
        _Src ("Source", Float) = 1
        _Dst ("Destination", Float) = 0
        _Write ("Depth Write", Float) = 1
    }
    SubShader {
        Pass {
            Cull Off
            Blend [_Src] [_Dst]
            ZWrite [_Write]
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            struct Attributes { float4 pos:POSITION; float4 color:COLOR; };
            struct Interpolants { float4 pos:SV_POSITION; float4 color:COLOR; };
            Interpolants vert(Attributes v) {
                Interpolants o;
                o.pos=UnityObjectToClipPos(v.pos);
                o.color=v.color;
                return o;
            }
            float4 frag(Interpolants v):SV_Target {return v.color;}
            ENDCG
        }
    }
}
