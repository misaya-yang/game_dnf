#!/bin/bash
# 烬誓：无王之环 — macOS / Linux 本地启动器。
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then
  exec python3 ./start.py "$@"
elif command -v python >/dev/null 2>&1 && python -c 'import sys; sys.exit(sys.version_info[0] != 3)' >/dev/null 2>&1; then
  exec python ./start.py "$@"
else
  echo "未找到Python 3。请安装 Python 3，或使用 npm ci 后运行 npm run preview。"
  echo "安装Python 3后，重新运行本启动器即可。"
  exit 1
fi
