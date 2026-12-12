# Add a Windows Task Scheduler job that runs the morning refresh at 6:30.
# It fetches the day's events and builds the site. It never commits.
#
# Run this once, in PowerShell, from the project folder:
#   powershell -ExecutionPolicy Bypass -File scripts\install-morning-job.ps1
#
# To remove the task later:
#   Unregister-ScheduledTask -TaskName "Today in Colfax morning refresh" -Confirm:$false

$ErrorActionPreference = 'Stop'

$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$taskName = 'Today in Colfax morning refresh'
$morning = Join-Path $project 'scripts\morning.mjs'
$logDir = Join-Path $project 'logs'

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    throw 'node was not found on PATH. Install Node 22 or newer, then try again.'
}

$astro = Join-Path $project 'node_modules\astro\bin\astro.mjs'
if (-not (Test-Path $astro)) {
    throw 'Astro is not installed. Run "npm install" in the project folder, then try again.'
}

New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# Run node directly, so the task does not depend on npm on the task's PATH.
$action = New-ScheduledTaskAction -Execute $node.Source -Argument ('"' + $morning + '"') -WorkingDirectory $project
$trigger = New-ScheduledTaskTrigger -Daily -At 6:30am
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 20)

Register-ScheduledTask `
    -TaskName $taskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description "Refresh today's Colfax events and build the site. No commit, no push." `
    -Force | Out-Null

Write-Host "Task added: '$taskName', every day at 6:30."
Write-Host 'It runs while you are logged in. If the computer was off at 6:30, it runs when you next log in.'

# Run it once now, so the setup is proven the same day.
Start-ScheduledTask -TaskName $taskName
Write-Host "Started one run now. Watch it with:  Get-Content logs\morning.log -Tail 20 -Wait"

Write-Host "Remove the task later with:  Unregister-ScheduledTask -TaskName `"$taskName`" -Confirm:`$false"