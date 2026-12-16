@echo off
setlocal
title OpenChatCut
pushd "%~dp0" || goto :pasta_inacessivel

rem Use o Node.js portatil instalado para este projeto, quando disponivel.
set "OCC_NODE_VERSION="
set /p OCC_NODE_VERSION=<.nvmrc
set "OCC_NODE_DIR=%CD%\.cache\node-v%OCC_NODE_VERSION%-win-x64"
if exist "%OCC_NODE_DIR%\node.exe" set "PATH=%OCC_NODE_DIR%;%PATH%"

where.exe npm.cmd >nul 2>&1 || goto :sem_npm
if not exist "node_modules\vite\bin\vite.js" goto :sem_dependencias

rem Clonador de voz local (instalado com: npm run voice:setup).
if exist "voice-service\.venv\Scripts\python.exe" (
  echo Iniciando o clonador de voz local em uma janela minimizada...
  start "OpenChatCut - Clonador de voz" /min /belownormal "voice-service\.venv\Scripts\python.exe" "voice-service\server.py"
)

echo Iniciando o OpenChatCut. O navegador abre quando o servidor estiver pronto.
echo Para encerrar o servidor, pressione Ctrl+C nesta janela.
call npm.cmd run dev -- --open /
set "OCC_EXIT_CODE=%ERRORLEVEL%"
popd
if "%OCC_EXIT_CODE%"=="0" exit /b 0
echo.
echo O OpenChatCut encerrou com o codigo %OCC_EXIT_CODE%. Veja a mensagem acima.
pause
exit /b %OCC_EXIT_CODE%

:sem_npm
echo Node.js e npm nao encontrados. A versao recomendada esta em .nvmrc.
goto :falha

:sem_dependencias
echo Dependencias ausentes. Execute npm.cmd ci na pasta do projeto antes de abrir.

:falha
popd
pause
exit /b 1

:pasta_inacessivel
echo Nao foi possivel acessar a pasta do OpenChatCut.
pause
exit /b 1
