@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"

set "ROOT_DIR=%~dp0"
set "LOG_DIR=%ROOT_DIR%logs"
set "UVICORN=%ROOT_DIR%venv\Scripts\uvicorn.exe"
set "FRONTEND_DIR=%ROOT_DIR%frontend"

if /I "%~1"=="start" goto :DO_START
if /I "%~1"=="stop" goto :DO_STOP
if /I "%~1"=="status" goto :DO_STATUS

:MENU
cls
echo ============================================================
echo   CINES UNIDOS - Gestion Interna (Panel de Control Local)
echo ============================================================
echo.
call :PRINT_STATUS
echo.
echo   [1] Iniciar sistema (Backend :8010 + Frontend :3000)
echo   [2] Apagar sistema
echo   [3] Ver estado actualizado
echo   [4] Abrir sistema en el navegador (http://localhost:3000/login)
echo   [0] Salir
echo.
set /p "OPT=Seleccione una opcion [0-4]: "

if "%OPT%"=="1" (
    call :START_CORE
    pause
    goto :MENU
)
if "%OPT%"=="2" (
    call :STOP_CORE
    pause
    goto :MENU
)
if "%OPT%"=="3" (
    goto :MENU
)
if "%OPT%"=="4" (
    start "" "http://localhost:3000/login"
    goto :MENU
)
if "%OPT%"=="0" goto :EOF
goto :MENU

:DO_START
call :START_CORE
exit /b %ERRORLEVEL%

:DO_STOP
call :STOP_CORE
exit /b %ERRORLEVEL%

:DO_STATUS
call :PRINT_STATUS
exit /b 0

:PRINT_STATUS
powershell -NoProfile -Command ^
  "$p5432 = (Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue) -ne $null;" ^
  "$p8010 = (Get-NetTCPConnection -LocalPort 8010 -State Listen -ErrorAction SilentlyContinue) -ne $null;" ^
  "$p3000 = (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) -ne $null;" ^
  "Write-Host ('  PostgreSQL (:5432): ' + $(if($p5432){'ACTIVO'}else{'DETENIDO'}));" ^
  "Write-Host ('  Backend    (:8010): ' + $(if($p8010){'ACTIVO'}else{'DETENIDO'}));" ^
  "Write-Host ('  Frontend   (:3000): ' + $(if($p3000){'ACTIVO'}else{'DETENIDO'}));"
exit /b 0

:START_CORE
echo.
echo [INFO] Iniciando sistema Cines Unidos...
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

if not exist "%UVICORN%" (
    echo [ERROR] No se encontro "%UVICORN%". Verifica el entorno virtual venv\.
    exit /b 1
)

powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue)) { exit 1 }"
if errorlevel 1 (
    echo [ADVERTENCIA] PostgreSQL no responde en el puerto 5432. Asegurate de que el servicio este iniciado.
)

REM 1. Backend FastAPI (:8010)
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 8010 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if errorlevel 1 (
    echo [INFO] Iniciando Backend FastAPI en http://127.0.0.1:8010 ...
    start "CinesUnidos-Backend" /MIN cmd /c ""%UVICORN%" app.main:app --host 127.0.0.1 --port 8010 >> "%LOG_DIR%\backend.log" 2>&1"
) else (
    echo [OK] Backend ya estaba activo en el puerto 8010.
)

REM 2. Build frontend si falta .next
if not exist "%FRONTEND_DIR%\.next\BUILD_ID" (
    echo [INFO] Compilando frontend Next.js por primera vez...
    pushd "%FRONTEND_DIR%"
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] Fallo la compilacion del frontend.
        exit /b 1
    )
    popd
)

REM 3. Frontend Next.js (:3000)
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if errorlevel 1 (
    echo [INFO] Iniciando Frontend Next.js en http://localhost:3000 ...
    start "CinesUnidos-Frontend" /MIN cmd /c "cd /d "%FRONTEND_DIR%" && npm run start >> "%LOG_DIR%\frontend.log" 2>&1"
) else (
    echo [OK] Frontend ya estaba activo en el puerto 3000.
)

echo [INFO] Esperando a que los servicios respondan...
powershell -NoProfile -Command ^
  "$okB = $false; $okF = $false;" ^
  "for ($i = 0; $i -lt 25; $i++) {" ^
  "  if (-not $okB) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8010/v1/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $okB = $true } } catch {} }" ^
  "  if (-not $okF) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/login' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $okF = $true } } catch {} }" ^
  "  if ($okB -and $okF) { break }" ^
  "  Start-Sleep -Seconds 1;" ^
  "}" ^
  "Write-Host ('  Backend  http://127.0.0.1:8010 -> ' + $(if($okB){'LISTO'}else{'NO RESPONDE (ver logs\backend.log)'}));" ^
  "Write-Host ('  Frontend http://localhost:3000 -> ' + $(if($okF){'LISTO'}else{'NO RESPONDE (ver logs\frontend.log)'}));"

echo.
echo [OK] Sistema disponible en: http://localhost:3000/login
start "" "http://localhost:3000/login"
exit /b 0

:STOP_CORE
echo.
echo [INFO] Deteniendo servicios de Cines Unidos (puertos 8010 y 3000)...
powershell -NoProfile -Command ^
  "$pids = Get-NetTCPConnection -LocalPort 8010,3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique;" ^
  "if (-not $pids) { Write-Host '[INFO] No habia procesos activos en los puertos 8010 o 3000.'; exit 0 }" ^
  "foreach ($p in $pids) {" ^
  "  Write-Host ('[INFO] Deteniendo proceso PID ' + $p + '...');" ^
  "  & taskkill /PID $p /T /F | Out-Null;" ^
  "}" ^
  "Write-Host '[OK] Servicios detenidos correctamente.'"
exit /b 0
