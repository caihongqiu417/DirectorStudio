# Use a fresh PowerShell process. All generated files stay below this run.
$ErrorActionPreference = 'Stop'
$review = Join-Path $env:USERPROFILE 'Documents\ZaojingReview'
$root = Join-Path "$review\PreviewSpeed-1213" ([guid]::NewGuid().ToString('N'))
if (Get-NetTCPConnection -State Listen -LocalPort 48237 -ErrorAction SilentlyContinue) {
    throw 'Port 48237 is busy. No other service has been stopped.'
}
New-Item -ItemType Directory -Path "$root\tmp" -Force | Out-Null
$env:TEMP = "$root\tmp"
$env:TMP = $env:TEMP
$env:MAP_DIST = "$root\dist"
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONUTF8 = '1'
$env:CUDA_VISIBLE_DEVICES = '-1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$env:ZAOJING_VIDEO_PYTHON = "$review\stream\env\Scripts\python.exe"
$env:ZAOJING_STREAM_WEIGHTS = "$review\NeuralStream-1213\v4"
Write-Output $root

Push-Location $PSScriptRoot
try {
    .\build.cmd
    if ($LASTEXITCODE) { throw 'Build failed' }
    nvidia-smi --query-gpu=name,memory.used,memory.free,utilization.gpu --format=csv
    if ($LASTEXITCODE) { throw 'Cannot read current GPU usage' }
    $meter = Start-Process -FilePath nvidia-smi -WindowStyle Hidden -PassThru -ArgumentList '--query-gpu=timestamp,memory.used,memory.free,utilization.gpu,power.draw --format=csv -lms 500' -RedirectStandardOutput "$root\live-gpu.csv"
    try {
        node run.mjs "$root\live" look
        if ($LASTEXITCODE) { throw 'Viewport test failed' }
    } finally {
        if (!$meter.HasExited) { $meter.Kill() }
    }
    & $env:ZAOJING_VIDEO_PYTHON -I -B -u score_look.py "$root\live"
    if ($LASTEXITCODE) { throw 'Live comparison failed' }
    & $env:ZAOJING_VIDEO_PYTHON -I -B -u score_shot.py "$root\fixed"
    if ($LASTEXITCODE) { throw 'Fixed-input comparison failed' }
    & $env:ZAOJING_VIDEO_PYTHON -I -B -u audit_look.py $root
    if ($LASTEXITCODE) { throw 'Reference check failed' }
    node film-look.mjs $root
    if ($LASTEXITCODE) { throw 'Film encoding failed' }
    node review-look.mjs $root
    if ($LASTEXITCODE) { throw 'Review failed' }
    Write-Output "$root\index.html"
} finally {
    Pop-Location
}
