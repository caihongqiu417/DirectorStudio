param([string]$UnityData='D:/ProgramFiles/Unity6.2/Editor/Data')
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$tmp=Join-Path ([IO.Path]::GetTempPath()) ("DirectorDialogue-"+[guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($tmp) | Out-Null
Push-Location $repo
try {
    # 沿用工程上次编译的 Player 引用，运行纯 C# 时间线用例。临时输出单独存放。
    $response=Get-ChildItem 'Library/Bee/artifacts/*P.dag/Assembly-CSharp.rsp' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if(-not $response){throw '先完成一次 Windows Player 构建，以取得工程的 C# 引用列表。'}
    $rows=@(Get-Content -LiteralPath $response.FullName | Where-Object {$_ -notmatch '^-(out|refout|target):'})
    foreach($file in Get-ChildItem Assets/Runtime/*.cs){
        $entry='"Assets/Runtime/'+$file.Name+'"'
        if($rows -notcontains $entry){$rows+=$entry}
    }
    $rows+=@('-target:exe','-main:DialogueScriptCheck',('-out:"'+(Join-Path $tmp 'Check.exe')+'"'),'"Tools/Verification/DialogueScript/DialogueScriptCheck.cs"')
    $rsp=Join-Path $tmp 'source.rsp'
    [IO.File]::WriteAllLines($rsp,[string[]]$rows)
    & dotnet (Join-Path $UnityData 'DotNetSdkRoslyn/csc.dll') "@$rsp"
    if($LASTEXITCODE){throw "C# 编译未通过 $LASTEXITCODE"}
    $env:MONO_PATH=(Resolve-Path Build/Windows/DirectorStudio_Data/Managed).Path
    & (Join-Path $UnityData 'MonoBleedingEdge/bin/mono.exe') (Join-Path $tmp 'Check.exe')
    if($LASTEXITCODE){throw "对白轨验收未通过 $LASTEXITCODE"}
} finally {Pop-Location}
