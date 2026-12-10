#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <codecapi.h>
#include <wincodec.h>
#include <wrl/client.h>
#include <algorithm>
#include <limits>
#include <memory>
#include <vector>

using Microsoft::WRL::ComPtr;

namespace {
void Check(HRESULT result)
{
    if (FAILED(result)) throw result;
}

// 每次导出独占 WIC、Sink Writer 和一帧 BGRA 暂存；这些对象在发起编码的同一工作线程释放。
struct Movie
{
    bool com = false, media = false;
    ComPtr<IWICImagingFactory> wic;
    ComPtr<IMFSinkWriter> writer;
    UINT width = 0, height = 0, fps = 0;
    DWORD stream = 0;
    LONGLONG frames = 0;
    std::vector<BYTE> bgra;

    ~Movie()
    {
        writer.Reset(); wic.Reset();
        if (media) MFShutdown();
        if (com) CoUninitialize();
    }

    ComPtr<IWICBitmapFrameDecode> Image(const wchar_t* path)
    {
        ComPtr<IWICBitmapDecoder> file;
        Check(wic->CreateDecoderFromFilename(path,nullptr,GENERIC_READ,WICDecodeMetadataCacheOnDemand,&file));
        ComPtr<IWICBitmapFrameDecode> image;
        Check(file->GetFrame(0,&image));
        return image;
    }

