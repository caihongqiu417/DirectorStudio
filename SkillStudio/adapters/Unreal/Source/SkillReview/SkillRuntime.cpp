#include "SkillRuntime.h"
#include "SkillPath.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonSerializer.h"
#include <initializer_list>

namespace {
using FObject = TSharedPtr<FJsonObject>;
bool ReadPoint(const FObject& Obj, const TCHAR* Name, SkPoint& Out)
{
    const FObject* Value = nullptr;
    return Obj->TryGetObjectField(Name, Value) && Value && Value->IsValid() &&
        (*Value)->TryGetNumberField(TEXT("x"), Out.x) &&
        (*Value)->TryGetNumberField(TEXT("y"), Out.y) &&
        (*Value)->TryGetNumberField(TEXT("z"), Out.z);
}

int EnumField(const FObject& Obj, const TCHAR* Name, std::initializer_list<const TCHAR*> Names)
{
    FString NameValue;
    if(!Obj->TryGetStringField(Name, NameValue)) return -1;
    int I = 0;
    for(const TCHAR* Entry : Names)
    {
        if(NameValue == Entry) return I;
        ++I;
    }
    return -1;
}
}

bool FSkillRuntime::Load(const FString& Json, int32 Slot)
{
    FObject Root;
    FString Format;
    const TArray<TSharedPtr<FJsonValue>> *Skills = nullptr, *Entities = nullptr;
    if(!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Root) || !Root.IsValid() ||
       !Root->TryGetStringField(TEXT("format"), Format) || Format != TEXT("skillstudio/project@1") ||
       !Root->TryGetArrayField(TEXT("skills"), Skills) || !Skills || !Skills->IsValidIndex(Slot) ||
       !Root->TryGetArrayField(TEXT("actors"), Entities) || !Entities || Entities->IsEmpty() || Entities->Num()>SK_ENTITIES)
        return false;
    FSkillRuntime Next;
    SkCast& C = Next.Cast;
    const FObject Obj = (*Skills)[Slot]->AsObject();
    if(!Obj.IsValid() || !ReadPoint(Root,TEXT("aim"),C.aim) ||
        !Root->TryGetNumberField(TEXT("fps"),Next.Fps) || Next.Fps<=0) return false;
    C.target = EnumField(Obj,TEXT("target"),{TEXT("enemy"),TEXT("ally"),TEXT("self"),TEXT("ground")});
    C.order = EnumField(Obj,TEXT("sort"),{TEXT("nearest"),TEXT("farthest"),TEXT("cluster")});
    FString Path,Pattern;
    if(!Obj->TryGetStringField(TEXT("path"),Path))return false;
    if(Obj->HasField(TEXT("pattern"))&&!Obj->TryGetStringField(TEXT("pattern"),Pattern))return false;
    C.path = SkillStudioPath(TCHAR_TO_UTF8(*Path),TCHAR_TO_UTF8(*Pattern));
    if(C.path<0)return false;
    C.effect = EnumField(Obj,TEXT("effect"),{TEXT("freeze"),TEXT("slow"),TEXT("root"),TEXT("silence"),TEXT("haste"),TEXT("none")});
    if(!Obj->TryGetNumberField(TEXT("count"),C.count) || !Obj->TryGetNumberField(TEXT("stacks"),C.stacks) ||
       !Obj->TryGetNumberField(TEXT("release"),C.release) || !Obj->TryGetNumberField(TEXT("interval"),C.interval) ||
       !Obj->TryGetNumberField(TEXT("range"),C.range) || !Obj->TryGetNumberField(TEXT("speed"),C.speed) ||
       !Obj->TryGetNumberField(TEXT("lift"),C.lift) || !Obj->TryGetNumberField(TEXT("bend"),C.bend) ||
       !Obj->TryGetNumberField(TEXT("radius"),C.radius) || !Obj->TryGetNumberField(TEXT("area"),C.area) ||
       !Obj->TryGetNumberField(TEXT("duration"),C.duration) || !Obj->TryGetNumberField(TEXT("trail"),C.trail))
        return false;
    for(const auto& Item : *Entities)
    {
        const FObject Actor = Item->AsObject();
        SkEntity A{};
        bool bImmune = false;
        if(!Actor.IsValid() || !Actor->TryGetNumberField(TEXT("id"),A.id) ||
           !Actor->TryGetNumberField(TEXT("team"),A.team) || !Actor->TryGetBoolField(TEXT("immune"),bImmune) ||
           !Actor->TryGetNumberField(TEXT("radius"),A.radius) || !Actor->TryGetNumberField(TEXT("height"),A.height) ||
           !ReadPoint(Actor,TEXT("pos"),A.pos) || !ReadPoint(Actor,TEXT("velocity"),A.velocity)) return false;
        A.immune = bImmune ? 1 : 0;
        Next.Actors.Add(A);
    }
    auto Frame = MakeUnique<SkFrame>();
    if(sk_abi()!=SK_ABI || !Next.Sample(0., FVector::ZeroVector, *Frame)) return false;
    *this = MoveTemp(Next);
    return true;
}
