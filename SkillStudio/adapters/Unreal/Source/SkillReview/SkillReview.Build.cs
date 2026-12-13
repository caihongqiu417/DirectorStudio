using UnrealBuildTool;
public class SkillReview : ModuleRules
{
    public SkillReview(ReadOnlyTargetRules target) : base(target)
    {
        PCHUsage = PCHUsageMode.NoPCHs;
        bUseUnity = false;
        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "Json", "HTTP" });
        if (target.bBuildEditor)
            PrivateDependencyModuleNames.AddRange(new[] { "ToolMenus", "Slate", "SlateCore", "DesktopPlatform" });
    }
}
