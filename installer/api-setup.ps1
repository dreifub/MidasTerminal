# Turns on hourly auto-tracking: saves your Battle.net API key, tests it, and schedules the collector
#   -Schedule  only (re)create the hourly task, keep the saved key
param([switch]$Schedule)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Schedule) {
Write-Host ''
Write-Host '  MIDAS TERMINAL - hourly auto-tracking' -ForegroundColor Yellow
Write-Host '  Pulls your auction house from Blizzard''s official API every hour - no in-game scanning needed.'
Write-Host '  You need a free Battle.net developer client (2 minutes):'
Write-Host '    1. Go to https://develop.battle.net/access/clients and sign in'
Write-Host '    2. Create Client - any name, Redirect URL and Service URL can be http://localhost, intended use "personal AH tracker"'
Write-Host '    3. Copy the Client ID and Client Secret into the prompts below'
& (Join-Path $here 'collector.ps1') -Setup
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
  Write-Host '  The test pull failed - see the message above. Run "Midas Terminal - API setup" again to retry.' -ForegroundColor Red
  exit 1
}
}
try {
  $act = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + (Join-Path $here 'run_hidden.vbs') + '" "' + (Join-Path $here 'collector.ps1') + '"')
  $trg = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Hours 1)
  $set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
  Register-ScheduledTask -TaskName 'Midas Terminal Collector' -Action $act -Trigger $trg -Settings $set -Description 'Pulls WoW Forever auction house data for Midas Terminal every hour' -Force | Out-Null
  Write-Host '  Auto-tracking is on: the collector runs every hour while you are logged in to Windows.' -ForegroundColor Green
} catch {
  Write-Host ('  Could not create the scheduled task: ' + $_.Exception.Message) -ForegroundColor Red
  Write-Host '  The dashboard still refreshes API data each time you open it.'
}
