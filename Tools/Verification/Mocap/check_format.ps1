param([string]$UnityData='D:/ProgramFiles/Unity6.2/Editor/Data')
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '../../..')
try {
    $outDir=(New-Item -ItemType Directory -Force 'Evidence/BvhFormat').FullName
    $response=Get-ChildItem 'Library/Bee/artifacts/*P.dag/Assembly-CSharp.rsp' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    $rows=@(Get-Content $response.FullName | Where-Object {$_ -match '^-' -and $_ -notmatch '^-(out|refout|target|analyzer|additionalfile):'})
    $rows+=@('-target:exe',('-out:"'+$outDir+'/BvhFormatCheck.exe"'),'"Assets/Runtime/BvhClip.cs"','"Tools/Verification/Mocap/BvhFormatCheck.cs"')
    $rsp=Join-Path $outDir 'format.rsp'
    [IO.File]::WriteAllLines($rsp,[string[]]$rows)
    & dotnet (Join-Path $UnityData 'DotNetSdkRoslyn/csc.dll') "@$rsp"
    if($LASTEXITCODE){throw 'C# 编译失败'}
    $samples=@(Get-ChildItem 'Assets/StreamingAssets/Examples/Motions/*.bvh' | Select-Object -ExpandProperty FullName)
    foreach($file in 'Evidence/BvhFormat/Example1.bvh','Evidence/MotionSource/CMU-01_01.bvh'){
        if(Test-Path -LiteralPath $file){$samples+=(Resolve-Path $file).Path}
    }
    $env:MONO_PATH=(Resolve-Path Build/Windows/DirectorStudio_Data/Managed).Path
    & (Join-Path $UnityData 'MonoBleedingEdge/bin/mono.exe') (Join-Path $outDir 'BvhFormatCheck.exe') (Join-Path $outDir 'joints.tsv') @samples
    if($LASTEXITCODE){throw 'BVH 用例失败'}
} finally {Pop-Location}
