# Starts Flight-Studio.
#   .\start.ps1        builds the app, runs it and opens its page (:4480)
#   .\start.ps1 dev    from source, reloading, with the real simulator and Claude (:5480)
#   .\start.ps1 mock   from source, reloading, with a pretend simulator, skills and Claude (:5490)
param(
  [ValidateSet('dev', 'mock')]
  [string]$Mode
)

$code = 1
Push-Location $PSScriptRoot
try {
  if (-not (Test-Path node_modules)) {
    Write-Host 'The packages are not installed yet. Run "npx pnpm install" here, then try again.'
  }
  elseif ($Mode -eq 'dev') {
    node scripts/dev.mjs
    $code = $LASTEXITCODE
  }
  elseif ($Mode -eq 'mock') {
    node scripts/dev.mjs --mock
    $code = $LASTEXITCODE
  }
  else {
    node scripts/build.mjs
    $code = $LASTEXITCODE
    if ($code -eq 0) {
      node dist/server.js --open
      $code = $LASTEXITCODE
    }
  }
}
finally {
  Pop-Location
}
exit $code
