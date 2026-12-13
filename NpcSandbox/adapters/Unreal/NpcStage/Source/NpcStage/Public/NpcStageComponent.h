#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "NpcStageComponent.generated.h"

class IHttpRequest;
class UAudioComponent;
struct FNpcStageTake;

/** 此处只描述演出意图。是否允许移动、发动技能和判定命中由游戏决定。 */
USTRUCT(BlueprintType)
struct NPCSTAGE_API FNpcStageCue
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    int32 Frame = 0;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    int32 Frames = 0;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    FString ActorId;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    FString TargetId;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    FString Action;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    FString Text;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    FString Skill;

    /** 机位建议。宿主自行决定是否切镜。 */
    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    FString Camera = TEXT("auto");
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FNpcStageCueEvent, const FNpcStageCue&, Cue);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FNpcStageFailure, const FString&, Reason);
DECLARE_DYNAMIC_MULTICAST_DELEGATE(FNpcStageEvent);

/** 按作品帧播放整段预备的对白，通知宿主在同一时刻启动动作或更新字幕。 */
UCLASS(ClassGroup=(AI), meta=(BlueprintSpawnableComponent))
class NPCSTAGE_API UNpcStageComponent : public UActorComponent
{
    GENERATED_BODY()

public:
    UNpcStageComponent();

    /** 交给后台解码。第一个 OnCue 代表第一条提示到达，失败时调用 OnError。 */
    UFUNCTION(BlueprintCallable, Category="NPC Stage")
    void PlayJson(const FString& TakeJson);

    /** 读取项目 Content 下的相对文件名，如 NPC/letter.take.json。 */
    UFUNCTION(BlueprintCallable, Category="NPC Stage")
    void PlayProjectTake(const FString& RelativeFile);

    /** 提交 UTF-8 剧情请求，收到整段作品后再播放。会立即打断之前的请求或表演。 */
    UFUNCTION(BlueprintCallable, Category="NPC Stage")
    void PrepareAndPlay(const FString& RequestJson);

    /** 立即停止声音和后续提示，同时使旧请求和解码结果失效。 */
    UFUNCTION(BlueprintCallable, Category="NPC Stage")
    void Interrupt();

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="NPC Stage")
    FString PrepareUrl = TEXT("http://127.0.0.1:47972/api/prepare");

    UPROPERTY(BlueprintAssignable, Category="NPC Stage")
    FNpcStageCueEvent OnCue;

    UPROPERTY(BlueprintAssignable, Category="NPC Stage")
    FNpcStageCueEvent OnCueEnd;

    UPROPERTY(BlueprintAssignable, Category="NPC Stage")
    FNpcStageEvent OnFinished;

    /** 宿主在此取消旧动作、移除字幕。打断时不再广播旧段的 OnCueEnd 和 OnFinished。 */
    UPROPERTY(BlueprintAssignable, Category="NPC Stage")
    FNpcStageEvent OnInterrupted;

    UPROPERTY(BlueprintAssignable, Category="NPC Stage")
    FNpcStageFailure OnError;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    bool bPreparing = false;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    bool bPlaying = false;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    int32 CurrentFrame = 0;

    UPROPERTY(BlueprintReadOnly, Category="NPC Stage")
    int32 FramesPerSecond = 0;

protected:
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;
    virtual void TickComponent(float DeltaTime, ELevelTick TickType,
                               FActorComponentTickFunction* ThisTickFunction) override;

private:
    friend class FNpcStageClockTest;

    UPROPERTY(Transient)
    TObjectPtr<UAudioComponent> Voice;

    TSharedPtr<IHttpRequest, ESPMode::ThreadSafe> Pending;
    TArray<FNpcStageCue> Cues;
    uint64 Generation = 0;
    double StartSeconds = 0;
    int32 TotalFrames = 0;
    int32 NextCue = 0;
    bool bCueActive = false;

    bool BeginPreparation();
    void Decode(FString Json, FString Path = {});
    void StartTake(FNpcStageTake&& Take);
    void Advance(int32 Frame);
    void ResetStage();
    void Fail(const FString& Reason);
};
