#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Checks the toolchain (JDK 25, Maven wrapper, Docker, Node, PowerShell 7, k3d) and creates .env
  from .env.example. Installs the frontend packages.
.EXAMPLE
  ./scripts/bootstrap.ps1
#>
[CmdletBinding()]
param()
. "$PSScriptRoot/_lib.ps1"

$problems = 0
function Report([string] $name, [bool] $ok, [string] $detail, [switch] $Optional) {
  $mark = if ($ok) { 'ok  ' } elseif ($Optional) { 'warn' } else { 'FAIL' }
  $color = if ($ok) { 'Green' } elseif ($Optional) { 'Yellow' } else { 'Red' }
  Write-Host ("[{0}] {1,-14} {2}" -f $mark, $name, $detail) -ForegroundColor $color
  if (-not $ok -and -not $Optional) { $script:problems++ }
}

$envFile = Join-Path $script:Root '.env'
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $script:Root '.env.example') $envFile
  Write-Step 'Created .env from .env.example'
  Import-DotEnv
}

try { $jdk = Use-Jdk; Report 'JDK 25' $true $jdk } catch { Report 'JDK 25' $false $_.Exception.Message }
Report 'Maven wrapper' (Test-Path (Join-Path $script:Root 'mvnw')) 'mvnw'
Report 'Docker' (Test-DockerRunning) 'needed for Dev Services (Postgres) and tests'
$node = if (Test-Command 'node') { (& node --version) } else { '' }
$nodeOk = $node -match '^v(\d+)' -and [int]$Matches[1] -ge 20
Report 'Node 20+' $nodeOk $node
Report 'PowerShell 7' ($PSVersionTable.PSVersion.Major -ge 7) "running $($PSVersionTable.PSVersion); scripts also work on 5.1" -Optional
Report 'k3d' (Test-Command 'k3d') 'only for deploy-local (slice 4)' -Optional

if ($nodeOk) {
  Write-Step 'Frontend packages'
  Invoke-Npm install
}
if ($problems -gt 0) { throw "$problems required tool(s) missing" }
Write-Step 'Bootstrap done. Next: ./scripts/run.ps1'
