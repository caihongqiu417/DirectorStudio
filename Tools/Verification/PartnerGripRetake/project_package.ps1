param(
    [Parameter(Mandatory=$true)][ValidateSet('references','pack','unpack')][string]$Action,
    [Parameter(Mandatory=$true)][string]$AssemblyFile,
    [Parameter(Mandatory=$true)][string]$Source,
    [string]$Destination
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
$assembly=[Reflection.Assembly]::LoadFrom($AssemblyFile)
$package=$assembly.GetType('ProjectPackage',$true)
$flags=[Reflection.BindingFlags]'NonPublic, Static'
if($Action -eq 'references'){
    $options=New-Object System.Text.Json.JsonSerializerOptions
    $options.IncludeFields=$true
    $options.IgnoreReadOnlyProperties=$true
    $document=[System.Text.Json.JsonSerializer]::Deserialize([IO.File]::ReadAllText($Source),$assembly.GetType('DirectorProject',$true),$options)
    foreach($file in $package.GetMethod('Resources',$flags).Invoke($null,@($document))){
        $package.GetMethod('CheckName',$flags).Invoke($null,@($file))
        if(-not $package.GetMethod('IsAsset',$flags).Invoke($null,@($file))){throw "Invalid project asset: $file"}
        Write-Output $file
    }
}else{
    # 这两个正式方法只使用 .NET 的 ZIP、文件与散列 API，可在 GPU 工作时独立运行。
    if($Action -eq 'pack'){
        # ProjectPackage.Pack 在结束时会删除传入的暂存目录，只接受 pack.py 本次创建的 assets。
        $staging=(Resolve-Path -LiteralPath $Source).ProviderPath
        $working=[IO.Path]::GetDirectoryName($staging)
        if([IO.Path]::GetFileName($staging) -ne 'assets' -or
           [IO.Path]::GetFileName($working) -notlike 'PartnerGripPackage-*' -or
           [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($Destination)) -ne $working){
            throw '打包需使用 pack.py 创建的独立暂存目录。'
        }
    }
    $method=if($Action -eq 'pack'){'Pack'}else{'Unpack'}
    $package.GetMethod($method,$flags).Invoke($null,@($Source,$Destination,[Threading.CancellationToken]::None))
}
