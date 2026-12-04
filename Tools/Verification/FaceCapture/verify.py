"""用 .NET 10 SDK 在临时目录验证面捕解析、局部替换与原件校验。

从仓库根目录运行 python Tools/Verification/FaceCapture/verify.py。
默认使用手册随附的 288 行真人录制。可用 --csv 文件1 文件2 追加复验，
--fps 指定追加文件的时间码基数（默认 60），--report 可保存 JSON 报告。
"""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from xml.etree import ElementTree


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", nargs="+", type=Path, default=[], help="额外的带时间码 ARKit CSV 文件")
    parser.add_argument("--fps", type=float, default=60, help="额外 CSV 的时间码基数")
    parser.add_argument("--report", type=Path, help="验证通过后保存 JSON 的位置")
    args = parser.parse_args()

    tests = Path(__file__).resolve().parent
    repo = tests.parents[2]
    runtime = repo / "Assets" / "Runtime"
    fixture = repo / "Tools/Guide/练习作品/面捕原件/alex_rom_4-eyes-and-mouth.csv"
    files = [p.resolve(strict=True) for p in args.csv]
    dotnet = shutil.which("dotnet")
    if not dotnet:
        parser.exit(1, "需要安装 .NET 10 SDK，以便编译产品源码。\n")

    with tempfile.TemporaryDirectory(prefix="DirectorFaceChecks-") as temp:
        work = Path(temp)
        # 直接编译工程中的三个源文件。Unity 的显示与场景宿主由最小的测试对象提供。
        project = ElementTree.Element("Project", Sdk="Microsoft.NET.Sdk")
        properties = ElementTree.SubElement(project, "PropertyGroup")
        for name, value in (("OutputType", "Exe"), ("TargetFramework", "net10.0"),
                            ("EnableDefaultCompileItems", "false")):
            ElementTree.SubElement(properties, name).text = value
        sources = ElementTree.SubElement(project, "ItemGroup")
        paths = [runtime / name for name in ("FaceCaptureCsv.cs", "FaceCaptureCurve.cs", "FaceCaptureMedia.cs")]
        for path in [*paths, tests / "ProbeHost.cs", tests / "RuntimeChecks.cs"]:
            ElementTree.SubElement(sources, "Compile", Include=str(path))
        csproj = work / "FaceCaptureChecks.csproj"
        ElementTree.ElementTree(project).write(csproj, encoding="utf-8", xml_declaration=True)
        config = work / "NuGet.Config"
        config.write_text("<configuration><packageSources><clear/></packageSources></configuration>", "utf-8")

        subprocess.run([dotnet, "restore", csproj, "--configfile", config, "--verbosity", "quiet"],
                       cwd=work, check=True)
        subprocess.run([dotnet, "build", csproj, "--no-restore", "--verbosity", "quiet"], cwd=work, check=True)
        assembly = work / "bin/Debug/net10.0/FaceCaptureChecks.dll"
        completed = subprocess.run([dotnet, assembly, work, fixture, str(args.fps), *files],
                                   cwd=work, check=True, stdout=subprocess.PIPE, encoding="utf-8")
    report = json.loads(completed.stdout)
    print(f"面捕解析、曲线与原件校验通过，共 {report['passed']} 项。")
    for record in report["recordings"]:
        print(f"{record['SourceName']}  {record['SampleCount']} 行  {record['Duration']:.5f} 秒")
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", "utf-8")


if __name__ == "__main__":
    main()
