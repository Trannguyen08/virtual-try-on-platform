@echo off
setlocal
rem Start backend, wait for /health, then start worker and frontend.
rem Usage: run-dev.bat

cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Khong tim thay .venv\Scripts\python.exe
    pause
    exit /b 1
)

echo [1/3] Khoi dong Backend...
start "Backend :8000" cmd /k ".\.venv\Scripts\python.exe -m uvicorn backend.main:app --env-file .env --reload --host 127.0.0.1 --port 8000"

echo Dang cho backend san sang tai http://127.0.0.1:8000/health ...
powershell -NoProfile -Command "for ($i=0; $i -lt 90; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Seconds 2 }; exit 1"
if errorlevel 1 (
    echo [ERROR] Backend chua san sang sau 180 giay. Xem log o cua so "Backend :8000".
    pause
    exit /b 1
)

echo Backend da san sang.

echo [2/3] Khoi dong Worker...
start "Worker" cmd /k ".\.venv\Scripts\python.exe -c "from dotenv import load_dotenv; load_dotenv('.env'); from backend.workers.image_tryon import main; main()""

echo [3/3] Khoi dong Frontend...
start "Frontend :5173" cmd /k "cd /d frontend && npm.cmd run dev"

echo.
echo Da mo 3 cua so: Backend, Worker, Frontend.
echo Frontend: http://localhost:5173   ^|   API docs: http://localhost:8000/docs
endlocal
