#include "SkillVisualCommandlet.h"
#include "SkillMeshClip.h"
#include "Components/SceneCaptureComponent2D.h"
#include "Engine/SceneCapture2D.h"
#include "Engine/TextureRenderTarget2D.h"
#include "Engine/World.h"
#include "Materials/Material.h"
#include "Materials/MaterialExpressionVertexColor.h"
#include "MaterialShared.h"
#include "RenderingThread.h"
#include "TextureResource.h"
#include "Misc/Paths.h"
#include "PreviewScene.h"
#include "IRenderCaptureProvider.h"
#include "RHICommandList.h"

namespace {
UMaterial* VisualMaterial(EBlendMode Blend)
{
    UMaterial* M=NewObject<UMaterial>();
    auto* Color=NewObject<UMaterialExpressionVertexColor>(M);
    M->GetExpressionCollection().AddExpression(Color);
    M->SetShadingModel(MSM_Unlit);
    M->TwoSided=true;
    M->BlendMode=Blend;
    M->GetEditorOnlyData()->EmissiveColor.Connect(0,Color);
    if(Blend!=BLEND_Opaque)M->GetEditorOnlyData()->Opacity.Connect(4,Color);
    M->PostEditChange();
    // A commandlet has no normal editor tick. Finish the material's own
    // cache request before asking the renderer to create its scene proxy.
    M->ForceRecompileForRendering(EMaterialShaderPrecompileMode::Synchronous);
    FMaterialResource* Resource=M->GetMaterialResource(GMaxRHIShaderPlatform);
    if(!Resource)return nullptr;
    Resource->FinishCompilation();
    UE_LOG(LogTemp,Display,TEXT("Skill material blend %d complete=%d"),int32(Blend),Resource->IsGameThreadShaderMapComplete());
    if(!Resource->IsGameThreadShaderMapComplete())return nullptr;
    return M;
}

bool Review(const FString& Folder,UWorld* World,UProceduralMeshComponent* Surface,USceneCaptureComponent2D* Capture)
{
    FSkillMeshClip Clip;
    if(!Clip.Open(Folder/TEXT("geometry.bin")))return false;
    const FVector Axis=FRotator(-Clip.Tilt,-90,0).Vector();
    Capture->SetWorldLocationAndRotation(Clip.Pivot-Axis*(Clip.Span*2),Axis.Rotation());
    Capture->ProjectionType=ECameraProjectionMode::Orthographic;
    Capture->OrthoWidth=Clip.Span;
    Capture->bAutoCalculateOrthoPlanes=false;
    Capture->bUpdateOrthoPlanes=false;
    Capture->bCaptureEveryFrame=false;
    Capture->bCaptureOnMovement=false;
    Capture->CaptureSource=SCS_SceneColorHDR;
    Capture->ShowFlags.SetPostProcessing(false);
    Capture->ShowFlags.SetAtmosphere(false);
    Capture->ShowFlags.SetFog(false);
    Capture->ShowFlags.SetAntiAliasing(false);
    auto* Target=NewObject<UTextureRenderTarget2D>();
    Target->ClearColor=FLinearColor::Black;
    Target->InitCustomFormat(Clip.Width,Clip.Height,PF_FloatRGBA,true);
    Target->UpdateResourceImmediate(true);
    Capture->TextureTarget=Target;
    TUniquePtr<FArchive> Output(IFileManager::Get().CreateFileWriter(*(Folder/TEXT("unreal.rgb"))));
    if(!Output)return false;
    TArray<FFloat16Color> Pixels;
    TArray<uint8> RGB;
    RGB.SetNumUninitialized(Clip.Width*Clip.Height*3);
    bool HasColor=false;
    const FString RequestedFrame=FPlatformMisc::GetEnvironmentVariable(TEXT("SKILL_CAPTURE_FRAME"));
    for(int32 Frame=0;Frame<Clip.Frames;++Frame){
        if(!Clip.Advance(*Surface))return false;
        World->SendAllEndOfFrameUpdates();
        const bool bTrace=IRenderCaptureProvider::IsAvailable()&&RequestedFrame==FString::FromInt(Frame);
        if(bTrace){
            const FString Path=Folder/FString::Printf(TEXT("capture_%d.rdc"),Frame);
            if(FPaths::FileExists(Path))return false;
            UE_LOG(LogTemp,Display,TEXT("Skill capture %d registered=%d proxy=%d visible=%d camera=%s dir=%s bounds=%s"),
                Frame,Surface->IsRegistered(),Surface->GetSceneProxy()!=nullptr,Surface->IsVisible(),
                *Capture->GetComponentLocation().ToString(),*Capture->GetForwardVector().ToString(),*Surface->Bounds.ToString());
            ENQUEUE_RENDER_COMMAND(BeginSkillFrame)([Path](FRHICommandListImmediate& Cmd){
                IRenderCaptureProvider::Get().BeginCapture(&Cmd,0,Path);
            });
        }
        Capture->CaptureScene();
        if(bTrace){
            ENQUEUE_RENDER_COMMAND(EndSkillFrame)([](FRHICommandListImmediate& Cmd){
                IRenderCaptureProvider::Get().EndCapture(&Cmd);
            });
        }
        FlushRenderingCommands();
        if(!Target->GameThread_GetRenderTargetResource()->ReadFloat16Pixels(Pixels) ||
           Pixels.Num()!=Clip.Width*Clip.Height)return false;
        int32 Index=0;
        for(const FFloat16Color& P : Pixels){
            RGB[Index++]=uint8(FMath::Clamp(P.R.GetFloat()*255.f+.5f,0.f,255.f));
            RGB[Index++]=uint8(FMath::Clamp(P.G.GetFloat()*255.f+.5f,0.f,255.f));
            RGB[Index++]=uint8(FMath::Clamp(P.B.GetFloat()*255.f+.5f,0.f,255.f));
        }
        if(!HasColor)for(uint8 Value:RGB)if(Value>0){ HasColor=true; break; }
        Output->Serialize(RGB.GetData(),RGB.Num());
        if(Output->IsError())return false;
    }
    if(!HasColor){ UE_LOG(LogTemp,Error,TEXT("Empty RGB capture in %s"),*Folder); return false; }
    UE_LOG(LogTemp,Display,TEXT("SKILL_RENDER_UNREAL_OK %s frames=%d"),*Folder,Clip.Frames);
    return Output->Close();
}
}

