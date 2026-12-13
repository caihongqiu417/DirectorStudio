#pragma once
#include "CoreMinimal.h"

class FHttpModule;

/** Blocking exchange for commandlets or a worker thread. See SkillMenu.cpp
 * for an asynchronous editor caller. A false result never replaces a project. */
class FSkillWorkbench
{
public:
    static bool Edit(FHttpModule& Http, const FString& Project, FString& Result,
                     const TAtomic<bool>& Cancel, TFunctionRef<bool(const FString&)> Open,
                     int32 Port = 48937, double TimeoutSeconds = 0.);
};
