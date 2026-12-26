@echo off
title Harshit Gujarathi Portfolio Server
echo Starting portfolio server on http://localhost:8080 ...
start "PortfolioServer" /min cmd /c "npx -y serve -l 8080"
timeout /t 2 /nobreak >nul
start "" "http://localhost:8080"
echo Portfolio is running at http://localhost:8080
