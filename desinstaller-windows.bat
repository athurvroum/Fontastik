@echo off
chcp 65001 >nul
set "TARGET_DIR=%APPDATA%\Adobe\CEP\extensions\com.custom.fontmaker"
if exist "%TARGET_DIR%" (
    rmdir /s /q "%TARGET_DIR%"
    echo [OK] FontMaker OTF a ete desinstalle.
) else (
    echo [INFO] Aucune installation trouvee.
)
pause
