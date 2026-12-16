# Opt-in installation in the current user's interactive session.
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$node = (Get-Command node.exe).Source
if (!(Test-Path (Join-Path $project 'dist/server.js'))) { throw 'Run npm run build first' }
$action = New-ScheduledTaskAction -Execute $node -Argument 'dist/server.js' -WorkingDirectory $project
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Heisenberg Autonomos' -Action $action -Trigger $trigger -Principal $principal -Settings $settings
