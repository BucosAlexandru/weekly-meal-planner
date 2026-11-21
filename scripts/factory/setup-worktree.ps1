<#
  Windows counterpart of setup-worktree.sh: creates the dedicated, persistent
  factory worktree used by the (supervised or scheduled) worker.

    powershell -ExecutionPolicy Bypass -File scripts\factory\setup-worktree.ps1 -Source <branch> [-Target <dir>] [-Branch factory/v3]

  - Target defaults to a sibling of the main checkout: ..\weekly-meal-planner-factory
  - Local only: no fetch, no push. Refuses to touch an existing directory or branch.
  - node_modules is linked with a directory junction (mklink /J): no admin rights
    or Developer Mode needed, unlike `ln -s` in Git Bash (which silently copies).
  - The source branch must not contain the junk file '.gitignorees\' (removed in
    31f5bb228b): Windows cannot check it out and `git worktree add` aborts.
#>
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [string]$Target,
  [string]$Branch = 'factory/v3'
)
$ErrorActionPreference = 'Stop'

if ($Branch -in @('main', 'master')) { throw "refusing to use $Branch as factory branch" }

$common = (git rev-parse --path-format=absolute --git-common-dir).Trim()
$mainRoot = Split-Path -Parent $common
if (-not $Target) { $Target = Join-Path (Split-Path -Parent $mainRoot) 'weekly-meal-planner-factory' }
if (Test-Path $Target) { throw "target $Target already exists - refusing" }
git rev-parse --verify --quiet "refs/heads/$Branch" | Out-Null
if ($LASTEXITCODE -eq 0) { throw "branch $Branch already exists - refusing" }
git rev-parse --verify --quiet "$Source^{commit}" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "unknown source branch $Source" }
$junk = git ls-tree --name-only $Source -- '.gitignorees\'
if ($junk) { throw "source $Source still contains '.gitignorees\' - not checkable on Windows" }

git worktree add -q -b $Branch $Target $Source
if ($LASTEXITCODE -ne 0) { throw 'git worktree add failed' }

# Reuse the main checkout's dependencies (no network install).
$nm = Join-Path $mainRoot 'node_modules'
if ((Test-Path $nm) -and -not (Test-Path (Join-Path $Target 'node_modules'))) {
  cmd /c mklink /J "$(Join-Path $Target 'node_modules')" "$nm" | Out-Null
}

# Harness-level guardrails (deny push/merge/deploy/secrets, deny the PowerShell tool).
New-Item -ItemType Directory -Force (Join-Path $Target '.claude') | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'factory-settings.local.json') (Join-Path $Target '.claude\settings.local.json')

Push-Location $Target
try {
  node scripts/factory/factory.mjs bind --branch $Branch
  git add docs/autonomous/AUTONOMOUS_STATE.json
  git commit -q -m "factory: bind to $Branch"
  node scripts/factory/factory.mjs validate
  node scripts/factory/check-permissions.mjs .claude/settings.local.json
} finally { Pop-Location }

Write-Host ""
Write-Host "Factory worktree ready: $Target (branch $Branch)"
