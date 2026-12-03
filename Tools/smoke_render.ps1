param([string]$Project, [string]$Output, [int]$Frame=0, [int]$Samples=32, [int]$Width=960, [int]$Bounces=5, [ValidateSet('still','movie','raster')][string]$Mode='still')
$root=Split-Path -Parent $PSScriptRoot
$exe=Join-Path $root 'Build/Windows/DirectorStudio.exe'
$source=(Resolve-Path -LiteralPath $Project).Path
$target=[IO.Path]::GetFullPath($Output)
$modeArg=@{still='--trace-still';movie='--trace-movie';raster='--render'}[$Mode]
$arguments=@('-batchmode','-force-d3d11','-logFile',('"' + $target + '.log"'),$modeArg,('"' + $source + '"'),('"' + $target + '"'),'--frame',$Frame,'--samples',$Samples,'--width',$Width,'--bounces',$Bounces)
$p=Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory (Split-Path -Parent $exe) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode -ne 0){Get-Content -LiteralPath ($target+'.log') -Tail 25;exit $p.ExitCode}
Get-Item -LiteralPath $target | Select-Object Name,Length
