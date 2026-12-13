#pragma once

#include "NpcStageComponent.h"

struct FNpcStageTake
{
    static constexpr int32 SampleRate = 24000;
    static constexpr int32 MaxJsonChars = 32 * 1024 * 1024;

    int32 Fps = 0;
    int32 Frames = 0;
    TArray<FNpcStageCue> Cues;
    TArray<uint8> Track;

    // 只在新的临时对象上解码，失败时整段丢弃。
    FString Read(const FString& Json);
};
