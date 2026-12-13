#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Stops what run.ps1 started (backend, frontend) and removes the Dev Services Postgres container.
.EXAMPLE
  ./scripts/down.ps1
#>
[CmdletBinding()]
param()
. "$PSScriptRoot/_lib.ps1"

$runDir = Join-Path $script:Root '.run'
foreach ($name in 'backend', 'frontend') {
  $pidFile = Join-Path $runDir "$name.pid"
  if (Test-Path $pidFile) {
    $processId = [int](Get-Content $pidFile)
    if (Get-Process -Id $processId -ErrorAction SilentlyContinue) {
      Write-Step "Stopping $name (pid $processId)"
      if ($script:OnWindows) { & taskkill /PID $processId /T /F | Out-Null } else { Stop-Process -Id $processId -Force }
    }
    Remove-Item $pidFile
  }
}
$db = Get-DevDatabaseContainer
if ($db) {
  Write-Step 'Removing the Dev Services Postgres of this service'
  & docker rm -f $db | Out-Null
}
Write-Step 'Stopped'
