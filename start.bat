@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
py -3 -c "import sys" >nul 2>&1
if not errorlevel 1 (
  py -3 "%~dp0start.py" %*
  goto :done
)
python -c "import sys; sys.exit(sys.version_info[0] != 3)" >nul 2>&1
if not errorlevel 1 (
  python "%~dp0start.py" %*
  goto :done
)
python3 -c "import sys" >nul 2>&1
if not errorlevel 1 (
  python3 "%~dp0start.py" %*
  goto :done
)
echo 未找到Python 3。请安装 Python 3，或使用 npm ci 后运行 npm run preview。
echo 安装Python 3后，重新运行本启动器即可。
:done
pause
endlocal
