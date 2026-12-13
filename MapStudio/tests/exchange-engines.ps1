# PowerShell 7. Execute only in fresh test projects under a new output path.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Exchange,
    [Parameter(Mandatory)][string]$Output,
    [string]$Unity,
    [string]$Unreal,
    [string]$Walk,
    [string]$Profile,
    [switch]$PrepareOnly,
    [switch]$WalkSurfaceQuery
)
$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $PSScriptRoot
$root = Split-Path -Parent $source
$dir = (Resolve-Path -LiteralPath $Exchange).Path
$folder = [IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $folder) { throw "Use a fresh output folder: $folder" }
$manifest = Join-Path $dir 'manifest.json'
if (!(Test-Path -LiteralPath $manifest)) { throw 'Extract the exchange zip before running.' }
if (!$Unity -and !$Unreal) { throw 'Pass Unity.exe, UnrealEditor-Cmd.exe or both.' }
if ($Profile -and $Walk) { throw 'Choose either a sampled profile or a straight walk.' }
New-Item -ItemType Directory -Path $folder | Out-Null
function Invoke-ZaojingCheck([string]$Exe,[string]$Work,[string[]]$Options,[string]$Name) {
    $log = Join-Path $folder "$Name.log"
    $job = Start-Process -FilePath $Exe -WorkingDirectory $Work -WindowStyle Hidden -PassThru -ArgumentList $Options
    $job.WaitForExit()
    if ($job.ExitCode -ne 0 -or !(Select-String -LiteralPath $log -Pattern "ZAOJING_$($Name)_OK" -Quiet)) {
        Get-Content -LiteralPath $log -Tail 32
        throw "Import failed. Read $log"
    }
    Select-String -LiteralPath $log -Pattern 'ZAOJING_(WALK|PROFILE|SUPPORT|.*_OK)' | Select-Object -ExpandProperty Line
}
$keys = 'ZAOJING_MANIFEST','ZAOJING_DIRECTORPACK','ZAOJING_WALK','ZAOJING_CONTROL','ZAOJING_PROFILE','ALLUSERSPROFILE'
$previous = @{}
foreach ($k in $keys) { $previous[$k] = [Environment]::GetEnvironmentVariable($k) }
try {
    $env:ALLUSERSPROFILE = $env:ProgramData
    $env:ZAOJING_MANIFEST = $manifest
    $env:ZAOJING_CONTROL = $null
    $env:ZAOJING_WALK = $Walk
    $env:ZAOJING_PROFILE = $null
    if ($Profile) {
        $env:ZAOJING_PROFILE = Join-Path $folder 'profile.json'
        Copy-Item -LiteralPath $Profile -Destination $env:ZAOJING_PROFILE
    }
    $env:ZAOJING_DIRECTORPACK = Join-Path $folder 'Layout.directorpack'
    if ($Unity) {
        $projects = [ordered]@{UNITY='Zaojing.ZaojingImport.Batch'; DIRECTOR='VerifyDirector.Run'}
        foreach ($name in $projects.Keys) {
            $project = Join-Path $folder $name
            New-Item -ItemType Directory -Path "$project\Assets","$project\Packages","$project\ProjectSettings" | Out-Null
            Copy-Item -LiteralPath "$root\ProjectSettings\ProjectVersion.txt" -Destination "$project\ProjectSettings"
            $config = Get-Content -LiteralPath "$root\Packages\manifest.json" -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
            if ($name -eq 'UNITY') {
                $config.dependencies['com.unity.cloud.gltfast'] = '6.12.1'
                Copy-Item -Path "$source\adapters\unity\*" -Destination "$project\Assets" -Recurse
            } else {
                node "$source\tests\exchange-director.mjs" $dir $env:ZAOJING_DIRECTORPACK
                if ($LASTEXITCODE -ne 0) { throw 'Build dist/sdk and verify the source package.' }
                Copy-Item -LiteralPath "$root\Assets\Runtime","$root\Assets\Art","$root\Assets\Plugins" -Destination "$project\Assets" -Recurse
                New-Item -ItemType Directory -Path "$project\Assets\Resources\Sets" | Out-Null
                Copy-Item -Path "$root\Assets\Resources\Sets\*.shader","$root\Assets\Resources\Sets\*.cginc" -Destination "$project\Assets\Resources\Sets"
                Copy-Item -LiteralPath "$source\adapters\director\VerifyDirector.cs" -Destination "$project\Assets"
                if ($WalkSurfaceQuery) {
                    # Test only the opt-in walk adapter in the isolated copy.
                    # Reject unknown host versions instead of patching by line number.
                    $target = Join-Path $project 'Assets\Runtime\StageWalkGround.cs'
                    $code = Get-Content -LiteralPath $target -Raw -Encoding utf8
                    $read = 'PropMeshSurface.Read(mesh)'
                    $hit = 'part.mesh.Hit(part.local.MultiplyPoint3x4(start),part.local.MultiplyVector(down),out var localNormal)'
                    foreach ($anchor in @($read,$hit)) {
                        if ([regex]::Matches($code,[regex]::Escape($anchor)).Count -ne 1) {
                            throw "Unrecognised StageWalkGround support query. Check the host adapter contract."
                        }
                    }
                    Copy-Item -LiteralPath "$source\adapters\director\WalkSurfaceQuery.cs" -Destination "$project\Assets\Runtime"
                    $code.Replace($read,'PropMeshSurface.ReadWalkSurface(mesh)').Replace($hit,$hit.Replace('.Hit(','.HitWalkSurface(')) |
                        Set-Content -LiteralPath $target -Encoding utf8
                }
            }
            ConvertTo-Json $config -Depth 20 | Set-Content -LiteralPath "$project\Packages\manifest.json" -Encoding utf8
            if (!$PrepareOnly) {
                Invoke-ZaojingCheck $Unity $project @('-batchmode','-nographics','-quit','-buildTarget','win64','-projectPath',
                    ('"'+$project+'"'),'-executeMethod',$projects[$name],'-logFile',('"'+$folder+'\'+$name+'.log"')) $name
            }
        }
    }
    if ($Unreal) {
        $project = Join-Path $folder 'UE'
        New-Item -ItemType Directory -Path "$project\Content" | Out-Null
        '{"FileVersion":3,"EngineAssociation":"5.8","Plugins":[{"Name":"PythonScriptPlugin","Enabled":true},{"Name":"EditorScriptingUtilities","Enabled":true},{"Name":"Interchange","Enabled":true}]}' |
            Set-Content -LiteralPath "$project\Review.uproject" -Encoding utf8
        if (!$PrepareOnly) {
            Invoke-ZaojingCheck $Unreal $project @(('"'+$project+'\Review.uproject"'),'-run=pythonscript',
                ('-script="'+$source+'\adapters\unreal\import_zaojing.py"'),'-unattended','-nosound','-nullrhi',
                '-nop4','-nosplash','-NoLogTimes',('-abslog="'+$folder+'\UNREAL.log"')) 'UNREAL'
        }
    }
} finally {
    foreach ($k in $keys) { [Environment]::SetEnvironmentVariable($k,$previous[$k]) }
}
