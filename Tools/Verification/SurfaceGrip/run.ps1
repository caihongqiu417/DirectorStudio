param(
    [Parameter(Mandatory)][string]$ActorModel,
    [string]$Python='python',
    [string]$UnityData='D:/ProgramFiles/Unity6.2/Editor/Data',
    [string]$Working=(Join-Path $env:TEMP 'DirectorSurfaceGrip08'),
    [string]$Evidence=''
)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Push-Location $repo
try {
    if(-not $Evidence){$Evidence=Join-Path $repo 'Evidence/GripClearance'}
    $proof=(New-Item -ItemType Directory -Force $Evidence).FullName
    $private=(New-Item -ItemType Directory -Force $Working).FullName
    $player=Join-Path $private 'Player'
    $source=(Resolve-Path 'Build/Windows').Path
    if([IO.Path]::GetFullPath($player) -eq $source){throw '必须指定独立的验收目录。'}
    & $Python -X utf8 (Join-Path $PSScriptRoot 'fixtures.py') $proof (Resolve-Path -LiteralPath $ActorModel).Path
    if($LASTEXITCODE){throw '检具生成失败'}
    # 用正式资源的同版本副本编译探针 DLL。保留正式客户端的托管程序集。
    robocopy $source $player /E /NFL /NDL /NJH /NJS /NP | Out-Null
    if($LASTEXITCODE -gt 7){throw '无法复制当前 Windows Player'}
    $app='Assets/Runtime/DirectorApp.cs'
    $patched=Join-Path $private 'DirectorApp.cs'
    $src=[IO.File]::ReadAllText((Join-Path $repo $app))
    [IO.File]::WriteAllText($patched,$src.Replace('Application.runInBackground = true;','gameObject.AddComponent<SurfaceGripProbe>(); Application.runInBackground = true;'))
    $beeResponse=Get-ChildItem 'Library/Bee/artifacts/*P.dag/Assembly-CSharp.rsp' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    $rows=@(Get-Content $beeResponse.FullName | Where-Object {$_ -notmatch '^-(out|refout):'} | ForEach-Object {if($_ -eq ('"'+$app+'"')){'"'+$patched+'"'}else{$_}})
    foreach($file in Get-ChildItem Assets/Runtime/*.cs,Assets/Art/*.cs){
        $rel='Assets/'+$file.Directory.Name+'/'+$file.Name
        if($rel -ne $app -and $rows -notcontains ('"'+$rel+'"')){$rows+=('"'+$rel+'"')}
    }
    foreach($file in 'GripProbe.cs','GripChecks.cs'){$rows+=('"'+(Join-Path $PSScriptRoot $file)+'"')}
    $rows+=('-out:"'+(Join-Path $player 'DirectorStudio_Data/Managed/Assembly-CSharp.dll')+'"')
    $rsp=Join-Path $private 'surface.rsp'
    [IO.File]::WriteAllLines($rsp,[string[]]$rows)
    & dotnet (Join-Path $UnityData 'DotNetSdkRoslyn/csc.dll') ('@'+$rsp)
    if($LASTEXITCODE){throw '验收程序集编译失败'}
    $env:GRIP_EVIDENCE=$proof
    $env:GRIP_PROJECT=Join-Path $repo 'Assets/StreamingAssets/Examples/BvhExchange.director'
    $log=Join-Path $proof '独立Player.log'
    $run=Start-Process -WindowStyle Hidden (Join-Path $player 'DirectorStudio.exe') -ArgumentList @('-batchmode','-force-d3d11','-logFile',('"'+$log+'"')) -PassThru
    if(-not $run.WaitForExit(180000)){$run.Kill();throw '几何验收超时'}
    if($run.ExitCode){throw ('独立 Player 失败，请查 '+$log)}
    & $Python -X utf8 (Join-Path $PSScriptRoot 'measure.py') $proof
    if($LASTEXITCODE){throw '表皮几何计算失败'}
} finally {Pop-Location}
