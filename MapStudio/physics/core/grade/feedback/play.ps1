param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference = 'Stop'
$d = (Resolve-Path -LiteralPath $Directory).Path
$env:TEMP = $env:TMP = $d
$meta = Get-Content -LiteralPath "$d/view.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$frames = $meta.pair[0].Count
python -B "$PSScriptRoot/view.py" $d
if ($LASTEXITCODE) { throw 'caption' }
ffmpeg -nostdin -v error -threads 1 -filter_threads 1 -n -f rawvideo -pix_fmt rgb24 -s 1380x756 -framerate 24 -i "$d/video.rgb" -an -c:v libx264 -threads 1 -preset veryfast -crf 15 -pix_fmt yuv420p -movflags +faststart "$d/view.mp4"
if ($LASTEXITCODE) { throw 'encode' }
ffmpeg -nostdin -v error -xerror -threads 1 -filter_threads 1 -i "$d/view.mp4" -vf realtime -nostats -progress "$d/realtime.txt" -c:v rawvideo -threads 1 -f framehash "$d/framehash.txt"
if ($LASTEXITCODE) { throw 'playback' }
$last = Get-Content -LiteralPath "$d/realtime.txt" -Tail 12
$last
if ($last -notcontains "frame=$frames" -or $last -notcontains 'drop_frames=0' -or $last -notcontains 'dup_frames=0' -or $last -notcontains 'progress=end') { throw 'incomplete playback' }
ffmpeg -nostdin -v error -threads 1 -filter_threads 1 -i "$d/view.mp4" -vf "select='eq(n,$($meta.focus))'" -frames:v 1 -threads 1 "$d/focus.png"
if ($LASTEXITCODE) { throw 'review' }
