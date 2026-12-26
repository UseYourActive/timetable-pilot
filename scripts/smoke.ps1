#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Smoke checks against an environment: health, contract and the time grid.
.DESCRIPTION
  -Env local checks the server started by run.ps1. -Env stack checks the Docker Compose stack
  through the client container: it loads the client page and calls the API through the client.
  -Persist (stack only) imports the sample, restarts the stack with `docker compose down` and
  `up`, and checks that the dataset is still there.
.PARAMETER Env
  local (default), stack, or a base URL.
.EXAMPLE
  ./scripts/smoke.ps1 -Env local
.EXAMPLE
  ./scripts/smoke.ps1 -Env stack -Persist
#>
[CmdletBinding()]
param([string] $Env = 'local', [switch] $Persist)
. "$PSScriptRoot/_lib.ps1"
Import-DotEnv

$port = if ($env:QUARKUS_HTTP_PORT) { $env:QUARKUS_HTTP_PORT } else { '8095' }
$clientPort = if ($env:CLIENT_PORT) { $env:CLIENT_PORT } else { '8088' }
$base = switch ($Env) {
  'local' { "http://localhost:$port" }
  'stack' { "http://localhost:$clientPort" }
  default { $Env.TrimEnd('/') }
}

function Test-Api([string] $url) {
  $health = Invoke-RestMethod "$url/q/health/ready"
  if ($health.status -ne 'UP') { throw "Health is $($health.status)" }
  $grid = Invoke-RestMethod "$url/api/time-grid"
  if ($grid.hours.Count -ne 13) { throw "Expected 13 academic hours, got $($grid.hours.Count)" }
  Invoke-WebRequest "$url/q/openapi" -UseBasicParsing | Out-Null
}

if ($Env -eq 'stack') {
  # The client page is the built app, not an nginx error page.
  $page = Invoke-WebRequest "$base/" -UseBasicParsing
  if ($page.Content -notmatch '<div id="root"') { throw "The client page at $base is not the app" }
  # A deep link loads the app too (single-page routing).
  Invoke-WebRequest "$base/timetables/any" -UseBasicParsing | Out-Null
}
Test-Api $base

if ($Persist) {
  if ($Env -ne 'stack') { throw '-Persist needs -Env stack' }
  $sample = Join-Path $script:Root 'data/ai-sit.json'
  $name = "smoke-$([guid]::NewGuid())"
  $created = Invoke-RestMethod -Method Post -Uri "$base/api/datasets?name=$name" `
    -ContentType 'application/json; charset=utf-8' -InFile $sample
  Write-Step "Imported dataset $($created.id); restarting the stack"
  Push-Location $script:Root
  try {
    docker compose down
    if ($LASTEXITCODE -ne 0) { throw 'docker compose down failed' }
    docker compose up -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'docker compose up failed' }
  } finally { Pop-Location }
  $datasets = @(Invoke-RestMethod "$base/api/datasets")
  if (-not ($datasets | Where-Object { $_.id -eq $created.id })) {
    throw "Dataset $($created.id) is gone after docker compose down and up"
  }
  Write-Step "Dataset $($created.id) survived docker compose down and up"
}
Write-Step "Smoke checks passed against $base"
