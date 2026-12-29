@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "RW_NODE=%LOCALAPPDATA%\RealWave\Runtime\node-v22.24.0-win-x64\node.exe"
if exist "%RW_NODE%" goto start
echo Preparando o Node.js privado do RealWave...
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if(-not [Environment]::Is64BitOperatingSystem){throw 'Use Windows x64.'}; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $target=$env:RW_NODE; [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)); $file=$target+'.'+[guid]::NewGuid(); (New-Object Net.WebClient).DownloadFile('https://nodejs.org/dist/v22.24.0/win-x64/node.exe',$file); if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne 'f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825'){throw 'Falha na verificacao do Node.js.'}; [IO.File]::Move($file,$target)"
if errorlevel 1 goto failed
:start
if /I "%~1"=="--restore" goto restore
"%RW_NODE%" installer\start.cjs
goto done
:restore
"%RW_NODE%" installer\start.cjs --restore
:done
if errorlevel 1 goto failed
popd
exit /b 0
:failed
echo Nao foi possivel iniciar o RealWave.
pause
popd
exit /b 1
