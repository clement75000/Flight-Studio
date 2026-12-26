# Checks a built Hangar zip as Windows would run it: every program in it signed, the app starting the way hangar.json
# says, and its pairing answering. CI runs it after `pnpm run package`.
param([Parameter(Mandatory)][string]$Zip)
$ErrorActionPreference = 'Stop'
$temp = Join-Path ([IO.Path]::GetTempPath()) "flight studio $([guid]::NewGuid())"
Expand-Archive -LiteralPath $Zip -DestinationPath $temp

# Smart App Control runs signed programs: Node's is, and there must be no other.
$programs = @(Get-ChildItem -LiteralPath $temp -Recurse -File | Where-Object { $_.Extension -in '.exe', '.dll', '.node' })
if ($programs.Count -lt 1) { throw 'No program in the zip: is node.exe there?' }
foreach ($p in $programs) {
    $s = Get-AuthenticodeSignature -LiteralPath $p.FullName
    if ($s.Status -ne 'Valid') { throw "$($p.Name) is not signed ($($s.Status)): Smart App Control would block it." }
}
"signed: $($programs.Count) programs"

$run = (Get-Content -LiteralPath (Join-Path $temp 'hangar.json') -Raw | ConvertFrom-Json).run
$pairing = (Get-Content -LiteralPath (Join-Path $temp 'hangar.json') -Raw | ConvertFrom-Json).pairing.path
$env:FS_PORT = $run.env.FS_PORT.Replace('{port}', "$($run.port)")
$env:FS_DATA = Join-Path $temp 'data'
$env:FS_MOCK = '1' # the pretend network is this computer only
$out = Join-Path $temp 'out.txt'
$app = Start-Process (Join-Path $temp $run.command) $run.args -WorkingDirectory $temp -PassThru -RedirectStandardOutput $out -RedirectStandardError "$out.err"
try {
    $url = $null
    foreach ($i in 1..60) {
        Start-Sleep -Milliseconds 500
        $line = Get-Content -LiteralPath $out -ErrorAction SilentlyContinue | Where-Object { $_ -match $run.ready.output } | Select-Object -First 1
        if ($line -match $run.ready.output) { $url = $Matches[1]; break }
    }
    if (-not $url) { throw "The app did not start: $(Get-Content -LiteralPath "$out.err" -Raw)" }
    Invoke-WebRequest $url -UseBasicParsing -SessionVariable session | Out-Null
    $origin = ([uri]$url).GetLeftPart('Authority')
    function Ask($method, $body) {
        $more = if ($body) { @{ Body = $body; ContentType = 'application/json' } } else { @{} }
        (Invoke-WebRequest "$origin$pairing" -Method $method -Headers @{ Origin = $origin } -WebSession $session -UseBasicParsing @more).Content | ConvertFrom-Json
    }
    if ((Ask GET).on) { throw 'Devices are let in before anyone asked.' }
    if (-not (Ask PUT '{"on":true}').on) { throw 'Devices are not let in.' }
    if ((Ask POST '{"code":true}').code.digits -notmatch '^\d{6}$') { throw 'No pairing code.' }
    if ((Ask PUT '{"on":false}').on) { throw 'Devices are still let in.' }
    'started: the page opens and devices can be paired'
} finally {
    Stop-Process -Id $app.Id -ErrorAction SilentlyContinue
    Start-Sleep 1
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
