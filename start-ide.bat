@echo off
cd /d "%~dp0"
echo Starting CodeFlow IDE (VS Code Core + Continuous HTML/CSS Suggester)...
start "" "http://127.0.0.1:4173"
node server.mjs
