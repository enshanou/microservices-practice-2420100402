$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root
$workerFile = Join-Path $root '.final-runtime\worker.pid'
if (Test-Path -LiteralPath $workerFile) {
    $workerId = [int](Get-Content -LiteralPath $workerFile)
    $active = Get-CimInstance Win32_Process -Filter "ProcessId=$workerId" -ErrorAction SilentlyContinue
    $script = Join-Path $root 'services\media-service\worker.py'
    if ($active -and $active.Name -match '^python' -and $active.CommandLine.Contains($script)) {
        Stop-Process -Id $workerId
    }
}
docker compose --env-file .env.final -f compose.final.yaml stop
if ($LASTEXITCODE -ne 0) {throw 'Compose stop failed'}
