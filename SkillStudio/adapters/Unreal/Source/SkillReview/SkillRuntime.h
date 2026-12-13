#pragma once
#include "CoreMinimal.h"
#include "skill.h"

/** Adapt a validated skillstudio/project@1 skill to the portable runtime.
 * Keep one snapshot per cast. Reuse a caller-owned SkFrame for each tick. */
struct FSkillRuntime
{
    SkCast Cast{};
    TArray<SkEntity> Actors;
    int32 Fps = 30;

    static FVector ToWorld(SkPoint P) { return FVector(P.x, P.z, P.y) * 100.; }
    static SkPoint ToSDK(FVector P) { return { P.X * .01, P.Z * .01, P.Y * .01 }; }
    bool Load(const FString& Json, int32 Slot);
    bool Sample(double Seconds, FVector ReleaseSocket, SkFrame& Out, TArray<SkMotion>* Motion = nullptr,
                const TArray<SkPoint>* Origins = nullptr) const
    {
        SkCast Current = Cast;
        Current.origin = ToSDK(ReleaseSocket);
        if(Motion) Motion->SetNum(Actors.Num());
        if(Origins && !Origins->IsEmpty())
            return sk_sample_origins(&Current, Actors.GetData(), Actors.Num(), Seconds, &Out,
                                     Motion ? Motion->GetData() : nullptr, Origins->GetData(), Origins->Num()) == SK_OK;
        return sk_sample_motion(&Current, Actors.GetData(), Actors.Num(), Seconds, &Out,
                                Motion ? Motion->GetData() : nullptr) == SK_OK;
    }
};
