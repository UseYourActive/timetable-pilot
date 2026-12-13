#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Runs all code generation: OpenAPI (JAX-RS interfaces and DTOs), jOOQ (from the Flyway
  migrations) and the TypeScript client of the frontend.
.EXAMPLE
  ./scripts/gen.ps1
#>
[CmdletBinding()]
param()
. "$PSScriptRoot/_lib.ps1"

Use-Jdk | Out-Null
Write-Step 'OpenAPI and jOOQ code generation'
Invoke-Mvnw -q install -pl timetable-api -DskipTests
Invoke-Mvnw -q generate-sources -pl timetable-app

$frontend = Join-Path $script:Root 'frontend'
if (Test-Path (Join-Path $frontend 'package.json')) {
  if (-not (Test-Path (Join-Path $frontend 'node_modules'))) { Invoke-Npm ci }
  Write-Step 'TypeScript client from the OpenAPI contract'
  Invoke-Npm run gen
}
Write-Step 'Generated'
