// 在 VS x64 开发者命令提示符中编译链接 d3d11.lib 和 d3dcompiler.lib。第一个参数为 CoastMaskCheck.hlsl。
#include <d3d11.h>
#include <d3dcompiler.h>
#include <wrl/client.h>
#include <cstdio>
#include <cmath>
using Microsoft::WRL::ComPtr;

int wmain(int argc,wchar_t** argv)
{
    if(argc!=2)return 2;
    ComPtr<ID3DBlob> binary,error;
    HRESULT hr=D3DCompileFromFile(argv[1],nullptr,D3D_COMPILE_STANDARD_FILE_INCLUDE,"Check","cs_5_0",0,0,&binary,&error);
    if(FAILED(hr)){if(error)std::fprintf(stderr,"%s",(char*)error->GetBufferPointer());return 3;}
    ComPtr<ID3D11Device> device;ComPtr<ID3D11DeviceContext> context;
    if(FAILED(D3D11CreateDevice(nullptr,D3D_DRIVER_TYPE_WARP,nullptr,0,nullptr,0,D3D11_SDK_VERSION,&device,nullptr,&context)))return 4;
    ComPtr<ID3D11ComputeShader> shader;
    if(FAILED(device->CreateComputeShader(binary->GetBufferPointer(),binary->GetBufferSize(),nullptr,&shader)))return 5;

    D3D11_BUFFER_DESC desc{};desc.ByteWidth=9*8;desc.Usage=D3D11_USAGE_DEFAULT;desc.BindFlags=D3D11_BIND_UNORDERED_ACCESS;
    desc.MiscFlags=D3D11_RESOURCE_MISC_BUFFER_STRUCTURED;desc.StructureByteStride=8;
    ComPtr<ID3D11Buffer> result,readback;
    if(FAILED(device->CreateBuffer(&desc,nullptr,&result)))return 6;
    D3D11_UNORDERED_ACCESS_VIEW_DESC view{};view.ViewDimension=D3D11_UAV_DIMENSION_BUFFER;view.Buffer.NumElements=9;
    ComPtr<ID3D11UnorderedAccessView> uav;
    if(FAILED(device->CreateUnorderedAccessView(result.Get(),&view,&uav)))return 7;
    context->CSSetShader(shader.Get(),nullptr,0);context->CSSetUnorderedAccessViews(0,1,uav.GetAddressOf(),nullptr);context->Dispatch(1,1,1);
    desc.BindFlags=0;desc.Usage=D3D11_USAGE_STAGING;desc.CPUAccessFlags=D3D11_CPU_ACCESS_READ;desc.MiscFlags=0;desc.StructureByteStride=0;
    if(FAILED(device->CreateBuffer(&desc,nullptr,&readback)))return 8;
    context->CopyResource(readback.Get(),result.Get());D3D11_MAPPED_SUBRESOURCE mapped{};
    if(FAILED(context->Map(readback.Get(),0,D3D11_MAP_READ,0,&mapped)))return 9;
    const int xs[]={-75,-57,-56,-55,0,55,56,57,75};const float expected[]={0,0,.5f,1,1,1,.5f,0,0};
    auto values=static_cast<float*>(mapped.pData);bool ok=true;
    for(int i=0;i<9;i++){std::printf("x=%d m foam=%.6f normalized=%.6f\n",xs[i],values[2*i],values[2*i+1]);
        ok &= std::isfinite(values[2*i+1]) && std::abs(values[2*i+1]-expected[i])<.0001f;}
    context->Unmap(readback.Get(),0);std::printf("%s\n",ok?"D3D11 WARP PASS":"FAIL");return ok?0:10;
}
