#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Runs the service locally: the backend in Quarkus dev mode (Postgres through Dev Services) and the
  frontend dev server. Imports data/ai-sit.json and starts a solver run, so a timetable can be
  browsed right away.
.PARAMETER NoDemo
  Do not import the sample data or start a solver run.
.PARAMETER Dataset
  The perfokarta export to import (default data/ai-sit.json). data/umo/zimen-export.json is the
  whole university, rebuilt from the official timetables (give it a longer time limit).
.PARAMETER TimeLimitSeconds
  Solver time limit of the demo run.
.PARAMETER BackendOnly
  Start only the backend.
.PARAMETER Wait
  Keep the script running and stop both processes on Ctrl+C.
.EXAMPLE
  ./scripts/run.ps1
#>
[CmdletBinding()]
param(
  [switch] $NoDemo,
  [string] $Dataset = 'data/ai-sit.json',
  [int] $TimeLimitSeconds = 60,
  [switch] $BackendOnly,
  [switch] $Wait
)
. "$PSScriptRoot/_lib.ps1"

$backendPort = if ($env:QUARKUS_HTTP_PORT) { [int]$env:QUARKUS_HTTP_PORT } else { 8095 }
$frontendPort = if ($env:FRONTEND_PORT) { [int]$env:FRONTEND_PORT } else { 5173 }
$runDir = Join-Path $script:Root '.run'
New-Item -ItemType Directory -Force $runDir | Out-Null

function Wait-Http([string] $url, [int] $seconds, [string] $what) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    try {
      $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5
      if ($response.StatusCode -lt 500) { return }
    } catch { Start-Sleep -Seconds 2 }
  }
  throw "$what did not answer at $url within $seconds s (see $runDir)"
}

# POSTs JSON and parses the answer as UTF-8 (Invoke-RestMethod on PowerShell 5.1 guesses the encoding).
function Invoke-JsonPost([string] $url, [byte[]] $body) {
  $response = Invoke-WebRequest -Method Post -Uri $url -ContentType 'application/json; charset=utf-8' `
    -Body $body -UseBasicParsing -TimeoutSec 600
  $reader = New-Object System.IO.StreamReader($response.RawContentStream, [System.Text.Encoding]::UTF8)
  return ($reader.ReadToEnd() | ConvertFrom-Json)
}

function Start-Logged([string] $name, [string] $file, [string[]] $arguments, [string] $dir) {
  $log = Join-Path $runDir "$name.log"
  $err = Join-Path $runDir "$name.err.log"
  $process = Start-Process -FilePath $file -ArgumentList $arguments -WorkingDirectory $dir `
    -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -NoNewWindow
  Set-Content -Path (Join-Path $runDir "$name.pid") -Value $process.Id
  Write-Step "$name started (pid $($process.Id)), log: $log"
  return $process
}

if (-not (Test-DockerRunning)) { throw 'Docker is not running: Dev Services needs it for Postgres.' }
if (-not (Test-PortFree $backendPort)) {
  throw "Port $backendPort is in use by another process. Set QUARKUS_HTTP_PORT in .env to a free port, or stop it (./scripts/down.ps1 stops a previous run)."
}
if (-not $BackendOnly -and -not (Test-PortFree $frontendPort)) {
  throw "Port $frontendPort is in use. Set FRONTEND_PORT in .env to a free port."
}
$jdk = Use-Jdk
Write-Step "JDK: $jdk"

Write-Step 'Building the API contract module'
Invoke-Mvnw -q install -DskipTests -pl timetable-api,timetable-render,timetable-requests -am

$mvnw = if ($script:OnWindows) { Join-Path $script:Root 'mvnw.cmd' } else { Join-Path $script:Root 'mvnw' }
$backend = Start-Logged 'backend' $mvnw @('-B', '-pl', 'timetable-app', 'quarkus:dev',
  '-Dquarkus.console.enabled=false', "-Dquarkus.http.port=$backendPort", '-Ddebug=false') $script:Root
Write-Step "Waiting for the backend on port $backendPort (first start pulls Postgres)"
Wait-Http "http://localhost:$backendPort/api/time-grid" 300 'Backend'

if (-not $NoDemo) {
  Write-Step "Importing $Dataset"
  $body = [System.IO.File]::ReadAllBytes((Join-Path $script:Root $Dataset))
  $name = [uri]::EscapeDataString((Split-Path -Leaf $Dataset))
  $imported = Invoke-JsonPost "http://localhost:$backendPort/api/datasets?name=$name" $body
  Write-Step "Dataset $($imported.id): $($imported.lessons) weekly classes, $($imported.courseProjects) course projects"
  $request = @{ datasetId = $imported.id; timeLimitSeconds = $TimeLimitSeconds } | ConvertTo-Json
  $run = Invoke-JsonPost "http://localhost:$backendPort/api/timetables" ([System.Text.Encoding]::UTF8.GetBytes($request))
  Write-Step "Solving timetable $($run.id) for $TimeLimitSeconds s"
}

$frontend = $null
if (-not $BackendOnly) {
  $frontendDir = Join-Path $script:Root 'frontend'
  if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) { Invoke-Npm ci }
  Invoke-Npm run gen
  $npm = if ($script:OnWindows) { 'npm.cmd' } else { 'npm' }
  $env:VITE_BACKEND_URL = "http://localhost:$backendPort"
  $frontend = Start-Logged 'frontend' $npm @('run', 'dev', '--', '--port', "$frontendPort", '--strictPort') $frontendDir
  Wait-Http "http://localhost:$frontendPort/" 120 'Frontend'
}

Write-Host ''
Write-Host "Backend   http://localhost:$backendPort   (OpenAPI: /q/openapi, Swagger UI: /q/swagger-ui)" -ForegroundColor Green
if ($frontend) { Write-Host "Frontend  http://localhost:$frontendPort" -ForegroundColor Green }
Write-Host 'Stop with ./scripts/down.ps1' -ForegroundColor Green

if ($Wait) {
  try { Wait-Process -Id $backend.Id } finally { & (Join-Path $PSScriptRoot 'down.ps1') }
}
