#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Smoke checks against an environment: health, contract and the time grid.
.PARAMETER Env
  local (default) or a base URL.
.EXAMPLE
  ./scripts/smoke.ps1 -Env local
#>
[CmdletBinding()]
param([string] $Env = 'local')
. "$PSScriptRoot/_lib.ps1"

$port = if ($env:QUARKUS_HTTP_PORT) { $env:QUARKUS_HTTP_PORT } else { '8095' }
$base = if ($Env -eq 'local') { "http://localhost:$port" } else { $Env.TrimEnd('/') }
$health = Invoke-RestMethod "$base/q/health/ready"
if ($health.status -ne 'UP') { throw "Health is $($health.status)" }
$grid = Invoke-RestMethod "$base/api/time-grid"
if ($grid.hours.Count -ne 13) { throw "Expected 13 academic hours, got $($grid.hours.Count)" }
Invoke-WebRequest "$base/q/openapi" -UseBasicParsing | Out-Null
Write-Step "Smoke checks passed against $base"
