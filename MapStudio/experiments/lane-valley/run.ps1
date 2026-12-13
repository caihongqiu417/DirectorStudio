param([switch]$Media)
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:USERPROFILE 'Documents\ZaojingReview\LaneValley-1213'
$out = Join-Path $folder ('rerun-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $out | Out-Null
$env:LANE_OUT = $out
$env:TEMP = $env:TMP = Join-Path $out 'tmp'
New-Item -ItemType Directory -Path $env:TEMP | Out-Null
$env:MAP_DIST = Join-Path $out 'dist'
$env:TSX_DISABLE_CACHE = '1'
$env:LANE_REFERENCE = Join-Path $folder '..\pattern-ui03\garden.zaojing'
function Invoke-LaneProgram {
  param([string]$File,[string[]]$Values)
  & node --import tsx (Join-Path $PSScriptRoot $File) @Values
  if($LASTEXITCODE -ne 0) { throw "Failed $File" }
}
Push-Location (Resolve-Path (Join-Path $PSScriptRoot '..\..'))
try {
  Write-Output $out
  Invoke-LaneProgram 'build.mjs'
  Invoke-LaneProgram 'audit.mjs'
  Invoke-LaneProgram 'audit.mjs' '--field'
  Invoke-LaneProgram 'audit.mjs' '--fine'
  Invoke-LaneProgram 'junctions.mjs'
  & node node_modules/typescript/bin/tsc --noEmit --skipLibCheck --target es2022 --module esnext --moduleResolution bundler --strict --lib 'es2023,dom,dom.iterable' --types 'node,react' experiments/lane-valley/capture.ts experiments/lane-valley/content.ts experiments/lane-valley/measure.ts
  if($LASTEXITCODE -ne 0) {throw 'TypeScript check failed'}
  if($Media) {
    Invoke-LaneProgram 'studio.mjs' @('stills','scene','1920','0,2,8,7,1,3,4,5,6')
    Copy-Item -LiteralPath "$out\scene-view2.jpg" -Destination "$out\cover.jpg"
    Invoke-LaneProgram 'studio.mjs' @('stills','scene-0,scene-1,scene-2,scene-3,scene-closed','1280','0')
    Invoke-LaneProgram 'studio.mjs' @('stills','scene-closed','1280','2')
    Invoke-LaneProgram 'studio.mjs' @('stills','yard','1440','0,1,2,3,4')
    Invoke-LaneProgram 'studio.mjs' @('stills','yard-closed','1440','0')
    foreach ($case in 'yard','scene') { Invoke-LaneProgram 'studio.mjs' @('ui',$case,'1360') }
    Invoke-LaneProgram 'studio.mjs' @('film','scene','960','18,109,-20,0,0,7')
    & ffmpeg -loglevel error -threads 2 -n -framerate 18 -i "$out\frames\%04d.jpg" -frames:v 109 -c:v libx264 -threads 2 -crf 16 -pix_fmt yuv420p -movflags +faststart "$out\play.mp4"
    if($LASTEXITCODE -ne 0) {throw 'Video encoding failed'}
    Invoke-LaneProgram 'publish.mjs'
    Invoke-LaneProgram 'check-page.mjs'
  }
} finally { Pop-Location }