int32 USkillVisualCommandlet::Main(const FString& Params)
{
    const FString Root=FPlatformMisc::GetEnvironmentVariable(TEXT("SKILL_GEOMETRY"));
    if(Root.IsEmpty()||!FApp::CanEverRender())return 1;
    FPreviewScene Preview(FPreviewScene::ConstructionValues().SetEditor(false).SetCreateDefaultLighting(false));
    UWorld* World=Preview.GetWorld();
    if(!World)return 2;
    AActor* Owner=World->SpawnActor<AActor>();
    auto* Surface=NewObject<UProceduralMeshComponent>(Owner);
    Owner->SetRootComponent(Surface);
    Surface->CastShadow=false;
    Surface->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Surface->RegisterComponent();
    int32 Pass=0;
    for(EBlendMode Blend : {BLEND_Opaque,BLEND_Translucent,BLEND_Additive}){
        auto* M=VisualMaterial(Blend);
        if(!M)return 5;
        Surface->SetMaterial(Pass++,M);
    }
    auto* Capture=World->SpawnActor<ASceneCapture2D>()->GetCaptureComponent2D();
    FlushRenderingCommands();
    TArray<FString> Subdirs;
    IFileManager::Get().FindFiles(Subdirs,*(Root/TEXT("*")),false,true);
    int32 Done=0;
    for(const auto& Name : Subdirs){
        const FString Folder=Root/Name;
        if(!FPaths::FileExists(Folder/TEXT("geometry.bin")))continue;
        if(!Review(Folder,World,Surface,Capture))return 3;
        ++Done;
    }
    return Done>0?0:4;
}
