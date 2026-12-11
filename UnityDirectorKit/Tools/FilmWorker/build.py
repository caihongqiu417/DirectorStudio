"""Build a separate Direct3D 12/HDRP Player from the local director SDK."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parent
sdk = root.parents[1] / "Packages/com.cinematic.director"

def copy_notices(host,player):
    notices=player/"ThirdPartyNotices"
    shutil.copytree(root.parents[1]/"ThirdParty",notices/"DirectorAssets",dirs_exist_ok=True)
    shutil.copyfile(sdk/"Third Party Notices.md",notices/"Director-package.md")
    for package in (host/"Library/PackageCache").glob("com.*"):
        manifest=package/"package.json"
        if not manifest.is_file():continue
        metadata=json.loads(manifest.read_text("utf-8-sig"))
        for document in package.iterdir():
            if document.is_file() and document.suffix.lower() in {".md",".txt"} and (
                    "license" in document.stem.lower() or "notice" in document.stem.lower()):
                folder=notices/"UnityPackages"/(metadata["name"]+"-"+metadata["version"])
                folder.mkdir(exist_ok=True,parents=True)
                shutil.copyfile(document,folder/document.name)

def terrain_bake_shader():
    source = (sdk / "Runtime/Map/Resources/DirectorMapSurface.shader").read_text("utf-8-sig")
    properties = source[source.index("Properties"):source.index("SubShader")]
    functions = source[source.index("struct Input"):source.index("ENDCG")]
    # Share the SDK albedo function so road shoulders, water and palette edits reach HDRP.
    return ('Shader "Hidden/Director/FilmTerrain" {\n' + properties +
        'SubShader { Pass { Cull Off ZWrite Off ZTest Always\nCGPROGRAM\n#pragma target 3.5\n'
        '#pragma vertex project\n#pragma fragment albedo\n#include "UnityCG.cginc"\n'
        '#include "UnityPBSLighting.cginc"\n'+functions+'''
        struct VertexOut { float4 pos:SV_POSITION; float3 world:TEXCOORD0; float4 tint:TEXCOORD1; float4 mask:TEXCOORD2; };
        VertexOut project(appdata_full v) {
            VertexOut o; Input s; vert(v,s);
            float2 clip=v.vertex.xz/_MapMeters*2;
            #if UNITY_UV_STARTS_AT_TOP
            clip.y=-clip.y;
            #endif
            o.pos=float4(clip,0.5,1); o.world=mul(unity_ObjectToWorld,v.vertex).xyz;
            o.tint=s.tint; o.mask=s.mask; return o;
        }
        float4 albedo(VertexOut v):SV_Target {
            Input s; s.worldPos=v.world; s.tint=v.tint; s.mask=v.mask;
            SurfaceOutputStandard o=(SurfaceOutputStandard)0; surf(s,o); return float4(o.Albedo,1);
        }
        ENDCG
        } } }
''')

if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--unity", type=Path, required=True)
    args.add_argument("--work", type=Path, required=True)
    args.add_argument("--content", type=Path, help="Unity asset folder with Resources/ and original .meta files")
    args.add_argument("--player-dir", type=Path, help="Build a separate catalog without replacing the standard Player")
    options = args.parse_args()
    work = options.work.resolve()
    host = work / "Host"
    player = options.player_dir.resolve() if options.player_dir else work/"Film"
    for directory in ["Assets/Editor","Packages","ProjectSettings"]:
        (host/directory).mkdir(parents=True,exist_ok=True)
    target = host/"Assets/FilmContent"
    inventory = host/"ProjectSettings/FilmContent.json"
    previous = json.loads(inventory.read_text("utf-8")) if inventory.exists() else []
    content = options.content.resolve() if options.content else None
    assets = {f.relative_to(content).as_posix() for f in content.rglob("*") if f.is_file()} if content else set()
    for removed in set(previous)-assets:
        old = (target/removed).resolve()
        if old.is_relative_to(target.resolve()): old.unlink(missing_ok=True)
    if content:
        shutil.copytree(content,target,dirs_exist_ok=True)
    inventory.write_text(json.dumps(sorted(assets)),encoding="utf-8")
    (host/"ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n",encoding="utf-8")
    deps={"com.cinematic.director":"file:"+sdk.resolve().as_posix(),
          "com.unity.render-pipelines.high-definition":"17.2.0"}
    (host/"Packages/manifest.json").write_text(json.dumps({"dependencies":deps}),encoding="utf-8")
    for source in root.glob("*.cs"):
        shutil.copyfile(source,host/"Assets"/source.name)
    shutil.copyfile(root/"Editor/DirectorFilmBuild.cs",host/"Assets/Editor/DirectorFilmBuild.cs")
    (host/"Assets/FilmTerrain.shader").write_text(terrain_bake_shader(),encoding="utf-8")
    env=os.environ.copy()
    env.setdefault("ALLUSERSPROFILE",env.get("PROGRAMDATA",r"C:\ProgramData"))
    env["DIRECTOR_FILM_EXE"]=str(player/"DirectorFilm.exe")
    subprocess.run([str(options.unity),"-batchmode","-force-d3d12","-quit","-buildTarget","Win64","-projectPath",str(host),
                    "-executeMethod","DirectorFilmBuild.Build","-logFile",str(work/"build.log")],env=env,check=True)
    copy_notices(host,player)
