@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title Verify Ops - Teacher Demo Runner

set "PY=python"
if exist ".venv\Scripts\python.exe" set "PY=.venv\Scripts\python.exe"

:MENU
cls
echo ============================================================================
echo   VERIFY OPS - TEACHER PRESENTATION AND DEMO RUNNER
echo ============================================================================
echo.
echo   Select demo mode:
echo     [1] Offline Evaluation Demo (Fast, No Docker needed)
echo         - Runs Experiment Summary (19 fault runs across 7 scenarios)
echo         - Runs Diagnosis and Root-Cause Ranking Evaluation
echo         - Runs Recovery Verification Replay (0 vs 2 false recoveries)
echo.
echo     [2] Full Live Chaos + Remediation Demo (Requires Docker Desktop)
echo         - Starts FastAPI, Redis, Prometheus, Grafana, and Locust
echo         - Opens Operator Dashboard, Grafana, and Prometheus
echo         - Injects live 'catalog-failure' fault and records report
echo         - Runs LangGraph diagnosis + dry-run approval preview
echo.
echo     [3] Stop Docker Stack (Cleanup)
echo     [4] Run Live Fault + Diagnosis + Approval (If Docker is already running)
echo     [0] Exit
echo.
set /p CHOICE="Enter choice (0-4): "

if "%CHOICE%"=="1" goto OFFLINE
if "%CHOICE%"=="2" goto LIVE
if "%CHOICE%"=="3" goto STOP_DOCKER
if "%CHOICE%"=="4" goto LIVE_EXPERIMENT
if "%CHOICE%"=="0" exit /b 0
goto MENU

:OFFLINE
cls
echo ============================================================================
echo   STEP 1/3: EXPERIMENT SUMMARY AND DETECTION ACCURACY
echo ============================================================================
echo   [What to tell teacher]:
echo   We ran 19 controlled fault experiments across 7 failure modes.
echo   Rolling MAD + CUSUM achieves 0 false alerts on healthy baselines and
echo   ranks the true root cause #1 in 18/19 runs (vs 4/19 for earliest signal).
echo ----------------------------------------------------------------------------
%PY% -B -m evaluation.summarize
echo.
pause

cls
echo ============================================================================
echo   STEP 2/3: LANGGRAPH DIAGNOSIS EVALUATION
echo ============================================================================
echo   [What to tell teacher]:
echo   The LangGraph agent receives only metrics, logs, and history (the injected
echo   fault name is withheld). It achieves 18/19 root-cause accuracy.
echo ----------------------------------------------------------------------------
%PY% -B -m evaluation.evaluate_diagnosis
echo.
pause

cls
echo ============================================================================
echo   STEP 3/3: RECOVERY VERIFICATION REPLAY
echo ============================================================================
echo   [What to tell teacher]:
echo   Standard error-rate checks falsely declare "recovered" in 2/5 failure
echo   cases (Redis fallback and wrong payload returned). Verify Ops probes
echo   write + read + payload match + Redis readiness + Prometheus scrape (0 false).
echo ----------------------------------------------------------------------------
%PY% -B -m evaluation.replay_recovery
echo.
pause
goto MENU

:LIVE
cls
echo ============================================================================
echo   LIVE DEMO STEP 1/5: STARTING DOCKER STACK (API, REDIS, PROMETHEUS, GRAFANA)
echo ============================================================================
docker compose --profile traffic up -d --build
if errorlevel 1 (
    echo.
    echo [ERROR] Docker failed to start. Make sure Docker Desktop is running!
    pause
    goto MENU
)

echo.
echo Waiting for Verify Ops API to be ready at http://127.0.0.1:8002/ready ...
timeout /t 8 /nobreak >nul
curl.exe -s -i http://127.0.0.1:8002/ready
echo.
echo Opening Operator Dashboard, Grafana, and Prometheus in browser...
start "" "http://127.0.0.1:8002/"
timeout /t 1 /nobreak >nul
start "" "http://localhost:3000"
timeout /t 1 /nobreak >nul
start "" "http://localhost:9090/targets"
echo.
echo   [What to tell teacher]:
echo   - http://127.0.0.1:8002/   : Verify Ops Operator Dashboard
echo   - http://localhost:3000    : Grafana (Search "Verify Ops Monitoring", Last 5m)
echo   - http://localhost:9090    : Prometheus targets and alert rules
echo.
pause

:LIVE_EXPERIMENT
cls
echo ============================================================================
echo   LIVE DEMO STEP 2/5: INJECTING LIVE FAULT (catalog-failure)
echo ============================================================================
echo   [What to tell teacher]:
echo   Recording a 40s healthy baseline, injecting catalog-failure for 30s,
echo   clearing the fault, and ranking root-cause candidates from Prometheus.
echo ----------------------------------------------------------------------------
%PY% -B -m chaos.run_experiments catalog-failure
if errorlevel 1 (
    echo [ERROR] Fault experiment failed.
    pause
    goto MENU
)
echo.
pause

cls
echo ============================================================================
echo   LIVE DEMO STEP 3/5: DIAGNOSIS AND HUMAN-IN-THE-LOOP DRY-RUN PREVIEW
echo ============================================================================
for /f "delims=" %%F in ('powershell -NoProfile -Command "Get-ChildItem evaluation\catalog-failure-*.json | Where-Object Name -NotLike '*.bedrock-request.json' | Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName"') do set "LATEST_REPORT=%%F"

echo Latest report: %LATEST_REPORT%
echo.
echo   [What to tell teacher]:
echo   The runbook runs LangGraph diagnosis and creates a single-use, 10-minute
echo   expiring .approval file bound to this report SHA-256 and container ID.
echo ----------------------------------------------------------------------------
%PY% -B -m remediation.runbook "%LATEST_REPORT%" --action restart
echo.
pause

cls
echo ============================================================================
echo   LIVE DEMO STEP 4/5: APPROVE REMEDIATION AND VERIFY APPLICATION RECOVERY
echo ============================================================================
for /f "delims=" %%A in ('powershell -NoProfile -Command "Get-ChildItem evaluation\catalog-failure-*.approval | Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName"') do set "LATEST_PLAN=%%A"

echo Approval file: %LATEST_PLAN%
echo.
set /p APPROVE_NOW="Execute approved restart and verify recovery now? (Y/N): "
if /i "%APPROVE_NOW%"=="Y" (
    %PY% -B -m remediation.runbook "%LATEST_REPORT%" --action restart --approve --plan "%LATEST_PLAN%"
) else (
    echo Skipped execution. You can also show --reject if desired.
)
echo.
pause

cls
echo ============================================================================
echo   LIVE DEMO STEP 5/5: STOP TRAFFIC GENERATOR (LOCUST)
echo ============================================================================
docker compose --profile traffic stop locust
echo Locust traffic stopped. Refresh http://127.0.0.1:8002/ to show the saved
echo experiment, action execution, and verification verdict on the dashboard.
echo.
pause
goto MENU

:STOP_DOCKER
cls
echo Stopping all Verify Ops containers...
docker compose --profile traffic down
echo Done.
pause
goto MENU
