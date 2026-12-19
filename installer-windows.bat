@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================================
echo   Installation de FontMaker OTF v3.0 pour Illustrator
echo ========================================================
echo.

for %%V in (9 10 11 12 13) do (
    reg add "HKCU\Software\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d "1" /f >nul
)
echo [OK] Mode developpeur CEP (PlayerDebugMode) active dans le Registre.

set "CEP_DIR=%APPDATA%\Adobe\CEP\extensions"
set "TARGET_DIR=%CEP_DIR%\com.custom.fontmaker"

if not exist "%CEP_DIR%" (
    mkdir "%CEP_DIR%"
)
if exist "%TARGET_DIR%" (
    rmdir /s /q "%TARGET_DIR%"
)
xcopy /e /i /y "com.custom.fontmaker" "%TARGET_DIR%" >nul

echo [OK] FontMaker OTF v3.0 installe dans :
echo      %TARGET_DIR%
echo.
echo TERMINE ! Fermez puis relancez Adobe Illustrator.
echo Menu : Fenetre ^> Extensions ^> FontMaker OTF
echo ========================================================
pause
