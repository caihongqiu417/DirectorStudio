$ErrorActionPreference='Stop'
$outDir=$env:USERPROFILE + '/Documents/SkillStudioDev/contrib/avcheck/wavesurfer-7.9.9'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$archive=Join-Path $outDir 'wavesurfer.tgz'
Invoke-WebRequest -Uri 'https://registry.npmjs.org/wavesurfer.js/-/wavesurfer.js-7.9.9.tgz' -OutFile $archive
$actual=[Convert]::ToBase64String([Security.Cryptography.SHA512]::Create().ComputeHash([IO.File]::ReadAllBytes($archive)))
if ($actual -ne '8O/zu+RC7yjikxiuhsXzRZ8vvjV+Qq4PUKZBQsLLcq6fqbrSF3Vh99l7fT8zeEjKjDBNH2Qxsxq5mRJIuBmM3Q==') { throw 'WaveSurfer integrity mismatch' }
tar -xf $archive -C $outDir package/dist/wavesurfer.esm.js package/dist/plugins/regions.esm.js package/LICENSE package/package.json
if ($LASTEXITCODE -ne 0) { throw 'WaveSurfer unpack failed' }
Write-Output $outDir
