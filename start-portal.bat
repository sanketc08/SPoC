@echo off
cd /d "%~dp0"
echo Starting SPoC Portal on http://localhost:4000 ...
start "" http://localhost:4000
npm start

