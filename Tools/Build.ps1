param([string]$Editor = 'D:/ProgramFiles/Unity6.2/Editor/Unity.exe')
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$env:ALLUSERSPROFILE=$env:ProgramData
$buildLog=Join-Path $project 'Evidence/build.log'
$job=Start-Process -FilePath $Editor -WorkingDirectory $project -WindowStyle Hidden -PassThru -ArgumentList @('-batchmode','-nographics','-quit','-buildTarget','win64','-projectPath',('"' + $project + '"'),'-executeMethod','DirectorBuild.Windows','-logFile',('"' + $buildLog + '"'))
$job.WaitForExit()
if($job.ExitCode -ne 0){ Get-Content -Encoding utf8 $buildLog -Tail 60; exit $job.ExitCode }
if(Select-String -Path $buildLog -Pattern 'Shader error in|error CS[0-9]{4}' -Quiet){
    Get-Content -Encoding utf8 $buildLog | Select-String 'Shader error in|error CS[0-9]{4}'
    exit 1
}
Get-Content -Encoding utf8 $buildLog | Select-String 'DIRECTOR_BUILD'
exit 0
