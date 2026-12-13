#pragma once
#include "CoreMinimal.h"
#include "HAL/FileManager.h"
#include "ProceduralMeshComponent.h"

// A sequential geometry cache player. All three sections use linear vertex
// color. Supply unlit, two-sided materials with opaque, alpha and additive
// blending respectively. Calls belong on the game thread.
class FSkillMeshClip
{
    TUniquePtr<FArchive> Reader;
    int32 Remaining=0;
public:
    int32 Frames=0, Fps=0, Width=0, Height=0;
    FVector Pivot;
    float Span=0, Tilt=0;
    bool Open(const FString& Filename)
    {
        Reader.Reset(IFileManager::Get().CreateFileReader(*Filename));
        if(!Reader || Reader->TotalSize()<40)return false;
        uint32 Tag=0;
        float X=0,Y=0,Z=0;
        *Reader<<Tag<<Frames<<Fps<<Width<<Height<<X<<Y<<Z<<Span<<Tilt;
        if(Reader->IsError()||Tag!=0x31304753||Frames<1||Frames>18000||Fps<1||Fps>120||
           Width<1||Width>4096||Height<1||Height>4096||!(Span>0&&Span<100000))return false;
        Pivot=FVector(X,Z,Y)*100.;
        Span*=100;
        Remaining=Frames;
        return !Pivot.ContainsNaN()&&FMath::IsFinite(Tilt);
    }
    bool Advance(UProceduralMeshComponent& Mesh)
    {
        if(Remaining<=0)return false;
        for(int32 Pass=0; Pass<3; ++Pass){
            int32 N=0,M=0;
            *Reader<<N<<M;
            if(Reader->IsError()||N<0||N>2000000||M<0||M>9000000||M%3||
               Reader->TotalSize()-Reader->Tell()<16LL*N+4LL*M)return false;
            if(!N&&!M){ Mesh.ClearMeshSection(Pass); continue; }
            TArray<FVector> P;
            TArray<FColor> C;
            TArray<int32> Triangles;
            P.Reserve(N); C.Reserve(N); Triangles.SetNumUninitialized(M);
            for(int32 I=0;I<N;++I){
                float X=0,Y=0,Z=0;
                uint8 Red=0,Green=0,Blue=0,Alpha=0;
                *Reader<<X<<Y<<Z<<Red<<Green<<Blue<<Alpha;
                if(!(FMath::IsFinite(X)&&FMath::IsFinite(Y)&&FMath::IsFinite(Z)))return false;
                P.Emplace(X*100.,Z*100.,Y*100.);
                C.Emplace(Red,Green,Blue,Alpha);
            }
            Reader->Serialize(Triangles.GetData(),M*4);
            if(Reader->IsError())return false;
            for(int32 I : Triangles)if(I<0||I>=N)return false;
            Mesh.CreateMeshSection(Pass,P,Triangles,{},{},C,{},false);
        }
        --Remaining;
        return true;
    }
};
