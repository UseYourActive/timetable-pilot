#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Diagnoses a broken local setup: toolchain, Docker, ports, running processes and their logs.
.EXAMPLE
  ./scripts/doctor.ps1
#>
[CmdletBinding()]
param()
. "$PSScriptRoot/_lib.ps1"

try { Write-Host "JDK       $(Use-Jdk)" } catch { Write-Host "JDK       MISSING: $($_.Exception.Message)" -ForegroundColor Red }
Write-Host "Docker    $(if (Test-DockerRunning) { 'running' } else { 'NOT RUNNING' })"
Write-Host "Node      $(if (Test-Command 'node') { & node --version } else { 'MISSING' })"
Write-Host "PowerShell $($PSVersionTable.PSVersion)"
$backendPort = if ($env:QUARKUS_HTTP_PORT) { [int]$env:QUARKUS_HTTP_PORT } else { 8090 }
$frontendPort = if ($env:FRONTEND_PORT) { [int]$env:FRONTEND_PORT } else { 5173 }
foreach ($port in $backendPort, $frontendPort) {
  $busy = $false
  try { $client = New-Object System.Net.Sockets.TcpClient('localhost', $port); $client.Close(); $busy = $true } catch { }
  Write-Host ("Port {0,-5} {1}" -f $port, $(if ($busy) { 'in use' } else { 'free' }))
}
$runDir = Join-Path $script:Root '.run'
foreach ($name in 'backend', 'frontend') {
  $log = Join-Path $runDir "$name.log"
  if (Test-Path $log) {
    Write-Host "--- last lines of $log" -ForegroundColor Cyan
    Get-Content $log -Tail 15
  }
}
