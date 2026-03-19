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

$repoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$resourcesDir = Get-LatestCoachDaveResourcesDir
$asarFile = Join-Path $resourcesDir 'app.asar'
$asarBackup = Join-Path $resourcesDir 'app.asar.live-translate.bak'
$legacyBackup = Join-Path $resourcesDir 'app.asar.cdd.bak'
$appDir = Join-Path $resourcesDir 'app'
$bridgeSource = Join-Path $repoRoot 'src\live-translate-bridge.js'
$extractor = Join-Path $repoRoot 'tools\extract-asar.js'
$targetBridge = Join-Path $appDir 'build\live-translate-bridge.js'
$targetMain = Join-Path $appDir 'build\main.js'
$loaderLine = "`n;require('./live-translate-bridge').install();`n"

if (-not (Test-Path $asarFile) -and -not (Test-Path $asarBackup) -and -not (Test-Path $legacyBackup)) {
    throw "No usable app.asar source was found in $resourcesDir"
}

if (-not (Get-Command codex -ErrorAction SilentlyContinue)) {
    throw 'codex command was not found in PATH.'
}

$running = Get-Process | Where-Object { $_.Path -like '*CoachDaveDelta*' } -ErrorAction SilentlyContinue
if ($running) {
    Write-Host 'Coach Dave Delta is running. Close the app before installing the patch.' -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path $asarFile) -and (Test-Path $legacyBackup) -and -not (Test-Path $asarBackup)) {
    Move-Item -LiteralPath $legacyBackup -Destination $asarFile -Force
}

if (-not (Test-Path $asarFile) -and (Test-Path $asarBackup)) {
    Copy-Item -LiteralPath $asarBackup -Destination $asarFile -Force
}

if (-not (Test-Path $asarBackup)) {
    if (Test-Path $appDir) {
        Remove-Item -LiteralPath $appDir -Recurse -Force
    }

    & node $extractor $asarFile $appDir
    Move-Item -LiteralPath $asarFile -Destination $asarBackup
} elseif (-not (Test-Path $appDir)) {
    & node $extractor $asarBackup $appDir
}

if (-not (Test-Path $appDir)) {
    throw "Extracted app folder was not found: $appDir"
}

Copy-Item -LiteralPath $bridgeSource -Destination $targetBridge -Force

$mainContent = Get-Content -LiteralPath $targetMain -Raw
if ($mainContent -notmatch [regex]::Escape("require('./live-translate-bridge').install();")) {
    Set-Content -LiteralPath $targetMain -Value ($mainContent + $loaderLine) -Encoding UTF8
}

Write-Host 'Patch installed.'
Write-Host "Detected resources directory: $resourcesDir"
$targetLanguage = if ([string]::IsNullOrWhiteSpace($env:CDD_TRANSLATE_TO)) { 'Russian' } else { $env:CDD_TRANSLATE_TO }
Write-Host "Target language: $targetLanguage"
Write-Host 'Restart Coach Dave Delta.'
