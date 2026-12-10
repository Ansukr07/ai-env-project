$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

$venvPython = Join-Path $repoRoot "generator\.venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) {
  throw "Run .\scripts\setup.ps1 first to install the FastAPI test dependencies."
}

Push-Location $repoRoot
try {
  pnpm --filter campus-green-quiz-api test
  if ($LASTEXITCODE -ne 0) { throw "Express API tests failed." }

  Push-Location (Join-Path $repoRoot "generator")
  try {
    & $venvPython -m unittest discover -s tests -v
    if ($LASTEXITCODE -ne 0) { throw "FastAPI generator tests failed." }
  }
  finally { Pop-Location }

  pnpm run build
  if ($LASTEXITCODE -ne 0) { throw "Frontend production build failed." }
  Write-Output "All API, generator, and frontend checks passed. Persistence is not verified by this script; run the live smoke checks against MongoDB."
}
finally { Pop-Location }
