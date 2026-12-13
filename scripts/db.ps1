#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Database one-offs against the local Dev Services Postgres (the backend must be running).
.PARAMETER Command
  migrate  - Flyway runs at backend start; prints the applied migrations
  reset    - drops all data and restarts the schema (the backend re-migrates on next start)
  seed     - imports data/ai-sit.json through the API
  agent-role - creates the read-only agent_ro role (blueprint section 9)
.EXAMPLE
  ./scripts/db.ps1 seed
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][ValidateSet('migrate', 'reset', 'seed', 'agent-role')] [string] $Command,
  [string] $AgentPassword = 'agent_ro_local'
)
. "$PSScriptRoot/_lib.ps1"

$port = if ($env:QUARKUS_HTTP_PORT) { $env:QUARKUS_HTTP_PORT } else { '8090' }

function Get-DevDb {
  $id = & docker ps -q --filter 'label=quarkus-dev-service-postgresql' | Select-Object -First 1
  if (-not $id) { throw 'No Dev Services Postgres is running. Start the backend with ./scripts/run.ps1.' }
  return $id
}

function Invoke-Psql([string] $sql) {
  $id = Get-DevDb
  & docker exec $id psql -U quarkus -d quarkus -v ON_ERROR_STOP=1 -c $sql
  if ($LASTEXITCODE -ne 0) { throw 'psql failed' }
}

switch ($Command) {
  'migrate' { Invoke-Psql 'SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank' }
  'reset' { Invoke-Psql 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'; Write-Step 'Schema dropped; restart the backend to migrate' }
  'seed' {
    $body = [System.IO.File]::ReadAllBytes((Join-Path $script:Root 'data/ai-sit.json'))
    $dataset = Invoke-RestMethod -Method Post -Uri "http://localhost:$port/api/datasets?name=ai-sit.json" `
      -ContentType 'application/json; charset=utf-8' -Body $body
    Write-Step "Imported dataset $($dataset.id)"
  }
  'agent-role' {
    Invoke-Psql @"
DO `$`$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'agent_ro') THEN
    CREATE ROLE agent_ro LOGIN PASSWORD '$AgentPassword' NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END `$`$;
ALTER ROLE agent_ro SET default_transaction_read_only = on;
ALTER ROLE agent_ro SET statement_timeout = '15s';
GRANT CONNECT ON DATABASE quarkus TO agent_ro;
GRANT USAGE ON SCHEMA public TO agent_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO agent_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO agent_ro;
"@
    Write-Step 'agent_ro ready (read-only)'
  }
}
