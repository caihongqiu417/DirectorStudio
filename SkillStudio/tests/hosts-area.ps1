[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Output,
    [string]$CMake='cmake'
)
$ErrorActionPreference='Stop'
$outDir=[IO.Path]::GetFullPath($Output)
if (Test-Path -LiteralPath $outDir) { throw 'Choose a fresh output directory.' }
$repo=(Split-Path -Parent $PSScriptRoot).Replace('\','/')
$old=@{}
foreach($k in 'TEMP','TMP','DOTNET_CLI_HOME','DOTNET_CLI_TELEMETRY_OPTOUT','DOTNET_GENERATE_ASPNET_CERTIFICATE','DOTNET_NOLOGO','NUGET_PACKAGES'){
    $old[$k]=[Environment]::GetEnvironmentVariable($k)
}
New-Item -ItemType Directory -Path "$outDir/native","$outDir/managed","$outDir/temp" | Out-Null
try{
    $env:TMP=$env:TEMP="$outDir/temp"
    $env:DOTNET_CLI_HOME=$outDir
    $env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
    $env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
    $env:DOTNET_NOLOGO='1'
    $env:NUGET_PACKAGES="$outDir/packages"
    $bin=$outDir.Replace('\','/')+'/build/bin'
    @"
cmake_minimum_required(VERSION 3.20)
project(AreaProbe LANGUAGES CXX C)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "$bin")
add_subdirectory("$repo/native" engine)
add_executable(AreaProbe "$repo/tests/hosts-area.cpp")
target_compile_features(AreaProbe PRIVATE cxx_std_20)
target_include_directories(AreaProbe PRIVATE "$repo/adapters/Unreal/Source/SkillReview")
target_link_libraries(AreaProbe PRIVATE SkillRuntime)
"@ | Set-Content -LiteralPath "$outDir/native/CMakeLists.txt" -Encoding utf8
    & $CMake -S "$outDir/native" -B "$outDir/build" -G 'Visual Studio 17 2022' -A x64 -DBUILD_TESTING=OFF
    if ($LASTEXITCODE) { throw 'CMake configuration failed.' }
    & $CMake --build "$outDir/build" --config Release --parallel 1
    if ($LASTEXITCODE) { throw 'Native probe build failed.' }
    & "$outDir/build/bin/Release/AreaProbe.exe"
    if ($LASTEXITCODE) { throw "Native probe failed ($LASTEXITCODE)." }
    Copy-Item -LiteralPath "$repo/tests/hosts-area.cs","$repo/adapters/Unity/SkillRuntime.cs" -Destination "$outDir/managed"
    @'
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup>
</Project>
'@ | Set-Content -LiteralPath "$outDir/managed/AreaProbe.csproj" -Encoding utf8
    '<configuration><packageSources><clear /></packageSources></configuration>' |
        Set-Content -LiteralPath "$outDir/managed/NuGet.Config" -Encoding utf8
    & dotnet build "$outDir/managed/AreaProbe.csproj" -c Release --nologo --disable-build-servers -o "$outDir/dotnet"
    if ($LASTEXITCODE) { throw 'C# probe build failed.' }
    Copy-Item -LiteralPath "$outDir/build/bin/Release/SkillRuntime.dll" -Destination "$outDir/dotnet"
    & dotnet "$outDir/dotnet/AreaProbe.dll"
    if ($LASTEXITCODE) { throw "C# probe failed ($LASTEXITCODE)." }
} finally {
    foreach($k in $old.Keys){[Environment]::SetEnvironmentVariable($k,$old[$k])}
}
