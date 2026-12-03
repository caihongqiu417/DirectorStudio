param(
    [Parameter(Mandatory=$true)][string]$Archive,
    [Parameter(Mandatory=$true)][string]$VcRedistDirectory
)
$ErrorActionPreference = 'Stop'
$digest = 'F11F91BC072A5E3A564515724CB72AB8FCFBC445C84A84C197FF9B16CC01396F'
if ((Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash -ne $digest) {
    throw 'OIDN 2.5.1 Windows x64 压缩包与上游 SHA256 不相符。'
}
$target = Join-Path $PSScriptRoot '../../Assets/StreamingAssets/Denoise'
New-Item -ItemType Directory -Path $target -Force | Out-Null
$binary = 'OpenImageDenoise.dll','OpenImageDenoise_core.dll','OpenImageDenoise_device_cpu.dll','tbb12.dll','tbbbind.dll','tbbbind_2_0.dll','tbbbind_2_5.dll'
$notice = 'LICENSE.txt','third-party-programs.txt','third-party-programs-oneTBB.txt','third-party-programs-DPCPP.txt'
$zip = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Archive).Path)
try {
    foreach ($file in ($binary + $notice)) {
        $folder = if ($binary -contains $file) { 'bin' } else { 'doc' }
        $entry = $zip.GetEntry("oidn-2.5.1.x64.windows/$folder/$file")
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $target $file),$true)
    }
} finally { $zip.Dispose() }
foreach ($file in 'msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll') {
    Copy-Item -LiteralPath (Join-Path $VcRedistDirectory $file) -Destination $target -Force
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '组件来源.txt') -Destination $target -Force
