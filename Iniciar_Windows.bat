@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Instala Node.js 24 o superior desde https://nodejs.org y vuelve a abrir este archivo.
 pause
 exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)"
if errorlevel 1 (
 echo Se necesita Node.js 24 o superior.
 pause
 exit /b 1
)
if not exist node_modules (
 call npm ci
 if errorlevel 1 goto :error
)
call npm run build
if errorlevel 1 goto :error
echo.
echo Abre http://localhost:4173 en tu navegador.
echo Conserva esta ventana abierta mientras uses el prototipo.
echo.
call npm start
goto :eof
:error
echo No fue posible preparar Nexo. Conserva el mensaje de error para revisarlo.
pause
