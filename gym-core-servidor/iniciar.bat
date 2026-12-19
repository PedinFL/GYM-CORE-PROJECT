@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Iniciando o GYM CORE...
echo Depois abra http://localhost:3000 no navegador.
echo Para parar, feche esta janela ou aperte Ctrl+C.
echo.
node server.js
pause
