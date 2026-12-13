[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][string]$Geometry,
    [string]$Unity,[string]$UnrealEngine,
    [string]$RenderDocDirectory,
    [ValidateRange(0,17999)][int]$CaptureFrame=42,
    [switch]$BuildOnly
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$dest=[IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $dest) { throw 'Choose a fresh output directory.' }
if (!$Unity -and !$UnrealEngine) { throw 'Provide an editor path.' }
if ($RenderDocDirectory) {
    if (!$UnrealEngine) { throw 'This capture option requires Unreal.' }
    $RenderDocDirectory=(Resolve-Path -LiteralPath $RenderDocDirectory).Path
    if (!(Test-Path -LiteralPath (Join-Path $RenderDocDirectory 'renderdoc.dll'))) { throw 'Expected renderdoc.dll.' }
}
$cacheRoot=(Resolve-Path -LiteralPath $Geometry).Path
New-Item -ItemType Directory -Path $dest | Out-Null
function Invoke-VisualCapture([string]$Exe,[string]$Dir,[string[]]$Options,[string]$Name) {
    $job=Start-Process -FilePath $Exe -WorkingDirectory $Dir -ArgumentList $Options -PassThru -WindowStyle Hidden
    $job.WaitForExit()
    $log=Join-Path $Dir 'render.log'
    if ($job.ExitCode -ne 0 -or !(Select-String -LiteralPath $log -Pattern "SKILL_RENDER_$($Name)_OK" -Quiet)) {
        Get-Content -LiteralPath $log -Tail 25
        throw "Capture failed. Read $log"
    }
    Select-String -LiteralPath $log -Pattern 'SKILL_RENDER_.*_OK'
}
$old=@{}
foreach ($k in 'TEMP','TMP','ALLUSERSPROFILE','SKILL_GEOMETRY','SKILL_CAPTURE_FRAME') { $old[$k]=[Environment]::GetEnvironmentVariable($k) }
Push-Location -LiteralPath $root
try {
    $env:TEMP=$dest
    $env:TMP=$dest
    $env:ALLUSERSPROFILE=$env:ProgramData
    $env:SKILL_GEOMETRY=$cacheRoot
    if ($Unity) {
        $u=Join-Path $dest 'Unity'
        New-Item -ItemType Directory -Path "$u/Assets","$u/Packages","$u/ProjectSettings" | Out-Null
        Copy-Item -Path 'adapters/geometry/Unity/*' -Destination "$u/Assets" -Recurse
        'm_EditorVersion: 6000.2.6f2' | Set-Content -LiteralPath "$u/ProjectSettings/ProjectVersion.txt" -Encoding utf8
        '{"dependencies":{}}' | Set-Content -LiteralPath "$u/Packages/manifest.json" -Encoding utf8
        if (!$BuildOnly) {
            Invoke-VisualCapture $Unity $u @('-batchmode','-force-d3d11','-quit','-buildTarget','win64',
                '-projectPath',('"'+$u+'"'),'-executeMethod','SkillStudio.Capture.Run','-logFile',('"'+$u+'\render.log"')) 'unity'
        }
    }
    if ($UnrealEngine) {
        $p=Join-Path $dest 'Unreal'
        New-Item -ItemType Directory -Path "$p/Content","$p/Config","$p/DDC" | Out-Null
        $reserve=[Math]::Max(1,[Environment]::ProcessorCount-4)
        @('[DevOptions.Shaders]',"NumUnusedShaderCompilingThreads=$reserve",'ShaderCompilerCoreCountThreshold=256',
          'PercentageUnusedShaderCompilingThreads=80') | Set-Content -LiteralPath "$p/Config/DefaultEngine.ini" -Encoding utf8
        $captureOptions=@()
        if ($RenderDocDirectory) {
            $env:SKILL_CAPTURE_FRAME=[string]$CaptureFrame
            @('','[/Script/RenderDocPlugin.RenderDocPluginSettings]',"renderdoc.BinaryPath=$RenderDocDirectory") |
                Add-Content -LiteralPath "$p/Config/DefaultEngine.ini" -Encoding utf8
            $captureOptions+=@('-AttachRenderDoc')
        }
        Copy-Item -Path 'adapters/Unreal/*' -Destination $p -Recurse
        $m=Join-Path $p 'Source/SkillReview'
        Copy-Item -LiteralPath 'native/skill.cpp','native/skill.h' -Destination $m
        Copy-Item -Path 'adapters/geometry/Unreal/*' -Destination $m
        $project=Join-Path $p 'SkillReview.uproject'
        $doc=Get-Content -Raw -LiteralPath $project | ConvertFrom-Json -AsHashtable
        $doc.Plugins=@(@{Name='ProceduralMeshComponent';Enabled=$true})
        ConvertTo-Json $doc -Depth 10 | Set-Content -LiteralPath $project -Encoding utf8
        $build=Join-Path $m 'SkillReview.Build.cs'
        $content=Get-Content -Raw -LiteralPath $build
        $content.Replace('"HTTP"','"HTTP","ProceduralMeshComponent","RenderCore","RHI"') | Set-Content -LiteralPath $build -Encoding utf8
        $options=@('SkillReviewEditor','Win64','Development',"-Project=$project",'-NoUBA','-NoUBALocal',
            '-MaxParallelActions=3','-NoHotReloadFromIDE','-WaitMutex','-NoEngineChanges','-NoSharedPCH','-NoPCH',"-Log=$p/build.log")
        & "$UnrealEngine/Build/BatchFiles/Build.bat" @options
        if ($LASTEXITCODE -ne 0) { throw "UBT failed. Read $p/build.log" }
        if (!$BuildOnly) {
            $launch=@(('"'+$project+'"'),
                '-run=SkillVisual','-AllowCommandletRendering','-d3d11','-unattended','-nosound','-nop4','-nosplash',
                '-DDC=InstalledNoZenLocalFallback',('-LocalDataCachePath="'+$p+'\DDC"'),('-abslog="'+$p+'\render.log"'))
            Invoke-VisualCapture "$UnrealEngine/Binaries/Win64/UnrealEditor-Cmd.exe" $p ($launch+$captureOptions) 'unreal'
            if ($RenderDocDirectory) {
                foreach ($clip in Get-ChildItem -LiteralPath $cacheRoot -Directory) {
                    if ((Test-Path -LiteralPath "$($clip.FullName)/geometry.bin") -and
                        !(Test-Path -LiteralPath "$($clip.FullName)/capture_$CaptureFrame.rdc")) {
                        throw "Missing RenderDoc capture, check frame number and $p/render.log"
                    }
                }
            }
        }
    }
} finally {
    Pop-Location
    foreach ($k in $old.Keys) { [Environment]::SetEnvironmentVariable($k,$old[$k]) }
}
