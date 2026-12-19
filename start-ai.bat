@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js，请先安装 Node.js 20 或更新版本：https://nodejs.org/
  pause
  exit /b 1
)

node server.js
echo.
echo 本地服务已停止。如果上方有错误，请把错误信息告诉助手（不要包含 Key）。
pause
