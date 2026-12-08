$ErrorActionPreference = "Stop"

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  throw "pnpm is required. Install Node.js and enable pnpm with corepack first."
}
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
  throw "Python 3.12 or newer is required to run the FastAPI service."
}

Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  pnpm install --frozen-lockfile
  if ($LASTEXITCODE -ne 0) { throw "JavaScript dependency installation failed." }

  $venvPython = Join-Path $PSScriptRoot "..\generator\.venv\Scripts\python.exe"
  if (-not (Test-Path $venvPython)) {
    python -m venv (Join-Path $PSScriptRoot "..\generator\.venv")
    if ($LASTEXITCODE -ne 0) { throw "FastAPI virtual environment creation failed." }
  }
  & $venvPython -m pip install -r (Join-Path $PSScriptRoot "..\generator\requirements.txt")
  if ($LASTEXITCODE -ne 0) { throw "FastAPI dependency installation failed." }

  Write-Output "Setup complete. Start the web, API, and generator using the commands in README.md."
}
finally {
  Pop-Location
}
