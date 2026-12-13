#include "NpcStageTake.h"

#include "Dom/JsonObject.h"
#include "Misc/Base64.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
bool ReadFrame(const FJsonObject& Obj, const TCHAR* Key, int32& Out)
{
    double Value = 0;
    if (!Obj.HasTypedField<EJson::Number>(Key) || !Obj.TryGetNumberField(Key, Value)
        || !FMath::IsFinite(Value) || Value < 0 || Value > 7200 || Value != int32(Value))
    {
        return false;
    }
    Out = int32(Value);
    return true;
}

bool ReadString(const FJsonObject& Obj, const TCHAR* Key, FString& Out)
{
    return Obj.HasTypedField<EJson::String>(Key) && Obj.TryGetStringField(Key, Out);
}

bool ValidId(const FString& Id)
{
    if (Id.IsEmpty() || Id.Len() > 64)
    {
        return false;
    }
    for (const TCHAR Ch : Id)
    {
        if (!(Ch >= 'a' && Ch <= 'z') && !(Ch >= 'A' && Ch <= 'Z')
            && !(Ch >= '0' && Ch <= '9') && Ch != '_' && Ch != '.' && Ch != '-')
        {
            return false;
        }
    }
    return true;
}
}

FString FNpcStageTake::Read(const FString& Json)
{
    using FValues = TArray<TSharedPtr<FJsonValue>>;
    TSharedPtr<FJsonObject> Root;
    const FValues* CastList = nullptr;
    const FValues* CueList = nullptr;
    int32 Version = 0;
    if (Json.Len() > MaxJsonChars || !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Root)
        || !Root || !ReadFrame(*Root, TEXT("version"), Version) || Version != 1
        || !ReadFrame(*Root, TEXT("fps"), Fps) || Fps != 30
        || !ReadFrame(*Root, TEXT("frames"), Frames) || Frames < 1
        || !Root->TryGetArrayField(TEXT("cast"), CastList) || CastList->Num() < 2 || CastList->Num() > 8
        || !Root->TryGetArrayField(TEXT("cues"), CueList) || CueList->IsEmpty() || CueList->Num() > 40)
    {
        return TEXT("Invalid NPC Stage v1 take or limits");
    }

    TSet<FString> Ids;
    for (const auto& Item : *CastList)
    {
        FString Id, Name;
        const TSharedPtr<FJsonObject>* Actor = nullptr;
        if (!Item->TryGetObject(Actor) || !ReadString(**Actor, TEXT("id"), Id) || !ValidId(Id)
            || Ids.Contains(Id) || !ReadString(**Actor, TEXT("name"), Name) || Name.IsEmpty())
        {
            return TEXT("Invalid or duplicate actor");
        }
        Ids.Add(Id);
    }

    static const TSet<FString> Actions{TEXT("speak"), TEXT("listen"), TEXT("approach"),
        TEXT("retreat"), TEXT("guard"), TEXT("skill"), TEXT("react")};
    TSet<FString> Skills;
    if (Root->HasField(TEXT("skills")))
    {
        const FValues* List = nullptr;
        if (!Root->TryGetArrayField(TEXT("skills"), List) || List->Num() > 32)
        {
            return TEXT("Invalid skill list");
        }
        for (const auto& Item : *List)
        {
            FString Id;
            if (Item->Type != EJson::String || !Item->TryGetString(Id) || !ValidId(Id)
                || Actions.Contains(Id) || Skills.Contains(Id))
            {
                return TEXT("Invalid or duplicate skill id");
            }
            Skills.Add(Id);
        }
    }

    // 24 kHz 单声道 16 位音轨，每帧 800 个样本。未填的区间保留静音。
    const int32 BytesPerFrame = SampleRate * sizeof(int16) / Fps;
    int32 End = 0;
    for (const auto& Item : *CueList)
    {
        const TSharedPtr<FJsonObject>* Row = nullptr;
        FNpcStageCue Cue;
        FString Pcm;
        if (!Item->TryGetObject(Row)
            || !ReadFrame(**Row, TEXT("frame"), Cue.Frame) || Cue.Frame < End
            || !ReadFrame(**Row, TEXT("frames"), Cue.Frames) || Cue.Frames < 1 || Cue.Frame + Cue.Frames > Frames
            || !ReadString(**Row, TEXT("actor"), Cue.ActorId) || !Ids.Contains(Cue.ActorId)
            || !ReadString(**Row, TEXT("target"), Cue.TargetId) || !Ids.Contains(Cue.TargetId)
            || Cue.ActorId == Cue.TargetId
            || !ReadString(**Row, TEXT("action"), Cue.Action) || !Actions.Contains(Cue.Action)
            || !ReadString(**Row, TEXT("skill"), Cue.Skill)
            || (Cue.Action == TEXT("skill") ? !Skills.Contains(Cue.Skill) : !Cue.Skill.IsEmpty())
            || !ReadString(**Row, TEXT("text"), Cue.Text)
            || !ReadString(**Row, TEXT("pcm"), Pcm))
        {
            return FString::Printf(TEXT("Invalid cue at index %d"), Cues.Num());
        }
        if ((*Row)->HasField(TEXT("camera")) && (!ReadString(**Row, TEXT("camera"), Cue.Camera)
            || (Cue.Camera != TEXT("auto") && Cue.Camera != TEXT("wide")
                && Cue.Camera != TEXT("close") && Cue.Camera != TEXT("pair"))))
        {
            return FString::Printf(TEXT("Invalid camera at index %d"), Cues.Num());
        }
        if (!Pcm.IsEmpty())
        {
            TArray<uint8> Audio;
            const int32 Capacity = Cue.Frames * BytesPerFrame;
            if (Pcm.Len() % 4 || Pcm.Len() > (Capacity + 2) / 3 * 4 || !FBase64::Decode(Pcm, Audio)
                || Audio.IsEmpty() || Audio.Num() % 2 || Audio.Num() > Capacity)
            {
                return FString::Printf(TEXT("Invalid PCM at index %d"), Cues.Num());
            }
            if (Track.IsEmpty())
            {
                Track.SetNumZeroed(Frames * BytesPerFrame);
            }
            FMemory::Memcpy(Track.GetData() + Cue.Frame * BytesPerFrame, Audio.GetData(), Audio.Num());
        }
        End = Cue.Frame + Cue.Frames;
        Cues.Add(MoveTemp(Cue));
    }
    return {};
}
