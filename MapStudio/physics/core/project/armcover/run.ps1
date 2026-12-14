param(
    [Parameter(Mandatory=$true)][string]$Before,
    [Parameter(Mandatory=$true)][string]$After,
    [Parameter(Mandatory=$true)][string]$Target,
    [string[]]$Labels=@('0','1'),
    [switch]$BuildOnly
)
$ErrorActionPreference='Stop'
$dir=Join-Path $Target ('verify-'+[Guid]::NewGuid().ToString('N').Substring(0,10))
$out=(New-Item -ItemType Directory -Path $dir).FullName
Write-Output $out
$env:TEMP=$env:TMP=$env:MAP_DIST=$env:DOTNET_CLI_HOME=$out
$env:DOTNET_PROCESSOR_COUNT='1'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$dot=Join-Path $env:ProgramFiles 'dotnet'
function Find-ArmSdk([string]$Folder) {
    Get-ChildItem -LiteralPath $Folder -Directory | Where-Object { $_.Name -match '^10\.\d+\.\d+$' } |
        Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
}
$sdk=Find-ArmSdk (Join-Path $dot 'sdk')
$runtime=Find-ArmSdk (Join-Path $dot 'shared/Microsoft.NETCore.App')
$refs=Get-ChildItem -LiteralPath $runtime.FullName -File -Filter '*.dll' |
    Where-Object { $_.Name -match '^(System\.|mscorlib\.|netstandard\.)' -and $_.Name -notmatch 'Native' } |
    ForEach-Object { '-r:"'+$_.FullName+'"' }
$refs | Set-Content -LiteralPath "$out/refs.rsp" -Encoding utf8
& "$dot/dotnet.exe" "$($sdk.FullName)/Roslyn/bincore/csc.dll" -nologo -noconfig -nostdlib+ -parallel- -optimize+ '-main:Inspect' "-out:$out/Inspect.dll" "@$out/refs.rsp" "$PSScriptRoot/Inspect.cs" "$PSScriptRoot/../palmcheck/Palm.cs" "$PSScriptRoot/../gripcheck/Distance.cs" "$PSScriptRoot/../sweep/Linear.cs"
if($LASTEXITCODE -ne 0){throw 'Compilation failed'}
$cfg=@{runtimeOptions=@{tfm='net10.0';framework=@{name='Microsoft.NETCore.App';version=$runtime.Name}}}
$cfg | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath "$out/Inspect.runtimeconfig.json" -Encoding utf8
if(!$BuildOnly){
    & "$dot/dotnet.exe" "$out/Inspect.dll" $Before $After $out @Labels
    if($LASTEXITCODE -ne 0){throw 'Capture verification failed'}
}
