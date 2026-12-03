Texture2DArray<float4> _BasePage0, _BasePage1, _BasePage2, _BasePage3, _BasePage4;
Texture2DArray<float4> _NormalPage0, _NormalPage1, _NormalPage2, _NormalPage3, _NormalPage4;
Texture2DArray<float4> _RoughPage0, _RoughPage1, _RoughPage2, _RoughPage3, _RoughPage4;

float4 ReadBasePage(float tag,float2 uv,float wrap,float footprint)
{
    int section=(int)tag/2048,layer=(int)tag-section*2048;
    float size=256*(1<<section);
    float3 coord=float3(ImportedUv(uv,wrap,.5/size),layer);
    float lod=max(0.0,log2(max(1.0,size*footprint)));
    if(section==0)return _BasePage0.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==1)return _BasePage1.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==2)return _BasePage2.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==3)return _BasePage3.SampleLevel(sampler_linear_repeat,coord,lod);
    return _BasePage4.SampleLevel(sampler_linear_repeat,coord,lod);
}

float4 ReadNormalPage(float tag,float2 uv,float wrap,float footprint)
{
    int section=(int)tag/2048,layer=(int)tag-section*2048;
    float size=256*(1<<section);
    float3 coord=float3(ImportedUv(uv,wrap,.5/size),layer);
    float lod=max(0.0,log2(max(1.0,size*footprint)));
    if(section==0)return _NormalPage0.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==1)return _NormalPage1.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==2)return _NormalPage2.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==3)return _NormalPage3.SampleLevel(sampler_linear_repeat,coord,lod);
    return _NormalPage4.SampleLevel(sampler_linear_repeat,coord,lod);
}

float4 ReadRoughPage(float tag,float2 uv,float wrap,float footprint)
{
    int section=(int)tag/2048,layer=(int)tag-section*2048;
    float size=256*(1<<section);
    float3 coord=float3(ImportedUv(uv,wrap,.5/size),layer);
    float lod=max(0.0,log2(max(1.0,size*footprint)));
    if(section==0)return _RoughPage0.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==1)return _RoughPage1.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==2)return _RoughPage2.SampleLevel(sampler_linear_repeat,coord,lod);
    if(section==3)return _RoughPage3.SampleLevel(sampler_linear_repeat,coord,lod);
    return _RoughPage4.SampleLevel(sampler_linear_repeat,coord,lod);
}