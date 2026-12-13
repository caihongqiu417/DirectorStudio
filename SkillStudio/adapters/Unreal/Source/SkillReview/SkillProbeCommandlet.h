#pragma once
#include "CoreMinimal.h"
#include "Commandlets/Commandlet.h"
#include "SkillProbeCommandlet.generated.h"

UCLASS()
class USkillProbeCommandlet : public UCommandlet
{
    GENERATED_BODY()
public:
    virtual int32 Main(const FString& Params) override;
};
