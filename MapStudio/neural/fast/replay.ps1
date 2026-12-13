# Run in a fresh PowerShell process. No shared build outputs or model services.
$ErrorActionPreference = 'Stop'
$review = Join-Path $env:USERPROFILE 'Documents\ZaojingReview'
$root = Join-Path "$review\PreviewSpeed-1213" ([guid]::NewGuid().ToString('N'))
if (Get-NetTCPConnection -State Listen -LocalPort 48237 -ErrorAction SilentlyContinue) {
    throw '127.0.0.1:48237 正在使用，未启动测试。'
}
New-Item -ItemType Directory -Path "$root\tmp" -Force | Out-Null
$env:TEMP = "$root\tmp"
$env:TMP = $env:TEMP
$env:MAP_DIST = "$root\dist"
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:CUDA_VISIBLE_DEVICES = '-1'
$env:ZAOJING_VIDEO_PYTHON = "$review\stream\env\Scripts\python.exe"
$env:ZAOJING_STREAM_WEIGHTS = "$review\NeuralStream-1213\v4"
Write-Output $root

function Invoke-PreviewRun([string]$Folder, [string]$Mode, [switch]$Live) {
    $meter = $null
    if ($Live) {
        nvidia-smi --query-gpu=name,memory.free,utilization.gpu --format=csv
        $meter = Start-Process -FilePath nvidia-smi -WindowStyle Hidden -PassThru -ArgumentList '--query-gpu=timestamp,memory.used,memory.free,utilization.gpu,power.draw --format=csv -lms 500' -RedirectStandardOutput "$root\$Folder-gpu.csv"
    }
    try {
        node run.mjs "$root\$Folder" $Mode
        if ($LASTEXITCODE) { throw "失败 $Mode" }
    } finally {
        if ($meter -and !$meter.HasExited) { $meter.Kill() }
    }
}

Push-Location $PSScriptRoot
try {
    .\build.cmd
    if ($LASTEXITCODE) { throw '构建失败' }
    Invoke-PreviewRun paired02 full
    Invoke-PreviewRun reference02 reference
    Invoke-PreviewRun proof02 proof
    Invoke-PreviewRun blob blob
    Invoke-PreviewRun blobproof blob
    Invoke-PreviewRun noroute unrouted
    Invoke-PreviewRun pipe02 pipe
    node check.mjs $root
    if ($LASTEXITCODE) { throw '兼容接口验证失败' }
    Invoke-PreviewRun old02 live-old -Live
    Invoke-PreviewRun live02 live -Live
    Invoke-PreviewRun sustained soak -Live
    Invoke-PreviewRun sustained02 soak-blob -Live
    & $env:ZAOJING_VIDEO_PYTHON -I -B verify.py $root
    if ($LASTEXITCODE) { throw '像素验证失败' }
    ffmpeg -v error -n -i "$root\sustained02\take.ivf" -an -fps_mode passthrough -enc_time_base 1:1000000 -c:v libx264 -preset fast -threads 3 -crf 15 -pix_fmt yuv420p -movflags +faststart "$root\preview.mp4"
    if ($LASTEXITCODE) { throw '实录编码失败' }
    foreach ($name in 'arch','garden') {
        ffmpeg -v error -n -framerate 24 -i "$root\live02\$name\%d.jpg" -framerate 24 -i "$root\live02\$name\%d.png" -filter_complex '[0:v]format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]hstack=inputs=2' -c:v libx264 -preset fast -threads 3 -crf 14 -movflags +faststart "$root\$name.mp4"
        if ($LASTEXITCODE) { throw '对照片段编码失败' }
    }
    node review.mjs $root
    if ($LASTEXITCODE) { throw '回放验证失败' }
    Write-Output "$root\review.html"
} finally {
    Pop-Location
}
