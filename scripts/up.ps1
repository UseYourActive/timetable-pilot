#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Prepares local dependencies. Postgres is started by Quarkus Dev Services when the backend runs,
  so this checks Docker and pulls the image ahead of time.
.EXAMPLE
  ./scripts/up.ps1
#>
[CmdletBinding()]
param()
. "$PSScriptRoot/_lib.ps1"

if (-not (Test-DockerRunning)) { throw 'Docker is not running. Start Docker Desktop and retry.' }
Write-Step 'Pulling postgres:17-alpine (used by Quarkus Dev Services)'
& docker pull postgres:17-alpine
if ($LASTEXITCODE -ne 0) { throw 'docker pull failed' }
Write-Step 'Local dependencies ready'
