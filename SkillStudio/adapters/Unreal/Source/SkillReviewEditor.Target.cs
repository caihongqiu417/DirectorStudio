using UnrealBuildTool;
public class SkillReviewEditorTarget : TargetRules
{
    public SkillReviewEditorTarget(TargetInfo target) : base(target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.Add("SkillReview");
    }
}
