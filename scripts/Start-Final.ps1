param([switch]$Build, [switch]$SkipMedia, [switch]$LiveModel, [switch]$DemoMode)
if ($LiveModel -and $DemoMode) { throw 'Choose either -LiveModel or -DemoMode.' }
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
function Confirm-FinalStep([string]$stage) {
    if ($LASTEXITCODE -ne 0) { throw "$stage failed (exit $LASTEXITCODE)" }
}
$mode = if ($DemoMode) { '--demo' } else { '--live' }
node scripts/use-local-model.mjs $mode --check
Confirm-FinalStep 'Check model configuration'
$running = $false
try {
    docker info --format '{{.ServerVersion}}' 2>$null
    $running = $LASTEXITCODE -eq 0
} catch { $running = $false }
if (!$running) {
    docker desktop start --timeout 150
    Confirm-FinalStep 'Docker Desktop'
}
node scripts/init-final.mjs
Confirm-FinalStep 'Initialize local configuration'
node scripts/check-upgrade.mjs
Confirm-FinalStep 'Check original volumes and database settings'
docker compose up -d nacos user-db course-db task-db rabbitmq
Confirm-FinalStep 'Infrastructure'
node scripts/init-final.mjs --nacos
Confirm-FinalStep 'Nacos login'
$services = @('user','course','task','note')
foreach ($name in $services) {
    if (!(Test-Path "services/$name-service/target/courselens-$name-service-0.0.1-SNAPSHOT.jar")) { $Build = $true }
}
if ($Build) {
    if (!$env:JAVA_HOME -and (Test-Path 'D:\study\jdk-25\jdk-25.0.4.1+1')) { $env:JAVA_HOME = 'D:\study\jdk-25\jdk-25.0.4.1+1' }
    foreach ($name in $services) {
        Push-Location "services/$name-service"
        try { & .\mvnw.cmd -B -ntp package; Confirm-FinalStep "Maven $name" }
        finally { Pop-Location }
    }
    node --test frontend/server.test.mjs scripts/verify-final-model.test.mjs scripts/check-upgrade.test.mjs
    Confirm-FinalStep 'Workbench tests'
    docker compose build
    Confirm-FinalStep 'Container images'
}
node scripts/use-local-model.mjs $mode
Confirm-FinalStep 'Start services'
if (!$SkipMedia) {
    & .\scripts\Start-Media.ps1
    node scripts/monitor-check.mjs --wait
    Confirm-FinalStep 'Monitor readiness'
}
$verify = @($mode)
if ($SkipMedia) { $verify += '--skip-media' }
node scripts/verify-final-model.mjs @verify
Confirm-FinalStep 'Verify workbench model'
Write-Host 'CourseLens http://127.0.0.1:28090/ | Accounts in .final-login.json'
Write-Host 'Grafana http://127.0.0.1:23000/d/cl-system | http://127.0.0.1:23000/d/cl-jobs'
