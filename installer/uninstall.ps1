# Removes the Midas Terminal dashboard and shortcuts (leaves the MidasFarm addon and your WoW data alone)
$home2 = Join-Path $env:LOCALAPPDATA 'MidasTerminal'
try { Unregister-ScheduledTask -TaskName 'Midas Terminal Collector' -Confirm:$false -ErrorAction Stop } catch { }
foreach ($t in @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Midas Terminal.lnk'),
                 (Join-Path ([Environment]::GetFolderPath('Programs')) 'Midas Terminal.lnk'),
                 (Join-Path ([Environment]::GetFolderPath('Programs')) 'Midas Terminal - API setup.lnk'))) {
  if (Test-Path $t) { Remove-Item $t -Force }
}
if (Test-Path $home2) { Remove-Item $home2 -Recurse -Force }
Write-Host 'Midas Terminal removed. To remove the addon, delete Interface\AddOns\MidasFarm in your WoW folder.'
