#include "NpcStageComponent.h"

#include "NpcStageTake.h"
#include "Async/Async.h"
#include "Components/AudioComponent.h"
#include "Engine/World.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Sound/SoundWaveProcedural.h"

UNpcStageComponent::UNpcStageComponent()
{
    PrimaryComponentTick.bCanEverTick = true;
    PrimaryComponentTick.bStartWithTickEnabled = false;
}

void UNpcStageComponent::ResetStage()
{
    // 先让旧的回调失效。部分平台会在 CancelRequest 内同步通知完成。
    ++Generation;
    bPreparing = bPlaying = bCueActive = false;
    SetComponentTickEnabled(false);
    if (Pending)
    {
        Pending->OnProcessRequestComplete().Unbind();
        Pending->CancelRequest();
        Pending.Reset();
    }
    if (IsValid(Voice))
    {
        Voice->Stop();
    }
    Voice = nullptr;
    Cues.Reset();
}

void UNpcStageComponent::EndPlay(const EEndPlayReason::Type Reason)
{
    ResetStage();
    Super::EndPlay(Reason);
}

void UNpcStageComponent::Interrupt()
{
    const bool bActive = bPlaying || bPreparing;
    ResetStage();
    if (bActive)
    {
        OnInterrupted.Broadcast();
    }
}

bool UNpcStageComponent::BeginPreparation()
{
    const uint64 Expected = Generation + 1;
    Interrupt();
    // 若宿主在 OnInterrupted 中已经改演，仍以最新的一次请求为准。
    if (Generation != Expected)
    {
        return false;
    }
    if (!IsRegistered() || !GetWorld())
    {
        OnError.Broadcast(TEXT("NPC Stage needs a registered component in a world"));
        return false;
    }
    bPreparing = true;
    return true;
}

void UNpcStageComponent::Fail(const FString& Reason)
{
    ResetStage();
    OnError.Broadcast(Reason);
}

void UNpcStageComponent::PlayJson(const FString& TakeJson)
{
    if (BeginPreparation())
    {
        Decode(TakeJson);
    }
}

void UNpcStageComponent::PlayProjectTake(const FString& RelativeFile)
{
    if (!BeginPreparation()) return;
    if (!FPaths::IsRelative(RelativeFile) || RelativeFile.Contains(TEXT(".."))
        || RelativeFile.Contains(TEXT(":")) || !RelativeFile.EndsWith(TEXT(".json")))
    {
        Fail(TEXT("Expected a JSON path relative to project Content"));
        return;
    }
    Decode({}, FPaths::ProjectContentDir() / RelativeFile);
}

void UNpcStageComponent::PrepareAndPlay(const FString& RequestJson)
{
    if (!BeginPreparation())
    {
        return;
    }
    const uint64 Ticket = Generation;
    const FHttpRequestRef Request = FHttpModule::Get().CreateRequest();
    Pending = Request;
    Request->SetURL(PrepareUrl);
    Request->SetVerb(TEXT("POST"));
    Request->SetHeader(TEXT("Content-Type"), TEXT("application/json; charset=utf-8"));
    Request->SetContentAsString(RequestJson);
    Request->SetTimeout(250.f);
#if ENGINE_MAJOR_VERSION == 5 && ENGINE_MINOR_VERSION >= 5
    Request->SetActivityTimeout(250.f);
#endif
    Request->OnProcessRequestComplete().BindWeakLambda(this,
        [this, Ticket](FHttpRequestPtr, FHttpResponsePtr Response, bool bConnected)
        {
            if (Ticket != Generation) return;
            Pending.Reset();
            if (!bConnected || !Response || Response->GetResponseCode() != 200)
            {
                Fail(FString::Printf(TEXT("Scene preparation failed (HTTP %d)"),
                    Response ? Response->GetResponseCode() : 0));
                return;
            }
            if (Response->GetContent().Num() > FNpcStageTake::MaxJsonChars)
            {
                Fail(TEXT("Scene exceeds size limit"));
                return;
            }
            Decode(Response->GetContentAsString());
        });
    if (!Request->ProcessRequest() && Pending == Request)
    {
        Fail(TEXT("Could not start scene request"));
    }
}

