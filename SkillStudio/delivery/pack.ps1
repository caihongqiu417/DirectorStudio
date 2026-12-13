#requires -Version 7.0
[CmdletBinding()]
param(
    [string] $Output = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'SkillStudioDev/portable')
)
$ErrorActionPreference = 'Stop'
$Output = [IO.Path]::GetFullPath($Output)
$cache = Join-Path $Output 'cache'
$stage = Join-Path $Output ('build-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
$app = Join-Path $stage 'SkillStudio'
$licenses = Join-Path $app 'licenses'
$resources = Join-Path $app 'resources'
$sdkUrl = 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3650.58/microsoft.web.webview2.1.0.3650.58.nupkg'
$nodeVersion = (& node.exe -p 'process.versions.node')
$nodeUrl = "https://raw.githubusercontent.com/nodejs/node/v$nodeVersion/LICENSE"
$node = (Get-Command node.exe).Source
if ((& node.exe -p 'process.platform+"/"+process.arch') -ne 'win32/x64' -or [version]$nodeVersion -lt [version]'22.16.0') {
    throw '需要 Windows x64 的 Node.js 22.16 或更新版'
}
if ((Get-AuthenticodeSignature -LiteralPath $node).Status -ne 'Valid') {throw 'Node.js 运行库签名未通过校验'}
if (Test-Path -LiteralPath $stage) {throw '请使用新的输出目录'}
New-Item -ItemType Directory -Path $cache -Force | Out-Null
New-Item -ItemType Directory -Path $licenses, $resources | Out-Null
Write-Output $stage

function Get-SkillStudioDependency {
    param([string]$Uri, [string]$Name, [string]$Sha256)
    $file = Join-Path $cache $Name
    if (!(Test-Path -LiteralPath $file)) {
        $temporary = Join-Path $cache ([Guid]::NewGuid().ToString('N') + '.partial')
        Invoke-WebRequest -Uri $Uri -OutFile $temporary
        if ($Sha256 -and (Get-FileHash -LiteralPath $temporary).Hash -ne $Sha256) {throw "$Name 下载校验失败"}
        Move-Item -LiteralPath $temporary -Destination $file
    }
    if ($Sha256 -and (Get-FileHash -LiteralPath $file).Hash -ne $Sha256) {throw "$file 缓存校验失败"}
    return $file
}
$sdkZip = Get-SkillStudioDependency $sdkUrl 'webview.zip' '911A472128C82AC8BAA0C486C23342CC9DD6E7DC50D754E676726642CA065C60'
$nodeHash = if ($nodeVersion -eq '24.13.0') {'537308465103A306D0E3EECF42632B4FF1B48AAAEC044E9FC10A78C81FD00B34'}else{''}
$nodeLicense = Get-SkillStudioDependency $nodeUrl "node-$nodeVersion.txt" $nodeHash
Copy-Item -LiteralPath $nodeLicense -Destination (Join-Path $licenses 'Node.txt')
Copy-Item -LiteralPath $node -Destination (Join-Path $resources 'node.exe')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '开始使用.txt') -Destination $app
$core = 'Microsoft.Web.WebView2.Core.dll'
$forms = 'Microsoft.Web.WebView2.WinForms.dll'
$parts = @{
    'LICENSE.txt' = (Join-Path $licenses 'WebView2-LICENSE.txt')
    'NOTICE.txt' = (Join-Path $licenses 'WebView2-NOTICE.txt')
    'runtimes/win-x64/native/WebView2Loader.dll' = (Join-Path $app 'WebView2Loader.dll')
    "lib/net462/$core" = (Join-Path $app $core)
    "lib/net462/$forms" = (Join-Path $app $forms)
}
$package = [IO.Compression.ZipFile]::OpenRead($sdkZip)
try {
    foreach ($part in $parts.GetEnumerator()) {
        [IO.Compression.ZipFileExtensions]::ExtractToFile($package.GetEntry($part.Key),$part.Value)
    }
} finally { $package.Dispose() }
@{
    node = @{version=$nodeVersion; source="https://nodejs.org/dist/v$nodeVersion/win-x64/node.exe"; license=$nodeUrl; sha256=(Get-FileHash $node).Hash}
    webview2sdk = @{source=$sdkUrl; sha256=(Get-FileHash $sdkZip).Hash}
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $licenses 'runtime.json') -Encoding utf8
& $node (Join-Path $PSScriptRoot 'bundle.mjs') $app
if ($LASTEXITCODE -ne 0) {throw '工作台打包失败'}

$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$exe = Join-Path $app 'SkillStudio.exe'
$icon = Join-Path $stage 'SkillStudio.ico'
& (Join-Path $PSScriptRoot 'icon.ps1') -Destination $icon
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /r:System.Windows.Forms.dll /r:System.Drawing.dll "/r:$app/$core" "/r:$app/$forms" "/out:$exe" "/win32icon:$icon" (Join-Path $PSScriptRoot 'Host.cs')
if ($LASTEXITCODE -ne 0) {throw '桌面窗口编译失败'}

$zip = Join-Path $stage 'SkillStudio-Windows-x64.zip'
Compress-Archive -LiteralPath $app -DestinationPath $zip -CompressionLevel Optimal
Get-FileHash -LiteralPath $zip | Select-Object Hash,Path | Format-List
& (Join-Path $PSScriptRoot 'test-portable.ps1') -Zip $zip
