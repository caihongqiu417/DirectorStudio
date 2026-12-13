param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference = 'Stop'
$dir = (Resolve-Path -LiteralPath $Directory).Path
$env:TEMP = $env:TMP = $dir
$env:PYTHONUTF8 = '1'
$video = Join-Path $dir 'walk.mp4'
if (Test-Path -LiteralPath $video) { throw 'walk.mp4 exists' }
$camera = Get-Content -LiteralPath "$dir/camera.json" -Raw -Encoding UTF8 | ConvertFrom-Json
python -B "$PSScriptRoot/film.py" $dir
if ($LASTEXITCODE) { throw 'caption' }
ffmpeg -hide_banner -nostdin -v error -threads 1 -filter_threads 1 -n -framerate 24 -start_number 0 -i "$dir/frame-%03d.png" -an -c:v libx264 -threads 1 -preset veryfast -crf 15 -pix_fmt yuv420p -movflags +faststart $video
if ($LASTEXITCODE) { throw 'encode' }
ffprobe -v error -show_entries 'stream=width,height,r_frame_rate,codec_name,nb_frames,duration' -of json $video | Set-Content -LiteralPath "$dir/stream.json" -Encoding UTF8
if ($LASTEXITCODE) { throw 'probe' }
$stream = (Get-Content -LiteralPath "$dir/stream.json" -Raw | ConvertFrom-Json).streams[0]
$stream
$frames = $camera.count
if ($stream.nb_frames -ne "$frames" -or $stream.r_frame_rate -ne '24/1') { throw 'timing' }
ffmpeg -hide_banner -nostdin -v error -xerror -threads 1 -filter_threads 1 -i $video -vf realtime -nostats -progress "$dir/realtime.txt" -c:v rawvideo -threads 1 -f framehash "$dir/framehash.txt"
if ($LASTEXITCODE) { throw 'playback' }
$last = Get-Content -LiteralPath "$dir/realtime.txt" -Tail 12
$last
if ($last -notcontains "frame=$frames" -or $last -notcontains 'drop_frames=0' -or $last -notcontains 'dup_frames=0' -or $last -notcontains 'progress=end') { throw 'incomplete playback' }
$rows = Get-Content -LiteralPath "$dir/framehash.txt" | Where-Object { $_ -match '^0,' }
if ($rows.Count -ne $frames) { throw 'incomplete checksums' }
for ($i=0; $i -lt $rows.Count; $i++) {
    $parts = $rows[$i] -split ','
    if ([int]$parts[2] -ne $i -or [int]$parts[3] -ne 1) { throw "timestamp at $i" }
}
foreach ($i in $camera.focus) {
    ffmpeg -hide_banner -nostdin -v error -xerror -threads 1 -filter_threads 1 -i $video -vf "select='eq(n,$i)'" -frames:v 1 -threads 1 "$dir/check-$i.png"
    if ($LASTEXITCODE) { throw "review at $i" }
}
(Get-FileHash -LiteralPath $video -Algorithm SHA256).Hash | Set-Content -LiteralPath "$dir/sha256.txt" -Encoding ASCII
