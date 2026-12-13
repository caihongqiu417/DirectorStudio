"""在新建的 UE5 C++ 工程编译源码插件，运行自动化测试，保留工程和日志。"""
from argparse import ArgumentParser
from pathlib import Path
import json
import os
import shutil
import subprocess
import tempfile


def write_host(root, version):
    plugin = Path(__file__).resolve().parents[1]
    target = root / "Plugins/NpcStage"
    shutil.copytree(plugin / "Source", target / "Source")
    shutil.copy(plugin / "NpcStage.uplugin", target)
    for folder in ("Content", "Config", "Temp", "Source/Probe"):
        (root / folder).mkdir(parents=True)
    project = root / "Probe.uproject"
    project.write_text(json.dumps({
        "FileVersion": 3, "EngineAssociation": version,
        "Modules": [{"Name": "Probe", "Type": "Runtime", "LoadingPhase": "Default"}],
        "Plugins": [{"Name": "NpcStage", "Enabled": True}]
    }), encoding="utf-8")
    (root / "Source/Probe/Probe.Build.cs").write_text("""
using UnrealBuildTool;
public class Probe : ModuleRules
{
    public Probe(ReadOnlyTargetRules target):base(target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] { "Core","CoreUObject","Engine" });
    }
}
""", encoding="utf-8")
    (root / "Source/Probe/Probe.cpp").write_text("""
#include "CoreMinimal.h"
#include "Modules/ModuleManager.h"
IMPLEMENT_PRIMARY_GAME_MODULE(FDefaultGameModuleImpl, Probe, "Probe");
""", encoding="utf-8")
    for kind, name in (("Game", "Probe"), ("Editor", "ProbeEditor")):
        (root / f"Source/{name}.Target.cs").write_text(f"""
using UnrealBuildTool;
public class {name}Target : TargetRules
{{
    public {name}Target(TargetInfo target):base(target)
    {{
        Type = TargetType.{kind};
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.Add("Probe");
    }}
}}
""", encoding="utf-8")
    return project


def run_tests(engine, project, take=None):
    root = project.parent
    env = os.environ.copy()
    env["TEMP"] = env["TMP"] = str(root / "Temp")
    env["UE-LocalDataCachePath"] = str(root / "DDC")
    env["UE-SharedDataCachePath"] = "None"
    common = dict(cwd=root, env=env, check=True, creationflags=subprocess.CREATE_NO_WINDOW)
    subprocess.run([engine / "Build/BatchFiles/Build.bat", "ProbeEditor", "Win64", "Development",
                    f"-Project={project}", "-WaitMutex", "-NoEngineChanges", "-NoHotReloadFromIDE",
                    "-MaxParallelActions=2", f"-Log={root / 'PluginBuild.log'}"], **common)
    log = root / "Tests.log"
    extra = [f"-NpcStageTake={take.resolve()}"] if take else []
    subprocess.run([engine / "Binaries/Win64/UnrealEditor-Cmd.exe", project, "-Unattended",
                    "-NullRHI", "-NoSound", "-NoSplash", "-NoP4", "-NoAnalytics",
                    "-ExecCmds=Automation RunTests NpcStage.", "-TestExit=Automation Test Queue Empty",
                    f"-AbsLog={log}", *extra], timeout=600, **common)
    lines = log.read_text(encoding="utf-8", errors="replace").splitlines()
    if take and not any("Exported take:" in line for line in lines):
        raise SystemExit(f"Exported take was not checked, see {log}")
    for case in ("NpcStage.ReadTake", "NpcStage.CueClock"):
        if not any(case in line and "Result={Success}" in line for line in lines):
            raise SystemExit(f"{case} did not pass, see {log}")
        print("PASS", case)


if __name__ == "__main__":
    args = ArgumentParser(description=__doc__)
    args.add_argument("engine", type=Path, help="UE 安装目录下的 Engine")
    args.add_argument("--temp", type=Path, help="用于新建测试工程的父目录")
    args.add_argument("--take", type=Path, help="额外验证一份沙盒导出的作品")
    opts = args.parse_args()
    ue = opts.engine.resolve()
    meta = json.loads((ue / "Build/Build.version").read_text(encoding="utf-8-sig"))
    temp = Path(tempfile.mkdtemp(prefix="NpcStageProbe_", dir=opts.temp)).resolve()
    print(temp, flush=True)
    run_tests(ue, write_host(temp, f"{meta['MajorVersion']}.{meta['MinorVersion']}"), opts.take)
