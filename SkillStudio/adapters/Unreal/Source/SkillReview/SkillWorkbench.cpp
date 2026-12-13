#include "SkillWorkbench.h"
#include "HAL/PlatformProcess.h"
#include "HAL/PlatformTime.h"
#include "HttpModule.h"
#include "Interfaces/IHttpResponse.h"
#include "Serialization/JsonSerializer.h"

bool FSkillWorkbench::Edit(FHttpModule& Http, const FString& Project, FString& Result,
                           const TAtomic<bool>& Cancel, TFunctionRef<bool(const FString&)> Open,
                           int32 Port, double TimeoutSeconds)
{
    if(Port<=0 || Port>65535) return false;
    const FString Host=FString::Printf(TEXT("http://127.0.0.1:%d"),Port);
    const FString Root=Host+TEXT("/api/sessions");
    const double Start=FPlatformTime::Seconds();
    auto Request=[&](const TCHAR* Verb,const FString& Url,const FString& Body=FString()){
        TSharedPtr<FJsonObject> Object;
        auto Req=Http.CreateRequest();
        Req->SetTimeout(10.f);
        Req->SetURL(Url);
        Req->SetVerb(Verb);
        if(!Body.IsEmpty()){
            Req->SetHeader(TEXT("Content-Type"),TEXT("application/json"));
            Req->SetContentAsString(Body);
        }
        Req->ProcessRequestUntilComplete();
        auto Reply=Req->GetResponse();
        if(Reply.IsValid() && Reply->GetResponseCode()==200)
            FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Reply->GetContentAsString()),Object);
        return Object;
    };
    const auto Session=Request(TEXT("POST"),Root,Project.IsEmpty()?TEXT("{}"):Project);
    FString Id,Url;
    FGuid Token;
    if(!Session.IsValid() || !Session->TryGetStringField(TEXT("id"),Id) ||
       !FGuid::ParseExact(Id,EGuidFormats::DigitsWithHyphens,Token) ||
       !Session->TryGetStringField(TEXT("url"),Url) || Url!=Host+TEXT("/?session=")+Id)return false;
    const FString Endpoint=Root+TEXT("/")+Id;
    bool bReturned=false;
    if(!Cancel.Load()&&Open(Url)){
        while(!Cancel.Load() && (TimeoutSeconds<=0. || FPlatformTime::Seconds()-Start<TimeoutSeconds)){
            FPlatformProcess::Sleep(.75f);
            auto State=Request(TEXT("GET"),Endpoint);
            bool bReady=false;
            if(!State.IsValid() || !State->TryGetBoolField(TEXT("ready"),bReady))break;
            if(!bReady)continue;
            const TSharedPtr<FJsonObject>* Edited=nullptr;
            if(!Cancel.Load() && State->TryGetObjectField(TEXT("project"),Edited) && Edited && Edited->IsValid()){
                FString Json;
                if(FJsonSerializer::Serialize(Edited->ToSharedRef(),TJsonWriterFactory<>::Create(&Json))){
                    Result=MoveTemp(Json);
                    bReturned=true;
                }
            }
            break;
        }
    }
    Request(TEXT("DELETE"),Endpoint);
    return bReturned;
}
