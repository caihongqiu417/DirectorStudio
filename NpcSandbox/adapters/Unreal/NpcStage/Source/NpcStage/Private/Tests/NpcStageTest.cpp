#include "NpcStageTake.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNpcStageReadTest, "NpcStage.ReadTake",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNpcStageReadTest::RunTest(const FString& Parameters)
{
    const FString Json = TEXT(R"({
        "version":1, "fps":30, "frames":60,
        "cast":[{"id":"a","name":"A"},{"id":"b","name":"B"}],
        "skills":["pulse"],
        "cues":[
            {"frame":0,"frames":30,"actor":"a","target":"b","action":"guard","skill":"","text":"","pcm":""},
            {"frame":30,"frames":30,"actor":"b","target":"a","action":"skill","skill":"pulse","text":"Try","pcm":"AQI="}
        ]
    })");
    FNpcStageTake Take;
    TestEqual(TEXT("Valid take"), Take.Read(Json), FString());
    if (!TestEqual(TEXT("1 second of silence and 1 second of voice"), Take.Track.Num(), 96000)) return false;
    TestEqual(TEXT("Silence before second cue"), int32(Take.Track[47999]), 0);
    TestEqual(TEXT("First byte at 1s"), int32(Take.Track[48000]), 1);
    TestEqual(TEXT("Second byte at 1s"), int32(Take.Track[48001]), 2);
    TestEqual(TEXT("Trailing silence"), int32(Take.Track[48002]), 0);
    TestFalse(TEXT("Overlapping cues"), FNpcStageTake().Read(Json.Replace(TEXT("\"frame\":30"), TEXT("\"frame\":29"))).IsEmpty());
    TestFalse(TEXT("Unknown skill"), FNpcStageTake().Read(Json.Replace(TEXT("[\"pulse\"]"), TEXT("[]"))).IsEmpty());
    TestFalse(TEXT("Odd PCM size"), FNpcStageTake().Read(Json.Replace(TEXT("AQI="), TEXT("AQ=="))).IsEmpty());
    TestFalse(TEXT("Invalid actor"), FNpcStageTake().Read(Json.Replace(TEXT("\"id\":\"a\""), TEXT("\"id\":\"z\""))).IsEmpty());
    TestFalse(TEXT("Fractional frame"), FNpcStageTake().Read(Json.Replace(TEXT("\"frame\":0"), TEXT("\"frame\":0.5"))).IsEmpty());
    FString Example;
    if (FParse::Value(FCommandLine::Get(), TEXT("NpcStageTake="), Example))
    {
        FString TakeJson;
        FNpcStageTake Actual;
        TestTrue(TEXT("Read exported take"), FFileHelper::LoadFileToString(TakeJson, *Example));
        TestEqual(TEXT("Decode exported take"), Actual.Read(TakeJson), FString());
        AddInfo(FString::Printf(TEXT("Exported take: %d cues, %d frames, %d PCM bytes"),
            Actual.Cues.Num(), Actual.Frames, Actual.Track.Num()));
    }
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FNpcStageClockTest, "NpcStage.CueClock",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FNpcStageClockTest::RunTest(const FString& Parameters)
{
    UNpcStageComponent* Stage = NewObject<UNpcStageComponent>();
    Stage->TotalFrames = 90;
    Stage->bPlaying = true;
    for (const int32 Frame : {0, 30, 60})
    {
        FNpcStageCue Cue;
        Cue.Frame = Frame;
        Cue.Frames = 20;
        Cue.Action = Frame == 30 ? TEXT("skill") : TEXT("speak");
        Stage->Cues.Add(Cue);
    }
    Stage->Advance(0);
    TestTrue(TEXT("First cue started"), Stage->bCueActive);
    Stage->Advance(5);
    TestEqual(TEXT("First cue not repeated"), Stage->NextCue, 1);
    Stage->Advance(55);
    TestEqual(TEXT("Expired skill skipped"), Stage->NextCue, 2);
    TestFalse(TEXT("No expired skill active"), Stage->bCueActive);
    Stage->Advance(62);
    TestTrue(TEXT("Last cue started"), Stage->bCueActive);
    const uint64 Ticket = Stage->Generation;
    Stage->Interrupt();
    TestTrue(TEXT("Old result invalidated"), Stage->Generation != Ticket);
    TestTrue(TEXT("No stale cues"), Stage->Cues.IsEmpty() && !Stage->bPlaying);
    return true;
}
#endif
