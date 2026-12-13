param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference = 'Stop'
$d = (Resolve-Path -LiteralPath $Directory).Path
$env:TEMP = $env:TMP = $d
$meta = Get-Content -LiteralPath "$d/camera.json" -Raw -Encoding UTF8 | ConvertFrom-Json
python -B "$PSScriptRoot/review.py" $d
if ($LASTEXITCODE) { throw 'caption' }
ffmpeg -hide_banner -nostdin -v error -threads 1 -filter_threads 1 -n -framerate 24 -i "$d/f-%03d.png" -an -c:v libx264 -threads 1 -preset veryfast -crf 15 -pix_fmt yuv420p -movflags +faststart "$d/fit.mp4"
if ($LASTEXITCODE) { throw 'encode' }
ffmpeg -hide_banner -nostdin -v error -xerror -threads 1 -filter_threads 1 -i "$d/fit.mp4" -vf realtime -nostats -progress "$d/realtime.txt" -c:v rawvideo -threads 1 -f framehash "$d/framehash.txt"
if ($LASTEXITCODE) { throw 'playback' }
$last = Get-Content -LiteralPath "$d/realtime.txt" -Tail 12
$last
if ($last -notcontains "frame=$($meta.frames)" -or $last -notcontains 'drop_frames=0' -or $last -notcontains 'dup_frames=0' -or $last -notcontains 'progress=end') { throw 'incomplete playback' }
ffmpeg -hide_banner -nostdin -v error -threads 1 -filter_threads 1 -i "$d/fit.mp4" -vf "select='eq(n,$($meta.focus))'" -frames:v 1 -threads 1 "$d/check.png"
if ($LASTEXITCODE) { throw 'review' }
