# Turns on hourly auto-tracking: saves your Battle.net API key, tests it, and schedules the collector
#   -Schedule  only (re)create the hourly task, keep the saved key
param([switch]$Schedule)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$MT_Home = $here; . (Join-Path $here 'common.ps1')
if (-not $Schedule) {
Write-Host ''
Write-Host '  MIDAS TERMINAL - hourly auto-tracking' -ForegroundColor Yellow
Write-Host '  Pulls your auction house from Blizzard''s official API every hour - no in-game scanning needed.'
Write-Host '  You need your own free Battle.net developer client (about 5 minutes, one time):'
Write-Host '    1. Go to https://develop.battle.net/access/clients and sign in with your Battle.net account'
Write-Host '    2. Create Client: a unique name (e.g. MidasTerminal-YourName), leave Redirect URLs blank,'
Write-Host '       tick "I do not have a service URL", Intended Use: personal AH price tracker'
Write-Host '    3. Paste the Client ID and Client Secret below'
Write-Host '  Full guide: https://github.com/dreifub/MidasTerminal/blob/main/docs/API-SETUP.md'
Write-Host '  Keep the secret private - only paste it here. If it leaks, click Generate New Secret and run this again.' -ForegroundColor DarkYellow
& (Join-Path $here 'collector.ps1') -Setup
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
  Write-Host '  The test pull failed - see the message above. Run "Midas Terminal - API setup" again to retry.' -ForegroundColor Red
  if ((Read-Host '  Send an error report to the developer on GitHub? It opens a pre-filled issue you can review first (y/N)') -match '^[yY]') { Open-MTReport 'API setup test pull failed' }
  exit 1
}
}
try {
  $act = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + (Join-Path $here 'run_hidden.vbs') + '" "' + (Join-Path $here 'collector.ps1') + '"')
  $trg = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 5)
  $set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
  Register-ScheduledTask -TaskName 'Midas Terminal Collector' -Action $act -Trigger $trg -Settings $set -Description 'Checks every 5 minutes for a new WoW Forever auction house snapshot for Midas Terminal' -Force | Out-Null
  Write-Host '  Auto-tracking is on: it checks every 5 minutes and downloads each new Blizzard snapshot (about hourly) within minutes.' -ForegroundColor Green
} catch {
  Write-Host ('  Could not create the scheduled task: ' + $_.Exception.Message) -ForegroundColor Red
  Write-MTError 'setup' ('Scheduled task: ' + $_.Exception.Message); Update-MTStatus
  Write-Host '  The dashboard still refreshes API data each time you open it.'
}
