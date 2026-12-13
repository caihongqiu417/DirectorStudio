#requires -Version 7.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Zip)
$ErrorActionPreference = 'Stop'
$Zip = (Resolve-Path -LiteralPath $Zip).Path
$check = Join-Path (Split-Path -Parent $Zip) ('玩家 解压验证-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
Expand-Archive -LiteralPath $Zip -DestinationPath $check
$app = Join-Path $check 'SkillStudio'
$profile = Join-Path $check 'verify-profile'
$exe = Join-Path $app 'SkillStudio.exe'
if ((Get-ChildItem -LiteralPath $app -Recurse -Force | Where-Object { $_.Name -in '.local','node_modules','.env','model.json' })) {
    throw '分发包包含不应随包的配置或项目依赖目录'
}
$examples = @(Get-ChildItem -LiteralPath (Join-Path $app '示例工程') -Filter '*.skillproject' -File)
if (!$examples.Count) {throw '压缩包缺少示例工程'}
foreach ($example in $examples) {
    $data = Get-Content -LiteralPath $example.FullName -Raw | ConvertFrom-Json
    if ($data.format -ne 'skillstudio/project@1' -or !$data.skills.Count) {throw "示例工程无效 $($example.Name)"}
}
Write-Output "已验证 $($examples.Count) 个示例工程。"
$start = [Diagnostics.ProcessStartInfo]::new($exe, '--verify')
$start.WorkingDirectory = $env:WINDIR
$start.CreateNoWindow = $true
$start.UseShellExecute = $false
$start.WindowStyle = 'Hidden'
$start.Environment['PATH'] = "$env:WINDIR\System32;$env:WINDIR"
foreach ($key in @('SKILL_AI_URL','SKILL_AI_MODEL','SKILL_AI_KEY','NODE_PATH','NODE_OPTIONS')) { $start.Environment.Remove($key) | Out-Null }
$verify = [Diagnostics.Process]::Start($start)
if (!$verify.WaitForExit(90000)) {
    $verify.Kill($true)
    throw "自检超时。检查 $profile"
}
if ($verify.ExitCode -ne 0) {
    if (Test-Path -LiteralPath "$profile/error.txt") {Get-Content "$profile/error.txt"}
    if (Test-Path -LiteralPath "$profile/results.json") {Get-Content "$profile/results.json"}
    throw "自检失败，退出码 $($verify.ExitCode)。检查 $profile"
}
$results = Get-Content -LiteralPath "$profile/results.json" -Raw | ConvertFrom-Json
if (!$results.ok -or !$results.shots -or !$results.actors -or !$results.motionFrames) {throw '包内预览或动作模型未通过'}
$project = Get-ChildItem -LiteralPath $profile -Filter '*.skillproject' -File | Select-Object -First 1
if (!$project -or !(Get-Content -LiteralPath $project.FullName -Raw | ConvertFrom-Json).skills) {throw '没有得到可编辑的技能工程'}
$client = [Net.Sockets.TcpClient]::new()
try { $client.Connect([Net.IPAddress]::Loopback,[int]$results.port) }
catch [System.Net.Sockets.SocketException] {}
finally { $connected = $client.Connected; $client.Dispose() }
if ($connected) { throw '窗口退出后服务仍在监听' }
$results
Write-Output "打包自检完成。工程位于 $($project.FullName)"