    ComPtr<IMFMediaType> Type(const GUID& format)
    {
        ComPtr<IMFMediaType> type;
        Check(MFCreateMediaType(&type));
        Check(type->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Video));
        Check(type->SetGUID(MF_MT_SUBTYPE,format));
        Check(type->SetUINT32(MF_MT_INTERLACE_MODE,MFVideoInterlace_Progressive));
        Check(type->SetUINT32(MF_MT_YUV_MATRIX,MFVideoTransferMatrix_BT709));
        Check(type->SetUINT32(MF_MT_VIDEO_PRIMARIES,MFVideoPrimaries_BT709));
        Check(type->SetUINT32(MF_MT_TRANSFER_FUNCTION,MFVideoTransFunc_709));
        Check(type->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE,MFNominalRange_16_235));
        Check(MFSetAttributeSize(type.Get(),MF_MT_FRAME_SIZE,width,height));
        Check(MFSetAttributeRatio(type.Get(),MF_MT_FRAME_RATE,fps,1));
        Check(MFSetAttributeRatio(type.Get(),MF_MT_PIXEL_ASPECT_RATIO,1,1));
        return type;
    }

    void Open(const wchar_t* target,const wchar_t* first,int frameRate)
    {
        if (frameRate<1 || frameRate>240) throw E_INVALIDARG;
        fps=frameRate;
        Check(CoInitializeEx(nullptr,COINIT_MULTITHREADED));com=true;
        Check(MFStartup(MF_VERSION));media=true;
        Check(CoCreateInstance(CLSID_WICImagingFactory,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&wic)));
        auto image=Image(first);Check(image->GetSize(&width,&height));
        // NV12 每个色度样本覆盖 2×2 像素；WIC 与 MF 的内存字节数都是 UINT32。
        UINT64 pixels=UINT64(width)*height;
        if (!width || !height || width%2 || height%2 || pixels>UINT_MAX/4) throw MF_E_INVALIDMEDIATYPE;
        bgra.resize(static_cast<size_t>(pixels)*4);
        ComPtr<IMFAttributes> settings;Check(MFCreateAttributes(&settings,2));
        Check(settings->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS,TRUE));
        Check(settings->SetUINT32(MF_SINK_WRITER_DISABLE_THROTTLING,TRUE));
        Check(MFCreateSinkWriterFromURL(target,nullptr,settings.Get(),&writer));
        auto output=Type(MFVideoFormat_H264);
        // 离线排演以每像素每帧约 0.22 bit 为目标码率，小画幅至少 2 Mbit/s。
        UINT rate=static_cast<UINT>(std::clamp<UINT64>(pixels*fps*22/100,2000000,100000000));
        Check(output->SetUINT32(MF_MT_AVG_BITRATE,rate));
        Check(output->SetUINT32(MF_MT_MPEG2_PROFILE,eAVEncH264VProfile_High));
        Check(writer->AddStream(output.Get(),&stream));
        auto input=Type(MFVideoFormat_NV12);
        Check(input->SetUINT32(MF_MT_DEFAULT_STRIDE,width));
        Check(writer->SetInputMediaType(stream,input.Get(),nullptr));
        Check(writer->BeginWriting());
    }

    // WIC 逐行输出 B,G,R,A；Y 平面保持自顶向下。每 2×2 像素共用一对有限范围 BT.709 色度。
    void ToNV12(BYTE* dest)
    {
        BYTE* chroma=dest+size_t(width)*height;
        for (UINT y=0;y<height;y+=2)
        {
            for (UINT x=0;x<width;x+=2)
            {
                int red=0,green=0,blue=0;
                for(UINT dy=0;dy<2;dy++) for(UINT dx=0;dx<2;dx++)
                {
                    size_t pixel=size_t(y+dy)*width+x+dx;
                    const BYTE* p=bgra.data()+pixel*4;
                    blue+=p[0];green+=p[1];red+=p[2];
                    dest[pixel]=BYTE(16+((47*p[2]+157*p[1]+16*p[0]+128)>>8));
                }
                size_t uv=size_t(y/2)*width+x;
                chroma[uv]=BYTE(128+((-26*red-87*green+113*blue+512)>>10));
                chroma[uv+1]=BYTE(128+((112*red-102*green-10*blue+512)>>10));
            }
        }
    }

    void Write(const wchar_t* path)
    {
        auto image=Image(path);UINT w,h;Check(image->GetSize(&w,&h));
        if (w!=width || h!=height) throw MF_E_INVALIDMEDIATYPE;
        ComPtr<IWICFormatConverter> converter;
        Check(wic->CreateFormatConverter(&converter));
        Check(converter->Initialize(image.Get(),GUID_WICPixelFormat32bppBGRA,WICBitmapDitherTypeNone,nullptr,0,WICBitmapPaletteTypeCustom));
        Check(converter->CopyPixels(nullptr,width*4,static_cast<UINT>(bgra.size()),bgra.data()));
        DWORD bytes=width*height+width*height/2;
        ComPtr<IMFMediaBuffer> buffer;Check(MFCreateMemoryBuffer(bytes,&buffer));
        BYTE* dest=nullptr;Check(buffer->Lock(&dest,nullptr,nullptr));
        ToNV12(dest);Check(buffer->Unlock());Check(buffer->SetCurrentLength(bytes));
        ComPtr<IMFSample> sample;Check(MFCreateSample(&sample));Check(sample->AddBuffer(buffer.Get()));
        // MF 时间单位是 100 纳秒。分别除相邻帧号，避免把每帧不足一个时钟单位的余数累积到片尾。
        LONGLONG start=frames*10000000/fps,end=(frames+1)*10000000/fps;
        Check(sample->SetSampleTime(start));Check(sample->SetSampleDuration(end-start));
        Check(writer->WriteSample(stream,sample.Get()));++frames;
    }
};
}

extern "C" __declspec(dllexport) HRESULT __cdecl OpenDirectorMovie(const wchar_t* output,const wchar_t* first,int fps,Movie** handle)
{
    *handle=nullptr;
    try { auto movie=std::make_unique<Movie>();movie->Open(output,first,fps);*handle=movie.release();return S_OK; }
    catch(HRESULT hr){return hr;} catch(const std::bad_alloc&){return E_OUTOFMEMORY;}
}
extern "C" __declspec(dllexport) HRESULT __cdecl WriteDirectorFrame(Movie* movie,const wchar_t* path)
{
    try {movie->Write(path);return S_OK;}
    catch(HRESULT hr){return hr;} catch(const std::bad_alloc&){return E_OUTOFMEMORY;}
}
extern "C" __declspec(dllexport) HRESULT __cdecl CloseDirectorMovie(Movie* movie,int finish)
{
    std::unique_ptr<Movie> owned(movie);
    return finish ? movie->writer->Finalize() : S_OK;
}
