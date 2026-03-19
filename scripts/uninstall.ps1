$ErrorActionPreference = 'Stop'

function Get-LatestCoachDaveResourcesDir {
    $baseDir = Join-Path $env:LOCALAPPDATA 'CoachDaveDelta'
    if (-not (Test-Path $baseDir)) {
        throw "CoachDaveDelta base directory was not found: $baseDir"
    }

    $appDir = Get-ChildItem -Path $baseDir -Directory -Filter 'app-*' |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1

    if (-not $appDir) {
        throw "No CoachDaveDelta app-* directory was found under $baseDir"
    }

    $resourcesDir = Join-Path $appDir.FullName 'resources'
    if (-not (Test-Path $resourcesDir)) {
        throw "Resources directory was not found: $resourcesDir"
    }

    return $resourcesDir
}

$resourcesDir = Get-LatestCoachDaveResourcesDir
$asarFile = Join-Path $resourcesDir 'app.asar'
$asarBackup = Join-Path $resourcesDir 'app.asar.live-translate.bak'
$legacyBackup = Join-Path $resourcesDir 'app.asar.cdd.bak'
$appDir = Join-Path $resourcesDir 'app'

$running = Get-Process | Where-Object { $_.Path -like '*CoachDaveDelta*' } -ErrorAction SilentlyContinue
if ($running) {
    Write-Host 'Coach Dave Delta is running. Close the app before uninstalling the patch.' -ForegroundColor Yellow
    exit 1
}

if (Test-Path $appDir) {
    Remove-Item -LiteralPath $appDir -Recurse -Force
}

if (Test-Path $asarBackup) {
    Move-Item -LiteralPath $asarBackup -Destination $asarFile -Force
} elseif (Test-Path $legacyBackup) {
    Move-Item -LiteralPath $legacyBackup -Destination $asarFile -Force
}

Write-Host 'Patch removed.'
