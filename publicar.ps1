# Publica uma versao nova. Antes: aumente "version" em app\package.json.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$v = (Get-Content app\package.json -Raw | ConvertFrom-Json).version
if (git status --porcelain) { throw 'Ha mudancas sem commit.' }
if (Test-Path saida) { Remove-Item saida -Recurse -Force }
npx electron-builder --win --publish never
if ($LASTEXITCODE -ne 0) { throw 'Falha ao gerar o instalador' }
git push origin HEAD
if ($LASTEXITCODE -ne 0) { throw 'Falha ao enviar o codigo' }
gh release create "v$v" saida\Onio-Instalar.exe saida\Onio-Instalar.exe.blockmap saida\latest.yml --title "Onio $v" --generate-notes
if ($LASTEXITCODE -ne 0) { throw 'Falha ao publicar' }
