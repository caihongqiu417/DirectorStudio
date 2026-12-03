Shader "Hidden/Director/UnpackNormals"
{
 Properties { _MainTex ("Packed normals", 2D) = "bump" {} }
 SubShader { Cull Off ZTest Always ZWrite Off Pass {
 CGPROGRAM
 #pragma vertex vert_img
 #pragma fragment frag
 #include "UnityCG.cginc"
 sampler2D _MainTex;
 float4 frag(v2f_img i):SV_Target {return float4(UnpackNormal(tex2D(_MainTex,i.uv))*.5+.5,1);}
 ENDCG
 } }
}