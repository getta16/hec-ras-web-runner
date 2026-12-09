# Compute a HEC-RAS project with the installed HEC-RAS and save its profile tables for tools/verify.js.
#
#   powershell -ExecutionPolicy Bypass -File tools\hecras\run-hecras.ps1 <project folder> [-Plans p01,p02] [-Out <folder>] [-Overlay <folder>]
#
# The project is copied to a temporary folder first (HEC-RAS writes output and may upgrade files), so the given
# folder is never changed. Files in -Overlay (for example an extra steady plan) are copied over the project.
# Results go to <Out>\pNN.csv (default <project folder>\ref), one HEC-RAS session per plan.
# Then:  node tools/verify.js <project folder>   (or --ref <Out>\p01.csv)
param(
  [Parameter(Mandatory = $true)][string]$Project,
  [string[]]$Plans,
  [string]$Out,
  [string]$Overlay
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Project = (Resolve-Path $Project).Path
if (-not $Out) { $Out = Join-Path $Project 'ref' }

# build the driver once (needs only the .NET Framework compiler that ships with Windows)
$build = Join-Path $env:TEMP 'hecras-web-runner'
$exe = Join-Path $build 'RasRun.exe'
$src = Join-Path $here 'RasRun.cs'
if (-not (Test-Path $exe) -or (Get-Item $src).LastWriteTime -gt (Get-Item $exe).LastWriteTime) {
  New-Item -ItemType Directory -Force $build | Out-Null
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /platform:x86 "/out:$exe" $src
  if ($LASTEXITCODE -ne 0) { throw 'could not build RasRun.exe' }
}

# work on a copy
$work = Join-Path $build ('run-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $work | Out-Null
Get-ChildItem $Project -File | Copy-Item -Destination $work
if ($Overlay) { Get-ChildItem $Overlay -File | Where-Object { $_.Extension -notmatch '\.csv$' } | Copy-Item -Destination $work -Force }
$prj = Get-ChildItem $work -Filter '*.prj' | Where-Object { (Get-Content $_.FullName -TotalCount 1) -match '^Proj Title=' } | Select-Object -First 1
if (-not $prj) { throw "no HEC-RAS .prj in $Project" }
if (-not $Plans) {
  $Plans = Select-String -Path $prj.FullName -Pattern '^Plan File=(.+)$' | ForEach-Object { $_.Matches[0].Groups[1].Value.Trim().ToLower() }
}

New-Item -ItemType Directory -Force $Out | Out-Null
$failed = 0
foreach ($p in $Plans) {
  & $exe $prj.FullName $p
  $csv = Join-Path $work "ref\$p.csv"
  if ($LASTEXITCODE -eq 0 -and (Test-Path $csv)) { Copy-Item $csv (Join-Path $Out "$p.csv") -Force; Write-Host "saved $(Join-Path $Out "$p.csv")" }
  else { Write-Warning "plan $p was not computed"; $failed++ }
}
Remove-Item -Recurse -Force $work
exit $failed
