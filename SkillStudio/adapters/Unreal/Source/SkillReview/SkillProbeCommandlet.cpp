#include "SkillProbeCommandlet.h"
#include "SkillRuntime.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "SkillWorkbench.h"
#include "HttpModule.h"
#include "Misc/CommandLine.h"

int32 USkillProbeCommandlet::Main(const FString& Params)
{
    FString Json, Csv;
    const FString Dir = FPaths::ProjectDir();
    if(FParse::Param(FCommandLine::Get(),TEXT("SkillBridge"))){
        FString Input,Result;
        TAtomic<bool> Cancel(false);
        auto SaveUrl=[&](const FString& Url){
            return FFileHelper::SaveStringToFile(Url,*(Dir/TEXT("session.url")),FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
        };
        int32 Port=FCString::Atoi(*FPlatformMisc::GetEnvironmentVariable(TEXT("SKILL_PORT")));
        if(!FFileHelper::LoadFileToString(Input,*(Dir/TEXT("input.json"))) ||
           !FSkillWorkbench::Edit(FHttpModule::Get(),Input,Result,Cancel,SaveUrl,Port,120.) ||
           !FFileHelper::SaveStringToFile(Result,*(Dir/TEXT("project.json")),FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))
            return 5;
    }
    FSkillRuntime Runtime;
    if(!FFileHelper::LoadFileToString(Json, *(Dir / TEXT("project.json"))) || !Runtime.Load(Json, 0)) return 1;
    const FVector Socket(-225, 35, 135);
    auto Frame = MakeUnique<SkFrame>();
    TArray<SkMotion> Motion;
    const FVector Third( -210, 50, 174 );
    const TArray<SkPoint> Sockets = {FSkillRuntime::ToSDK(Socket), FSkillRuntime::ToSDK(Socket), FSkillRuntime::ToSDK(Third)};
    if(!Runtime.Sample(.6,Socket,*Frame,&Motion,&Sockets) || Frame->shot_count!=3 ||
       !FSkillRuntime::ToWorld(Frame->shots[2].pos).Equals(Third,.001))return 4;
    for(int32 Index=0; Index<=Runtime.Fps*3; ++Index)
    {
        if(!Runtime.Sample(double(Index)/Runtime.Fps, Socket, *Frame, &Motion) || Motion.Num()<2) return 2;
        int Live=0, Active=0, Stacks=0, Immune=0;
        FVector First = FVector::ZeroVector;
        for(int I=0; I<Frame->shot_count; ++I)
        {
            auto& Shot = Frame->shots[I];
            if(Shot.ended)continue;
            if(!Live)First=FSkillRuntime::ToWorld(Shot.pos);
            ++Live;
        }
        for(int I=0; I<Frame->status_count; ++I)
        {
            Active+=Frame->statuses[I].active;
            Stacks+=Frame->statuses[I].stacks;
        }
        for(int I=0; I<Frame->contact_count; ++I)Immune+=Frame->contacts[I].immune;
        const SkPoint P=FSkillRuntime::ToSDK(First);
        Csv += FString::Printf(TEXT("%d,%d,%d,%d,%d,%d,%d,%d,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f,%.10f\n"),
            Index, Live, Frame->shot_count-Live, Frame->contact_count, Immune, Frame->status_count, Stacks, Active,
            P.x,P.y,P.z,Frame->contact_count?Frame->contacts[0].time:0.,Frame->status_count?Frame->statuses[0].end:0.,
            Motion[1].pos.z,Motion[1].velocity.z,Motion[1].distance);
    }
    if(!FFileHelper::SaveStringToFile(Csv, *(Dir / TEXT("unreal.csv")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))return 3;
    UE_LOG(LogTemp, Display, TEXT("SKILL_UNREAL_OK frames=%d contacts=%d"), Runtime.Fps*3+1, Frame->contact_count);
    return 0;
}
