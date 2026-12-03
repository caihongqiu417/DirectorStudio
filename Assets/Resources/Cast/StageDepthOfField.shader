Shader "Director/StageDepthOfField" {
 Properties { _MainTex("Image",2D)="white"{} }
 SubShader { Cull Off ZWrite Off ZTest Always
  Pass { CGPROGRAM
  #pragma vertex vert_img
  #pragma fragment frag
  #include "UnityCG.cginc"
  sampler2D _MainTex; float4 _MainTex_TexelSize, _Lens;
  UNITY_DECLARE_DEPTH_TEXTURE(_CameraDepthTexture);
  fixed4 frag(v2f_img i):SV_Target {
    float2 depthUV=i.uv;
    #if UNITY_UV_STARTS_AT_TOP
      if(_MainTex_TexelSize.y<0) depthUV.y=1-depthUV.y;
    #endif
    float z=max(.01,LinearEyeDepth(SAMPLE_DEPTH_TEXTURE(_CameraDepthTexture,depthUV)));
    float coc=_Lens.x*_Lens.x*abs(z-_Lens.z)/max(.000001,_Lens.y*z*(_Lens.z-_Lens.x));
    float radius=clamp(.5*coc*_MainTex_TexelSize.z/max(.001,_Lens.w),0,8);
    float2 d=abs(_MainTex_TexelSize.xy)*radius;
    fixed4 center=tex2D(_MainTex,i.uv);
    if(radius<.35) return center;
    fixed4 sum=center*2;
    sum+=tex2D(_MainTex,i.uv+d*float2(1,0))+tex2D(_MainTex,i.uv-d*float2(1,0));
    sum+=tex2D(_MainTex,i.uv+d*float2(0,1))+tex2D(_MainTex,i.uv-d*float2(0,1));
    sum+=tex2D(_MainTex,i.uv+d*.707)+tex2D(_MainTex,i.uv-d*.707);
    sum+=tex2D(_MainTex,i.uv+d*float2(.707,-.707))+tex2D(_MainTex,i.uv-d*float2(.707,-.707));
    return sum*.1;
  }
  ENDCG }
 }
}
