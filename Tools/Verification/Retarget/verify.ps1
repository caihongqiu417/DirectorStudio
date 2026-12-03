param([Parameter(Mandatory)][string]$Model,
    [string]$Style='C:/Users/26349/Documents/Codex/剧情UGC方案/完整剧情编辑器总案/proofs/角色样本/100STYLE/Neutral_FW.bvh',
    [string]$Working='C:/Temp/DirectorRetarget07',[string]$UnityData='D:/ProgramFiles/Unity6.2/Editor/Data')
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Push-Location $repo
try {
    $player=Join-Path $Working Player
    $data=Join-Path $player 'DirectorStudio_Data'
    $evidence=Join-Path $repo 'Evidence/Retarget'
    New-Item -ItemType Directory -Force $Working,$evidence | Out-Null
    if(-not(Test-Path (Join-Path $player DirectorStudio.exe))){
        robocopy (Join-Path $repo 'Build/Windows') $player /E /NFL /NDL /NJH /NJS /NP | Out-Null
        if($LASTEXITCODE -gt 7){throw '无法复制独立 Player'}
    }
    python -X utf8 Tools/Verification/Retarget/fixture.py $Model (Join-Path $Working fixture) $Style
    if($LASTEXITCODE){throw '生成样本失败'}
    # Player 的实时初始化表已在正式构建中固化。在独立托管程序集的 Awake 中启动探针。
    $entry='Assets/Runtime/DirectorApp.cs'
    $patched=Join-Path $Working DirectorApp.cs
    $code=[IO.File]::ReadAllText((Join-Path $repo $entry))
    [IO.File]::WriteAllText($patched,$code.Replace('Application.runInBackground = true;','gameObject.AddComponent<RetargetProbe>(); Application.runInBackground = true;'))
    $old=Get-ChildItem 'Library/Bee/artifacts/*P.dag/Assembly-CSharp.rsp' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    $rows=@(Get-Content $old.FullName | Where-Object {$_ -notmatch '^-(out|refout):'} | ForEach-Object {
        if($_ -eq ('"'+$entry+'"')){'"'+$patched+'"'}else{$_}
    })
    foreach($file in Get-ChildItem Assets/Runtime/*.cs,Assets/Art/*.cs){
        $relative='Assets/'+$file.Directory.Name+'/'+$file.Name
        if($relative -ne $entry -and $rows -notcontains ('"'+$relative+'"')){$rows+=('"'+$relative+'"')}
    }
    $rows+=@('"Tools/Verification/Retarget/RetargetProbe.cs"',('-out:"'+(Join-Path $data 'Managed/Assembly-CSharp.dll')+'"'))
    $rsp=Join-Path $Working probe.rsp
    [IO.File]::WriteAllLines($rsp,[string[]]$rows)
    & dotnet (Join-Path $UnityData 'DotNetSdkRoslyn/csc.dll') "@$rsp"
    if($LASTEXITCODE){throw '私有探针程序集编译失败'}
    $env:DIRECTOR_RETARGET_RESULT=Join-Path $evidence '跨骨架实测.json'
    $env:DIRECTOR_RETARGET_EXCHANGE=Join-Path $repo 'Assets/StreamingAssets/Examples/BvhExchange.director'
    $source=Join-Path $Working 'fixture/跨骨架.director'
    $log=Join-Path $evidence 'private-player.log'
    $process=Start-Process (Join-Path $player 'DirectorStudio.exe') -ArgumentList @('-batchmode','-force-d3d11','-logFile',('"'+$log+'"'),('"'+$source+'"')) -PassThru -WindowStyle Hidden
    if(-not $process.WaitForExit(90000)){$process.Kill();throw '探针超时'}
    Get-Content -Encoding utf8 $log | Select-String 'RETARGET_PROBE|Exception' | Select-Object -Last 8
    if($process.ExitCode){throw ('验收返回 '+$process.ExitCode)}
} finally { Pop-Location }
