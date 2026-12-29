# Copies the built app to your own Programs folder and adds a Start menu shortcut. No admin rights, no Defender changes.
$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'dist\Tokendew'
$target = Join-Path $env:LOCALAPPDATA 'Programs\Tokendew'
$exe = Join-Path $target 'Tokendew.exe'
if (-not (Test-Path (Join-Path $source 'Tokendew.exe'))) { throw "Build first: $source has no Tokendew.exe" }

if (Test-Path $exe) {
    Start-Process $exe -ArgumentList '--quit' -Wait
    Remove-Item $target -Recurse -Force -Confirm:$false
}
Copy-Item $source $target -Recurse

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'Tokendew.lnk'))
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $target
$shortcut.Save()
Start-Process $exe -ArgumentList '--show', 'farm'
"Installed to $target"
