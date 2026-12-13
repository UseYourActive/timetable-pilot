#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Runs every test level this service owns.
.DESCRIPTION
  Default: static checks (Spotless, Error Prone + NullAway, ArchUnit), unit tests, @QuarkusTest
  component tests, JaCoCo coverage gate, the black-box tests in timetable-it, and the frontend
  type check and unit tests.
.PARAMETER Fast
  Static checks and unit tests only (no Docker needed).
.PARAMETER Mutation
  Also run PIT mutation testing on control code (80% threshold).
.PARAMETER E2E
  End-to-end journeys (the -e2e module arrives with deployment, slice 4).
.PARAMETER Perf
  Performance tests (the -perf module arrives with deployment, slice 4).
.PARAMETER Env
  Target environment for -E2E and -Perf.
.PARAMETER SkipFrontend
  Skip the frontend checks.
.EXAMPLE
  ./scripts/test.ps1 -Fast
#>
[CmdletBinding()]
param(
  [switch] $Fast,
  [switch] $Mutation,
  [switch] $E2E,
  [switch] $Perf,
  [string] $Env = 'local',
  [switch] $SkipFrontend
)
. "$PSScriptRoot/_lib.ps1"

if ($E2E -or $Perf) {
  throw "The -e2e and -perf modules are not part of slice 1 (see PROGRESS.md). Env: $Env"
}

$jdk = Use-Jdk
Write-Step "JDK: $jdk"

$goals = @('install')
$profiles = @()
if ($Fast) { $profiles += 'fast' }
if ($Mutation) { $profiles += 'mutation' }
$mvnArgs = @() + $goals
if ($profiles.Count -gt 0) { $mvnArgs += "-P$($profiles -join ',')" }
if (-not $Fast -and -not (Test-DockerRunning)) {
  throw 'Docker is not running: component and integration tests need it (or use -Fast).'
}

Write-Step "Backend: mvnw $($mvnArgs -join ' ')"
Invoke-Mvnw @mvnArgs

if (-not $SkipFrontend) {
  $frontend = Join-Path $script:Root 'frontend'
  if (Test-Path (Join-Path $frontend 'package.json')) {
    if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
      Write-Step 'Frontend: npm ci'
      Invoke-Npm ci
    }
    Write-Step 'Frontend: generate client, type check, lint and unit tests'
    Invoke-Npm run gen
    Invoke-Npm run typecheck
    Invoke-Npm run test
    if (-not $Fast) {
      Invoke-Npm run build
    }
  }
}
Write-Step 'All tests passed'
