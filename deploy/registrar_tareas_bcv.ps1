# Registra las 4 tareas programadas en Windows para Cines Unidos QA (aisladas de Produccion):
# 1) CinesUnidos_QA_BCV_1AM                -> Diario 1:05 AM (web scraping BCV -> cines_db_qa)
# 2) CinesUnidos_QA_BCV_AlEncender         -> Al iniciar sesion +45s (web scraping BCV -> cines_db_qa)
# 3) CinesUnidos_QA_Carameleria_2AM        -> Diario 2:05 AM (web scraping Carameleria -> cines_db_qa)
# 4) CinesUnidos_QA_Carameleria_AlEncender -> Al iniciar sesion +90s (web scraping Carameleria -> cines_db_qa)
$ErrorActionPreference = "Stop"

$RootDir = (Resolve-Path "$PSScriptRoot\..").Path
$PythonExe = Join-Path $RootDir "venv\Scripts\pythonw.exe"
if (-not (Test-Path $PythonExe)) {
    $PythonExe = Join-Path $RootDir "venv\Scripts\python.exe"
}
if (-not (Test-Path $PythonExe)) {
    throw "No se encontro el interprete Python en venv\Scripts\."
}

$ScriptBcv = Join-Path $RootDir "scripts\sync_bcv.py"
$ScriptCar = Join-Path $RootDir "scripts\scrape_carameleria.py"
if (-not (Test-Path $ScriptBcv)) { throw "No se encontro $ScriptBcv" }
if (-not (Test-Path $ScriptCar)) { throw "No se encontro $ScriptCar" }

$SettingsBcv = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

$SettingsCar = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 20)

$ActionBcv = New-ScheduledTaskAction -Execute $PythonExe -Argument "`"$ScriptBcv`"" -WorkingDirectory $RootDir
$ActionCar = New-ScheduledTaskAction -Execute $PythonExe -Argument "`"$ScriptCar`"" -WorkingDirectory $RootDir

# --- BCV QA ---
$TriggerBcv1AM = New-ScheduledTaskTrigger -Daily -At 1:05AM
Register-ScheduledTask `
    -TaskName "CinesUnidos_QA_BCV_1AM" `
    -Action $ActionBcv `
    -Trigger $TriggerBcv1AM `
    -Settings $SettingsBcv `
    -Description "Web scraping diario (1:05 AM) de tasas oficiales BCV (USD y EUR) en cines_db_qa para Cines Unidos QA." `
    -Force | Out-Null

$TriggerBcvLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$TriggerBcvLogon.Delay = "PT45S"
Register-ScheduledTask `
    -TaskName "CinesUnidos_QA_BCV_AlEncender" `
    -Action $ActionBcv `
    -Trigger $TriggerBcvLogon `
    -Settings $SettingsBcv `
    -Description "Web scraping al iniciar sesion de tasas oficiales BCV (USD y EUR) en cines_db_qa para Cines Unidos QA." `
    -Force | Out-Null

# --- Carameleria QA ---
$TriggerCar2AM = New-ScheduledTaskTrigger -Daily -At 2:05AM
Register-ScheduledTask `
    -TaskName "CinesUnidos_QA_Carameleria_2AM" `
    -Action $ActionCar `
    -Trigger $TriggerCar2AM `
    -Settings $SettingsCar `
    -Description "Web scraping diario (2:05 AM) de catalogo, precios y fotos de Carameleria en cines_db_qa para Cines Unidos QA." `
    -Force | Out-Null

$TriggerCarLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$TriggerCarLogon.Delay = "PT90S"
Register-ScheduledTask `
    -TaskName "CinesUnidos_QA_Carameleria_AlEncender" `
    -Action $ActionCar `
    -Trigger $TriggerCarLogon `
    -Settings $SettingsCar `
    -Description "Web scraping al iniciar sesion de catalogo y precios de Carameleria en cines_db_qa para Cines Unidos QA." `
    -Force | Out-Null

Write-Host "[OK] 4 tareas automaticas QA registradas correctamente:"
Get-ScheduledTask | Where-Object { $_.TaskName -like "CinesUnidos_QA_*" } |
    Select-Object TaskName, State, @{N='Trigger';E={($_.Triggers | ForEach-Object { $_.CimClass.CimClassName }) -join ', '}} |
    Format-Table -AutoSize
