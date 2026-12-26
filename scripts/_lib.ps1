#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Shared helpers for the scripts/ contract. Dot-source it: . "$PSScriptRoot/_lib.ps1"
#>
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$script:Root = Split-Path -Parent $PSScriptRoot
$script:OnWindows = ($env:OS -eq 'Windows_NT')

function Import-DotEnv {
  $file = Join-Path $script:Root '.env'
  if (-not (Test-Path $file)) { return }
  foreach ($line in Get-Content $file) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
      $name = $Matches[1]; $value = $Matches[2]
      if (-not [Environment]::GetEnvironmentVariable($name)) {
        [Environment]::SetEnvironmentVariable($name, $value)
      }
    }
  }
}

function Get-JavaMajor([string] $javaHome) {
  $java = Join-Path $javaHome (Join-Path 'bin' ($(if ($script:OnWindows) { 'java.exe' } else { 'java' })))
  if (-not (Test-Path $java)) { return 0 }
  $release = Join-Path $javaHome 'release'
  if (Test-Path $release) {
    $line = Select-String -Path $release -Pattern 'JAVA_VERSION="(\d+)' | Select-Object -First 1
    if ($line) { return [int]$line.Matches[0].Groups[1].Value }
  }
  return 0
}

# Points JAVA_HOME at a JDK 21 or newer: JAVA_HOME_21, JAVA_HOME, then common install folders.
function Use-Jdk {
  param([int] $Minimum = 21)
  $candidates = @()
  if ($env:JAVA_HOME_21) { $candidates += $env:JAVA_HOME_21 }
  if ($env:JAVA_HOME) { $candidates += $env:JAVA_HOME }
  $roots = @((Join-Path $HOME '.jdks'), (Join-Path $HOME '.sdkman/candidates/java'),
    'C:\Program Files\Java', 'C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Amazon Corretto',
    'C:\Program Files\Microsoft', '/usr/lib/jvm', '/Library/Java/JavaVirtualMachines')
  foreach ($r in $roots) {
    if (Test-Path $r) {
      $candidates += Get-ChildItem -Directory $r | ForEach-Object {
        $home2 = Join-Path $_.FullName 'Contents/Home'
        if (Test-Path $home2) { $home2 } else { $_.FullName }
      }
    }
  }
  foreach ($c in $candidates) {
    if ((Get-JavaMajor $c) -ge $Minimum) {
      $env:JAVA_HOME = $c
      return $c
    }
  }
  throw "No JDK $Minimum or newer found. Install one (e.g. Temurin or Corretto 21) or set JAVA_HOME_21 in .env."
}

function Invoke-Mvnw {
  $mvnw = if ($script:OnWindows) { Join-Path $script:Root 'mvnw.cmd' } else { Join-Path $script:Root 'mvnw' }
  Push-Location $script:Root
  try {
    & $mvnw -B @args
    if ($LASTEXITCODE -ne 0) { throw "mvnw $args failed with exit code $LASTEXITCODE" }
  } finally { Pop-Location }
}

# Runs npm in frontend/ with the given arguments.
function Invoke-Npm {
  $npm = if ($script:OnWindows) { 'npm.cmd' } else { 'npm' }
  Push-Location (Join-Path $script:Root 'frontend')
  try {
    & $npm @args
    if ($LASTEXITCODE -ne 0) { throw "npm $args failed with exit code $LASTEXITCODE" }
  } finally { Pop-Location }
}

# True when a `node --version` string meets the floor of jsdom 31, the Vitest environment:
# ^22.22.2 || ^24.15.0 || >=26.0.0 (the same range as "engines" in frontend/package.json).
function Test-NodeSupported([string] $version) {
  if ($version -notmatch '^v?(\d+)\.(\d+)\.(\d+)') { return $false }
  $v = [version]"$($Matches[1]).$($Matches[2]).$($Matches[3])"
  switch ($v.Major) {
    22 { return $v -ge [version]'22.22.2' }
    24 { return $v -ge [version]'24.15.0' }
    default { return $v.Major -ge 26 }
  }
}

function Test-Command([string] $name) {
  return [bool](Get-Command $name -ErrorAction SilentlyContinue)
}

function Test-DockerRunning {
  if (-not (Test-Command 'docker')) { return $false }
  & docker info --format '{{.ServerVersion}}' *> $null
  return ($LASTEXITCODE -eq 0)
}

# The Dev Services Postgres of this service (database "timetable"), or $null.
function Get-DevDatabaseContainer {
  if (-not (Test-DockerRunning)) { return $null }
  $ids = & docker ps -q --filter 'label=io.quarkus.devservice.launch-mode=DEVELOPMENT' --filter 'ancestor=postgres:17-alpine'
  foreach ($id in $ids) {
    $envs = & docker inspect $id --format '{{range .Config.Env}}{{println .}}{{end}}'
    if ($envs -contains 'POSTGRES_DB=timetable') { return $id }
  }
  return $null
}

function Test-PortFree([int] $port) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient('localhost', $port)
    $client.Close()
    return $false
  } catch {
    return $true
  }
}

function Write-Step([string] $text) {
  Write-Host "==> $text" -ForegroundColor Cyan
}

Import-DotEnv
