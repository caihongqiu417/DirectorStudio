#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wrl/client.h>
#include <algorithm>
#include <memory>
#include <new>
#include <cstring>

using Microsoft::WRL::ComPtr;

struct FilmWriter {
    ComPtr<IMFSinkWriter> writer;
    DWORD video = 0, audio = 0;
    int width = 0, height = 0, fps = 0;
    bool ownsCom = false, mediaStarted = false;
    ~FilmWriter() { writer.Reset(); if (mediaStarted) MFShutdown(); if (ownsCom) CoUninitialize(); }
};

#define REQUIRE(call) do { HRESULT result = (call); if (FAILED(result)) return result; } while (0)

static HRESULT ConfigureVideo(IMFMediaType* type, const GUID& subtype, int width, int height, int fps)
{
    REQUIRE(type->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video));
    REQUIRE(type->SetGUID(MF_MT_SUBTYPE, subtype));
    REQUIRE(type->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive));
    REQUIRE(MFSetAttributeSize(type, MF_MT_FRAME_SIZE, width, height));
    REQUIRE(MFSetAttributeRatio(type, MF_MT_FRAME_RATE, fps, 1));
    REQUIRE(MFSetAttributeRatio(type, MF_MT_PIXEL_ASPECT_RATIO, 1, 1));
    REQUIRE(type->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709));
    REQUIRE(type->SetUINT32(MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709));
    return type->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235);
}

static HRESULT ConfigureAudio(IMFMediaType* type, const GUID& subtype)
{
    REQUIRE(type->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio));
    REQUIRE(type->SetGUID(MF_MT_SUBTYPE, subtype));
    REQUIRE(type->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, 2));
    REQUIRE(type->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, 48000));
    REQUIRE(type->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16));
    if (subtype == MFAudioFormat_AAC) return type->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 24000);
    REQUIRE(type->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT, 4));
    return type->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 192000);
}

extern "C" __declspec(dllexport) HRESULT FilmOpen(const wchar_t* path, int width, int height, int fps, FilmWriter** output)
{
    if (!output || !path || width <= 0 || height <= 0 || width%2 || height%2 || fps <= 0) return E_INVALIDARG;
    *output = nullptr;
    auto film = std::unique_ptr<FilmWriter>(new(std::nothrow) FilmWriter());
    if (!film) return E_OUTOFMEMORY;
    HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(com) && com != RPC_E_CHANGED_MODE) return com;
    film->ownsCom = SUCCEEDED(com);
    REQUIRE(MFStartup(MF_VERSION));
    film->mediaStarted = true;
    ComPtr<IMFAttributes> settings;
    REQUIRE(MFCreateAttributes(&settings, 1));
    REQUIRE(settings->SetUINT32(MF_SINK_WRITER_DISABLE_THROTTLING, TRUE));
    REQUIRE(MFCreateSinkWriterFromURL(path, nullptr, settings.Get(), &film->writer));
    ComPtr<IMFMediaType> vo, vi, ao, ai;
    REQUIRE(MFCreateMediaType(&vo)); REQUIRE(MFCreateMediaType(&vi));
    REQUIRE(MFCreateMediaType(&ao)); REQUIRE(MFCreateMediaType(&ai));
    REQUIRE(ConfigureVideo(vo.Get(), MFVideoFormat_H264, width, height, fps));
    REQUIRE(vo->SetUINT32(MF_MT_AVG_BITRATE, width >= 1920 ? 16000000 : 8000000));
    REQUIRE(film->writer->AddStream(vo.Get(), &film->video));
    REQUIRE(ConfigureVideo(vi.Get(), MFVideoFormat_NV12, width, height, fps));
    REQUIRE(film->writer->SetInputMediaType(film->video, vi.Get(), nullptr));
    REQUIRE(ConfigureAudio(ao.Get(), MFAudioFormat_AAC));
    REQUIRE(film->writer->AddStream(ao.Get(), &film->audio));
    REQUIRE(ConfigureAudio(ai.Get(), MFAudioFormat_PCM));
    REQUIRE(film->writer->SetInputMediaType(film->audio, ai.Get(), nullptr));
    REQUIRE(film->writer->BeginWriting());
    film->width=width; film->height=height; film->fps=fps;
    *output=film.release();
    return S_OK;
}

static HRESULT Send(FilmWriter* film, DWORD stream, IMFMediaBuffer* buffer, LONGLONG time, LONGLONG length)
{
    ComPtr<IMFSample> sample;
    REQUIRE(MFCreateSample(&sample));
    REQUIRE(sample->AddBuffer(buffer));
    REQUIRE(sample->SetSampleTime(time));
    REQUIRE(sample->SetSampleDuration(length));
    return film->writer->WriteSample(stream, sample.Get());
}

// Unity ReadPixels 从画幅底行开始。编码的 NV12 从顶行开始，色度按 2x2 像素取平均。
extern "C" __declspec(dllexport) HRESULT FilmFrame(FilmWriter* film, const BYTE* rgb, int frame, const BYTE* pcm, int pcmBytes, LONGLONG sampleStart)
{
    if (!film || !rgb || !pcm || pcmBytes <= 0) return E_INVALIDARG;
    int w=film->width, h=film->height, count=w*h;
    ComPtr<IMFMediaBuffer> vid, aud;
    REQUIRE(MFCreateMemoryBuffer(count+count/2, &vid));
    BYTE* out=nullptr;
    REQUIRE(vid->Lock(&out,nullptr,nullptr));
    for (int y=0; y<h; y+=2) {
        for (int x=0; x<w; x+=2) {
            int r=0,g=0,b=0;
            for (int dy=0; dy<2; ++dy) {
                const BYTE* src=rgb+((h-1-y-dy)*w+x)*3;
                for (int dx=0; dx<2; ++dx,src+=3) {
                    r+=src[0];g+=src[1];b+=src[2];
                    out[(y+dy)*w+x+dx]=static_cast<BYTE>(16+((47*src[0]+157*src[1]+16*src[2]+128)>>8));
                }
            }
            int uv=count+(y/2)*w+x;
            out[uv]=static_cast<BYTE>(128+((-26*r-87*g+113*b+512)>>10));
            out[uv+1]=static_cast<BYTE>(128+((112*r-102*g-10*b+512)>>10));
        }
    }
    REQUIRE(vid->Unlock());
    REQUIRE(vid->SetCurrentLength(count+count/2));
    LONGLONG tick=static_cast<LONGLONG>(frame)*10000000/film->fps;
    REQUIRE(Send(film,film->video,vid.Get(),tick,(static_cast<LONGLONG>(frame)+1)*10000000/film->fps-tick));
    REQUIRE(MFCreateMemoryBuffer(pcmBytes,&aud));
    REQUIRE(aud->Lock(&out,nullptr,nullptr));
    std::memcpy(out,pcm,pcmBytes);
    REQUIRE(aud->Unlock()); REQUIRE(aud->SetCurrentLength(pcmBytes));
    tick=sampleStart*10000000/48000;
    return Send(film,film->audio,aud.Get(),tick,(sampleStart+pcmBytes/4)*10000000/48000-tick);
}

extern "C" __declspec(dllexport) HRESULT FilmClose(FilmWriter* film)
{
    if (!film) return E_INVALIDARG;
    HRESULT result=film->writer->Finalize();
    delete film;
    return result;
}
