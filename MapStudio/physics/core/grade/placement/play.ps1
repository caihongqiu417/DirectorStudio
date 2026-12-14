param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference = 'Stop'
$d = (Resolve-Path -LiteralPath $Directory).Path
$env:TEMP = $env:TMP = $d
if (Test-Path -LiteralPath "$d/view.mp4") { throw 'Choose a new movie directory' }
python -B "$PSScriptRoot/movie.py" $d
if ($LASTEXITCODE) { throw 'caption' }
$frames = (Get-ChildItem -LiteralPath $d -Filter 'frame-*.png' -File).Count
ffmpeg -nostdin -n -v error -threads 1 -filter_threads 1 -framerate 24 -i "$d/frame-%03d.png" -an -c:v libx264 -threads 1 -preset veryfast -crf 15 -pix_fmt yuv420p -movflags +faststart "$d/view.mp4"
if ($LASTEXITCODE) { throw 'encode' }
ffmpeg -nostdin -n -xerror -v error -threads 1 -filter_threads 1 -i "$d/view.mp4" -vf realtime -nostats -progress "$d/realtime.txt" -c:v rawvideo -threads 1 -f framehash "$d/framehash.txt"
if ($LASTEXITCODE) { throw 'playback' }
$last = Get-Content -LiteralPath "$d/realtime.txt" -Tail 12
$last
if ($last -notcontains "frame=$frames" -or $last -notcontains 'drop_frames=0' -or $last -notcontains 'dup_frames=0' -or $last -notcontains 'progress=end') { throw 'incomplete playback' }
$pick = "eq(n,7)+eq(n,8)+eq(n,145)+eq(n,160)+eq(n,262)+eq(n,279)"
if ((Get-Content -LiteralPath "$d/movie.json" -Raw -Encoding utf8 | ConvertFrom-Json).sync) {
    $pick = "eq(n,8)+eq(n,26)+eq(n,159)+eq(n,160)+eq(n,262)+eq(n,279)"
}
ffmpeg -nostdin -n -v error -threads 1 -filter_threads 1 -i "$d/view.mp4" -vf "select='$pick',scale=800:-2,tile=2x3" -frames:v 1 -threads 1 "$d/check.png"
if ($LASTEXITCODE) { throw 'review' }
