param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$homePath = Join-Path $env:USERPROFILE 'Documents\ZaojingReview\MiniSets-1213'
New-Item -ItemType Directory -Force -Path $homePath | Out-Null
$env:TEMP = $env:TMP = $homePath
$env:MAP_DIST = Join-Path $homePath 'dist'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$node = (Get-Command node.exe).Source
$url = 'http://127.0.0.1:48233/'

function Test-MiniSetsPage {
    try {
        $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri $url -MaximumRedirection 0
    } catch {
        return $false
    }
    if ($r.Content -notmatch 'src="./ui.js"' -or $r.Content -notmatch 'href="./ui.css"') {
        throw 'Port 48233 is occupied by another page.'
    }
    return $true
}

if (-not (Test-MiniSetsPage)) {
    if ($CheckOnly) { throw 'MiniSets is offline.' }
    $service = Start-Process -FilePath $node -ArgumentList 'experiments/minisets/serve.mjs' -WorkingDirectory $root -PassThru -WindowStyle Hidden -RedirectStandardError (Join-Path $homePath 'serve-error.log') -RedirectStandardOutput (Join-Path $homePath 'serve-output.log')
    $deadline = (Get-Date).AddSeconds(90)
    while (-not (Test-MiniSetsPage)) {
        if ($service.HasExited -or (Get-Date) -gt $deadline) { throw "See $homePath\serve-error.log" }
        Start-Sleep -Milliseconds 400
    }
    Write-Output "MiniSets PID $($service.Id)"
}
Write-Output $url
if ($CheckOnly) { return }
$browser = $env:ZAOJING_BROWSER
if (-not $browser) { $browser = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe' }
$profile = Join-Path $homePath 'player-profile'
Start-Process -FilePath $browser -ArgumentList @("--user-data-dir=`"$profile`"", '--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-networking', '--disable-sync', '--no-first-run', '--no-default-browser-check', "--app=$url")
