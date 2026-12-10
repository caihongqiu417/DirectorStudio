Shader "CinematicDirector/Map Surface"
{
    Properties
    {
        _Color("Tint", Color)=(1,1,1,1)
        _Litter("Forest floor",2D)="gray"{}
        _Gravel("Road gravel",2D)="gray"{}
        _Stone("Rock face",2D)="gray"{}
        _Terrain("Terrain",Float)=0
        _Blockout("Blockout",Float)=0
        _SurfaceTime("Rehearsal time",Float)=0
        [HideInInspector] _SurfaceTint("Terrain color and shallows",2D)="white"{}
        [HideInInspector] _BoundaryField("Road distance and terrain weights",2D)="gray"{}
        [HideInInspector] _RoadTint("Road tint",Vector)=(.76,.63,.44,1)
        [HideInInspector] _MapMeters("Map width (m)",Float)=24
        _RoadShoulder("Road shoulder (m)",Float)=.35
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        LOD 180
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows vertex:vert
        #pragma target 3.5
        struct Input { float4 tint; float4 mask; float3 worldPos; };
        fixed4 _Color;
        sampler2D _Litter, _Gravel, _Stone;
        sampler2D _SurfaceTint, _BoundaryField;
        float4 _RoadTint;
        float _MapMeters,_RoadShoulder;
        float _Terrain, _Blockout, _SurfaceTime;
        void vert(inout appdata_full v, out Input o)
        {
            UNITY_INITIALIZE_OUTPUT(Input,o);
            o.tint=float4(v.color.rgb,v.color.a*2); o.mask=v.texcoord;
            #ifndef UNITY_COLORSPACE_GAMMA
                o.tint.rgb=GammaToLinearSpace(o.tint.rgb);
            #endif
        }
        float hash(float2 p) { return frac(sin(dot(p,float2(127.1,311.7)))*43758.5453); }
        float grain(float2 uv)
        {
            float2 p=floor(uv), t=frac(uv); t=t*t*(3.0-2.0*t);
            return lerp(lerp(hash(p),hash(p+float2(1,0)),t.x),
                        lerp(hash(p+float2(0,1)),hash(p+1.0),t.x),t.y);
        }
        void surf(Input IN,inout SurfaceOutputStandard o)
        {
            float2 p=IN.worldPos.xz;
            float noise=grain(p*1.7);
            float3 base=IN.tint.rgb*_Color.rgb;
            o.Albedo=base;
            o.Smoothness=.11;
            o.Metallic=0;
            if (_Terrain<.5) return;
            if (_Blockout>.5)
            {
                o.Albedo=lerp(float3(.23,.25,.25),base,.40);
                return;
            }
            float2 mapUV=mul(unity_WorldToObject,float4(IN.worldPos,1)).xz/_MapMeters+.5;
            float4 soil=tex2D(_SurfaceTint,mapUV), field=tex2D(_BoundaryField,mapUV);
            // 正值在路内；渐变总宽度按场景米数设定。水面和桥板会遮住路肩。
            float halfFeather=max(_RoadShoulder*.5,max(fwidth(field.x)*.5,.0001));
            float road=smoothstep(-halfFeather,halfFeather,field.x)*(1-saturate(field.w));
            float4 m=float4(0,max(road,IN.mask.x),field.y*(1-road),field.z*(1-road));
            base=lerp(soil.rgb,_RoadTint.rgb,road)*IN.tint.a;
            #ifndef UNITY_COLORSPACE_GAMMA
                base=GammaToLinearSpace(base);
            #endif
            base*=_Color.rgb;
            float3 average=float3(.23,.64,.13);
            float2 uv=p*.72;
            float litter=dot(tex2D(_Litter,uv*.8).rgb,average);
            float gravel=dot(tex2D(_Gravel,uv*1.4+.19).rgb,average);
            float stone=dot(tex2D(_Stone,float2(p.x+p.y*.36,IN.worldPos.y*1.2+p.y*.69)).rgb,average);
            #ifndef UNITY_COLORSPACE_GAMMA
                litter=sqrt(litter); gravel=sqrt(gravel); stone=sqrt(stone);
            #endif
            float surface=lerp(.69+1.03*litter,.68+1.12*gravel,m.y);
            surface=lerp(surface,.49+1.48*stone,m.z);
            float2 slab=p*.95;
            slab.x+=.43*slab.y;
            slab*=float2(2.1,3.3);
            slab.x+=floor(slab.y)*.47;
            float2 border=min(frac(slab),1-frac(slab));
            float joint=smoothstep(.012,.085,min(border.x,border.y));
            float mortar=lerp(.70,1.04,joint);
            surface*=lerp(1,mortar,m.y*.83);
            base*=surface*(.83+.24*noise);

            float river=smoothstep(.18,.81,m.w+(noise-.5)*.09);
            float shallow=saturate(soil.a*(1-road)+.65*(1-river));
            float phase=sin(p.x*5.8+p.y*9.1+grain(p*.9)*5.7-_SurfaceTime*1.5);
            float weave=sin(p.x*12.8-p.y*4.7+.9*phase+_SurfaceTime*.75);
            float crest=smoothstep(.71,.96,phase*.69+weave*.31);
            float3 teal=lerp(float3(.006,.125,.111),float3(.031,.245,.185),shallow);
            #ifdef UNITY_COLORSPACE_GAMMA
                teal=LinearToGammaSpace(teal);
            #endif
            teal*=.77+.35*grain(p*.72);
            teal+=crest*(.026+.035*shallow);
            float bank=4*river*(1-river);
            base=lerp(base,teal,river);
            base=lerp(base,float3(.38,.52,.40),bank*(.29+.43*crest));
            o.Albedo=base;
            o.Smoothness=lerp(.10,.31,river);
        }
        ENDCG
    }
    Fallback "Diffuse"
}
