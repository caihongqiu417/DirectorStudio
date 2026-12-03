$ErrorActionPreference='Stop'
$studioRoot=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$proof=New-Item -ItemType Directory -Force -Path (Join-Path $studioRoot 'Evidence/Guide')
Push-Location $PSScriptRoot
try {
    for($pass=0;$pass -lt 2;$pass++){
        & xelatex '-interaction=nonstopmode' '-halt-on-error' ("-output-directory="+$proof.FullName) 'guide.tex' | Select-Object -Last 3
        if($LASTEXITCODE -ne 0){throw '中文手册编译失败'}
    }
    Copy-Item -LiteralPath (Join-Path $proof.FullName 'guide.pdf') -Destination (Join-Path $PSScriptRoot '玩家上手手册.pdf') -Force
    & pdftoppm -r 92 -jpeg (Join-Path $proof.FullName 'guide.pdf') (Join-Path $proof.FullName 'page')
    if($LASTEXITCODE -ne 0){throw '手册校样生成失败'}
} finally { Pop-Location }
