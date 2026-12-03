param(
    [string] $Unity = 'D:/ProgramFiles/Unity6.2/Editor/Unity.exe',
    [string] $Fixture = (Join-Path $env:TEMP 'DirectorRouteFixture')
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$fixturePath=[IO.Path]::GetFullPath($Fixture)
if($fixturePath.StartsWith($root,[StringComparison]::OrdinalIgnoreCase)){throw '测试副本须位于工程目录之外。'}
New-Item -ItemType Directory -Force -Path "$fixturePath/Assets/Editor" | Out-Null
foreach($dir in @('Packages','ProjectSettings','Assets/Runtime','Assets/Art','Assets/Resources','Assets/Plugins')){
    $from=Join-Path $root $dir;$to=Join-Path $fixturePath $dir
    New-Item -ItemType Directory -Force -Path $to | Out-Null
    robocopy $from $to /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if($LASTEXITCODE -ge 8){throw "同步测试输入失败 $dir"}
}
Copy-Item "$PSScriptRoot/RouteProbe.cs.txt" "$fixturePath/Assets/RouteProbe.cs" -Force
Copy-Item "$PSScriptRoot/BuildRouteProbe.cs.txt" "$fixturePath/Assets/Editor/BuildRouteProbe.cs" -Force
$examples="$fixturePath/Assets/StreamingAssets/Examples"
New-Item -ItemType Directory -Force "$examples/Previews" | Out-Null
Copy-Item "$root/Assets/StreamingAssets/Examples/RouteStudy.director" $examples -Force
Copy-Item "$root/Assets/StreamingAssets/Examples/Previews/RouteStudy.jpg" "$examples/Previews/RouteStudy.jpg" -Force
$env:ALLUSERSPROFILE=$env:ProgramData
$env:DIRECTOR_ROUTE_QA=(New-Item -ItemType Directory -Force "$root/Evidence/Route").FullName
$env:DIRECTOR_ROUTE_RUN=[Guid]::NewGuid().ToString('N')
$build=Start-Process $Unity -ArgumentList @('-batchmode','-quit','-projectPath',('"'+$fixturePath+'"'),'-executeMethod','BuildRouteProbe.Build','-logFile',('"'+$fixturePath+'/build-route.log"')) -WindowStyle Hidden -PassThru
$build.WaitForExit()
if($build.ExitCode -ne 0){throw "编译失败，请查 $fixturePath/build-route.log"}
$run=Start-Process "$fixturePath/Build/RouteProbe.exe" -ArgumentList @('-force-d3d11','-screen-fullscreen','0','-screen-width','1280','-screen-height','720','-logFile',('"'+$fixturePath+'/route-player.log"')) -WindowStyle Hidden -PassThru
$run.WaitForExit();$receipt=Get-Content "$root/Evidence/Route/player.json" -Raw -Encoding utf8 | ConvertFrom-Json
if($receipt.runId -ne $env:DIRECTOR_ROUTE_RUN){throw 'Player 没有返回本次运行的回执。'}
if($run.ExitCode -ne 0 -or $receipt.result -ne 'PASS'){throw $receipt.error}
$receipt
