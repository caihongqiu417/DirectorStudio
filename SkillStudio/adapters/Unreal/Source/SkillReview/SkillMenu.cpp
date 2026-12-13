#include "SkillWorkbench.h"
#include "Modules/ModuleManager.h"
#if WITH_EDITOR
#include "Async/Async.h"
#include "Containers/Ticker.h"
#include "DesktopPlatformModule.h"
#include "IDesktopPlatform.h"
#include "HttpModule.h"
#include "Misc/FileHelper.h"
#include "Misc/MessageDialog.h"
#include "ToolMenus.h"
#endif

class FSkillReviewModule : public FDefaultGameModuleImpl
{
#if WITH_EDITOR
    TAtomic<bool> Cancelled{false};
    TFuture<FString> Exchange;
    FTSTicker::FDelegateHandle TickHandle;
    FDelegateHandle MenuHandle;
    void Edit(bool bExisting)
    {
        if(Exchange.IsValid())return;
        FString Input=TEXT("{}");
        if(bExisting){
            TArray<FString> Paths;
            if(!FDesktopPlatformModule::Get()->OpenFileDialog(nullptr,TEXT("Open SkillStudio project"),
               FPaths::ProjectDir(),TEXT(""),TEXT("JSON|*.json"),0,Paths) || Paths.IsEmpty())return;
            if(!FFileHelper::LoadFileToString(Input,*Paths[0]))return;
        }
        Cancelled.Store(false);
        FHttpModule* Http=&FHttpModule::Get();
        FString Setting=FPlatformMisc::GetEnvironmentVariable(TEXT("SKILL_PORT"));
        int32 Port=Setting.IsEmpty()?48937:FCString::Atoi(*Setting);
        Exchange=Async(EAsyncExecution::Thread,[this,Http,Port,Input](){
            FString Result;
            FSkillWorkbench::Edit(*Http,Input,Result,Cancelled,[](const FString& Url){
                FString Error;
                FPlatformProcess::LaunchURL(*Url,nullptr,&Error);
                return Error.IsEmpty();
            },Port);
            return Result;
        });
        TickHandle=FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateRaw(this,&FSkillReviewModule::Poll),.25f);
    }
    bool Poll(float)
    {
        if(!Exchange.IsReady())return true;
        FString Result=Exchange.Get();
        Exchange=TFuture<FString>();
        TickHandle.Reset();
        if(Cancelled.Load())return false;
        if(Result.IsEmpty()){
            FMessageDialog::Open(EAppMsgType::Ok,FText::FromString(TEXT("Start SkillStudio locally and verify the port and project.")));
            return false;
        }
        TArray<FString> Paths;
        if(FDesktopPlatformModule::Get()->SaveFileDialog(nullptr,TEXT("Save confirmed SkillStudio project"),
           FPaths::ProjectDir(),TEXT("skill-project.json"),TEXT("JSON|*.json"),0,Paths) && !Paths.IsEmpty()){
            if(!FFileHelper::SaveStringToFile(Result,*Paths[0],FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))
                FMessageDialog::Open(EAppMsgType::Ok,FText::FromString(TEXT("Could not save SkillStudio project.")));
        }
        return false;
    }
    void RegisterMenu()
    {
        FToolMenuOwnerScoped Owner(this);
        auto* Menu=UToolMenus::Get()->ExtendMenu(TEXT("LevelEditor.MainMenu.Tools"));
        auto& Section=Menu->AddSection(TEXT("SkillStudio"),FText::FromString(TEXT("SkillStudio")));
        Section.AddMenuEntry(TEXT("SkillNew"),FText::FromString(TEXT("New skill project")),FText(),FSlateIcon(),
            FUIAction(FExecuteAction::CreateRaw(this,&FSkillReviewModule::Edit,false)));
        Section.AddMenuEntry(TEXT("SkillOpen"),FText::FromString(TEXT("Edit skill project JSON")),FText(),FSlateIcon(),
            FUIAction(FExecuteAction::CreateRaw(this,&FSkillReviewModule::Edit,true)));
        Section.AddMenuEntry(TEXT("SkillCancel"),FText::FromString(TEXT("Cancel skill session")),FText(),FSlateIcon(),
            FUIAction(FExecuteAction::CreateLambda([this](){Cancelled.Store(true);})));
    }
public:
    virtual void StartupModule() override
    {
        if(!IsRunningCommandlet())
            MenuHandle=UToolMenus::RegisterStartupCallback(FSimpleMulticastDelegate::FDelegate::CreateRaw(this,&FSkillReviewModule::RegisterMenu));
    }
    virtual void ShutdownModule() override
    {
        Cancelled.Store(true);
        if(Exchange.IsValid())Exchange.Wait();
        if(TickHandle.IsValid())FTSTicker::GetCoreTicker().RemoveTicker(TickHandle);
        if(MenuHandle.IsValid()){
            UToolMenus::UnRegisterStartupCallback(MenuHandle);
            UToolMenus::UnregisterOwner(this);
        }
    }
#endif
};
IMPLEMENT_PRIMARY_GAME_MODULE(FSkillReviewModule, SkillReview, "SkillReview");