void UNpcStageComponent::Decode(FString Json, FString Path)
{
    // 解析 JSON 和拼接声轨都不触碰场景对象。回到游戏线程后才确认作品是否仍有效。
    AsyncTask(ENamedThreads::AnyBackgroundThreadNormalTask,
        [Weak = TWeakObjectPtr<UNpcStageComponent>(this), Ticket = Generation,
         Data = MoveTemp(Json), File = MoveTemp(Path)]() mutable
        {
            FNpcStageTake Take;
            const FString Error = !File.IsEmpty() && !FFileHelper::LoadFileToString(Data, *File)
                ? FString(TEXT("Cannot read take under Content")) : Take.Read(Data);
            AsyncTask(ENamedThreads::GameThread,
                [Weak, Ticket, Error, Parsed = MoveTemp(Take)]() mutable
                {
                    UNpcStageComponent* Stage = Weak.Get();
                    if (!Stage || Ticket != Stage->Generation) return;
                    if (!Error.IsEmpty()) Stage->Fail(Error);
                    else Stage->StartTake(MoveTemp(Parsed));
                });
        });
}

void UNpcStageComponent::StartTake(FNpcStageTake&& Take)
{
    UWorld* World = GetWorld();
    if (!World || !IsRegistered())
    {
        Fail(TEXT("NPC Stage lost its world during preparation"));
        return;
    }
    if (!Take.Track.IsEmpty())
    {
        USoundWaveProcedural* Wave = NewObject<USoundWaveProcedural>(this);
        Wave->NumChannels = 1;
        Wave->SetSampleRate(FNpcStageTake::SampleRate);
        Wave->Duration = float(Take.Frames) / Take.Fps;
        Wave->bLooping = false;
        // 一条连续的声音。音频线程按需读一小块，避免每次取样都搬动整段剩余 PCM。
        Wave->OnSoundWaveProceduralUnderflow.BindLambda(
            [Track = MoveTemp(Take.Track), Offset = 0](USoundWaveProcedural* Sound, int32 Samples) mutable
            {
                const int32 Bytes = FMath::Min(Track.Num() - Offset, FMath::Max(8192, Samples * 2));
                if (Bytes > 0)
                {
                    Sound->QueueAudio(Track.GetData() + Offset, Bytes);
                    Offset += Bytes;
                }
            });
        Voice = UGameplayStatics::CreateSound2D(this, Wave);
        if (Voice)
        {
            Voice->bIsUISound = false;
            Voice->Play();
        }
    }

    FramesPerSecond = Take.Fps;
    TotalFrames = Take.Frames;
    Cues = MoveTemp(Take.Cues);
    NextCue = 0;
    StartSeconds = World->GetAudioTimeSeconds();
    bPreparing = false;
    bPlaying = true;
    SetComponentTickEnabled(true);
    Advance(0);
}

void UNpcStageComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
    Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
    if (bPlaying)
    {
        const double Elapsed = GetWorld()->GetAudioTimeSeconds() - StartSeconds;
        Advance(FMath::Clamp(FMath::FloorToInt32(Elapsed * FramesPerSecond + 1e-7), CurrentFrame, TotalFrames));
    }
}

void UNpcStageComponent::Advance(int32 Frame)
{
    const uint64 Ticket = Generation;
    CurrentFrame = Frame;
    if (bCueActive)
    {
        // 广播时宿主可能打断并清掉 Cues，故只把副本交给委托。
        if (Frame < Cues[NextCue - 1].Frame + Cues[NextCue - 1].Frames) return;
        const FNpcStageCue Active = Cues[NextCue - 1];
        bCueActive = false;
        OnCueEnd.Broadcast(Active);
        if (Ticket != Generation) return;
    }
    while (NextCue < Cues.Num() && Cues[NextCue].Frame <= Frame)
    {
        const FNpcStageCue Cue = Cues[NextCue++];
        if (Frame >= Cue.Frame + Cue.Frames) continue; // 掉帧后不补发已过时的技能
        bCueActive = true;
        OnCue.Broadcast(Cue);
        return;
    }
    if (Frame >= TotalFrames)
    {
        ResetStage();
        OnFinished.Broadcast();
    }
}
