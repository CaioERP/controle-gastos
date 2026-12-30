# Registra as tarefas do Windows (precisa de administrador, uma vez). ASCII de proposito: PowerShell 5.1.
# - "Controle de Gastos": sobe o app quando o PC liga, antes mesmo do login.
# - "Controle de Gastos - Backup": backup diario; se o PC estava desligado, roda quando ligar.
param(
  [string]$AppHome = (Join-Path $env:LOCALAPPDATA 'controle-gastos'),
  [string]$Node = (Get-Command node).Source
)
$ErrorActionPreference = 'Stop'
Start-Transcript -Path (Join-Path $AppHome 'logs\install-tasks.log') -Force | Out-Null
try {
  $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  # S4U: roda com o seu usuario, sem login e sem guardar a senha do Windows. Sem privilegio elevado.
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited

  $action = New-ScheduledTaskAction -Execute $Node -Argument 'supervisor.mjs' -WorkingDirectory $AppHome
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Priority 6
  Register-ScheduledTask -TaskName 'Controle de Gastos' -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) `
    -Principal $principal -Settings $settings -Force | Out-Null

  $action = New-ScheduledTaskAction -Execute $Node -Argument 'backup.mjs' -WorkingDirectory $AppHome
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName 'Controle de Gastos - Backup' -Action $action -Trigger (New-ScheduledTaskTrigger -Daily -At '12:30') `
    -Principal $principal -Settings $settings -Force | Out-Null

  Start-ScheduledTask -TaskName 'Controle de Gastos'
  Get-ScheduledTask -TaskName 'Controle de Gastos*' | Format-Table TaskName, State -AutoSize | Out-String | Write-Host
  Write-Host 'OK'
} catch {
  Write-Host "ERRO: $_"
  exit 1
} finally {
  Stop-Transcript | Out-Null
}
