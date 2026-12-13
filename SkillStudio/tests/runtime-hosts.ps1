# PowerShell 7. Never pass an existing Unity or Unreal project.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Output,
    [string]$Unity,
    [string]$Dll,
    [string]$UnrealEngine,
    [switch]$Bridge
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = [IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $dest) { throw 'Output must be a fresh directory.' }
if (!$Unity -and !$UnrealEngine) { throw 'Pass Unity.exe and/or an Unreal Engine directory.' }
if ($Unity -and !$Dll) { throw 'Pass the path to the x64 SkillRuntime.dll built with CMake.' }
if ($Dll) { $Dll = (Resolve-Path -LiteralPath $Dll).Path }
if ($Unity) { $Unity = (Resolve-Path -LiteralPath $Unity).Path }
if ($UnrealEngine) { $UnrealEngine = (Resolve-Path -LiteralPath $UnrealEngine).Path }
New-Item -ItemType Directory -Path $dest | Out-Null

function Invoke-SkillProbe([string]$Exe,[string]$Dir,[string[]]$Options,[string]$Name) {
    $process = Start-Process -FilePath $Exe -WorkingDirectory $Dir -ArgumentList $Options -WindowStyle Hidden -PassThru
    $process.WaitForExit()
    $log = Join-Path $Dir "$Name.log"
    if ($process.ExitCode -ne 0 -or !(Select-String -LiteralPath $log -Pattern "SKILL_$($Name)_OK" -Quiet)) {
        Get-Content -LiteralPath $log -Tail 45
        throw "Review failed. Read $log"
    }
    Select-String -LiteralPath $log -Pattern 'SKILL_.*_OK'
}

$old = @{}
foreach ($k in 'TEMP','TMP','ALLUSERSPROFILE') { $old[$k] = [Environment]::GetEnvironmentVariable($k) }
Push-Location -LiteralPath $root
try {
    $env:ALLUSERSPROFILE = $env:ProgramData
    $env:TEMP = $dest
    $env:TMP = $dest
    node --import tsx tests/runtime-hosts.ts $dest
    if ($LASTEXITCODE -ne 0) { throw 'WASM baseline failed.' }
    $compare = @()
    if ($Unity) {
        $u = Join-Path $dest 'Unity'
        New-Item -ItemType Directory -Path "$u/Assets/Plugins/x86_64","$u/Packages","$u/ProjectSettings" | Out-Null
        Copy-Item -Path 'adapters/Unity/*' -Destination "$u/Assets" -Recurse
        Copy-Item -LiteralPath $Dll -Destination "$u/Assets/Plugins/x86_64/SkillRuntime.dll"
        if ($Bridge) { Copy-Item -LiteralPath "$dest/input.json" -Destination $u }
        else { Copy-Item -LiteralPath "$dest/project.json" -Destination $u }
        'm_EditorVersion: 6000.2.6f2' | Set-Content -LiteralPath "$u/ProjectSettings/ProjectVersion.txt" -Encoding utf8
        '{"dependencies":{"com.unity.modules.jsonserialize":"1.0.0"}}' |
            Set-Content -LiteralPath "$u/Packages/manifest.json" -Encoding utf8
        $opts = @('-batchmode','-nographics','-buildTarget','win64','-projectPath',('"'+$u+'"'),
            '-logFile',('"'+$u+'\unity.log"'))
        if ($Bridge) { $opts += @('-executeMethod','SkillStudio.SkillProbe.Exchange') }
        else { $opts += @('-quit','-executeMethod','SkillStudio.SkillProbe.Run') }
        Invoke-SkillProbe $Unity $u $opts 'unity'
        $compare += 'Unity'
    }
    if ($UnrealEngine) {
        $p = Join-Path $dest 'Unreal'
        New-Item -ItemType Directory -Path "$p/Content" | Out-Null
        Copy-Item -Path 'adapters/Unreal/*' -Destination $p -Recurse
        Copy-Item -LiteralPath 'native/skill.cpp','native/skill.h' -Destination "$p/Source/SkillReview"
        if ($Bridge) { Copy-Item -LiteralPath "$dest/input.json" -Destination $p }
        else { Copy-Item -LiteralPath "$dest/project.json" -Destination $p }
        $project = Join-Path $p 'SkillReview.uproject'
        $options = @('SkillReviewEditor','Win64','Development',"-Project=$project",'-NoUBA','-NoUBALocal',
            '-MaxParallelActions=3','-NoHotReloadFromIDE','-WaitMutex','-NoEngineChanges','-NoSharedPCH','-NoPCH',"-Log=$p/build.log")
        & "$UnrealEngine/Build/BatchFiles/Build.bat" @options
        if ($LASTEXITCODE -ne 0) { throw "UBT failed. Read $p/build.log" }
        $opts = @(('"'+$project+'"'),
            '-run=SkillProbe','-unattended','-nosound','-nullrhi','-nop4','-nosplash','-NoLogTimes',
            '-DDC=InstalledNoZenLocalFallback',('-LocalDataCachePath="'+$p+'\DDC"'),
            ('-abslog="'+$p+'\unreal.log"'))
        if ($Bridge) { $opts += '-SkillBridge' }
        Invoke-SkillProbe "$UnrealEngine/Binaries/Win64/UnrealEditor-Cmd.exe" $p $opts 'unreal'
        $compare += 'Unreal'
    }
    node --import tsx tests/runtime-hosts.ts $dest @compare
    if ($LASTEXITCODE -ne 0) { throw 'Numerical comparison failed.' }
} finally {
    Pop-Location
    foreach ($k in $old.Keys) { [Environment]::SetEnvironmentVariable($k,$old[$k]) }
}
