$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$python = [string]((Get-Content -LiteralPath "$root\.env.final" -Encoding UTF8 | Where-Object { $_ -match '^VIDEO_PYTHON=' }) -replace '^VIDEO_PYTHON=', '')
$python = $python.Trim("'").Trim('"')
if (-not $python -or !(Test-Path -LiteralPath $python)) { throw 'Set VIDEO_PYTHON, VIDEO_FFMPEG, VIDEO_WHISPER_MODEL in .env.final first.' }
$runtime = Join-Path $root '.final-runtime'
New-Item -ItemType Directory -Force -Path $runtime | Out-Null
$script = Join-Path $root 'services\media-service\worker.py'
if (Test-Path "$runtime\worker.pid") {
    $workerId = [int](Get-Content "$runtime\worker.pid")
    $active = Get-CimInstance Win32_Process -Filter "ProcessId=$workerId" -ErrorAction SilentlyContinue
    if ($active -and $active.CommandLine.Contains($script)) { Write-Host 'media-service already running'; return }
}
$proc = Start-Process -FilePath $python -ArgumentList '-u', ('"' + $script + '"') -WorkingDirectory $root -PassThru -WindowStyle Hidden -RedirectStandardOutput "$runtime\worker.log" -RedirectStandardError "$runtime\worker-error.log"
Set-Content -LiteralPath "$runtime\worker.pid" -Value $proc.Id -Encoding ascii
Start-Sleep -Seconds 3
if ($proc.HasExited) { throw 'Worker exited. Check .final-runtime/worker-error.log' }
Write-Host "media-service process $($proc.Id)"
