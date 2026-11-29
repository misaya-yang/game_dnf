#!/usr/bin/env python3
"""Record the reproducible build gates. Browser playtesting remains a separate step."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / 'design/playtest/v21/build-check.json'
NPM = shutil.which('npm.cmd' if os.name == 'nt' else 'npm') or 'npm'
commands = [[NPM, 'ci'], [NPM, 'run', 'typecheck'], [NPM, 'test'],
            [NPM, 'run', 'assets:check'], [NPM, 'run', 'build']]
result = {'recorded_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
          'node': subprocess.check_output(['node', '--version'], text=True).strip(),
          'commands': [], 'source_sha256': {}}
REPORT.parent.mkdir(parents=True, exist_ok=True)
for command in commands:
    start = time.monotonic()
    completed = subprocess.run(command, cwd=ROOT, capture_output=True, text=True)
    entry = {'command': ['npm', *command[1:]], 'exit_code': completed.returncode,
             'seconds': round(time.monotonic() - start, 3),
             'stdout': completed.stdout, 'stderr': completed.stderr}
    result['commands'].append(entry)
    print(json.dumps({k: entry[k] for k in ['command', 'exit_code', 'seconds']}), flush=True)
    REPORT.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    if completed.returncode:
        print(completed.stdout + completed.stderr, flush=True)
        raise SystemExit(completed.returncode)
for base in ['src', 'build']:
    for path in sorted((ROOT / base).rglob('*')):
        if path.is_file():
            result['source_sha256'][path.relative_to(ROOT).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
for name in ['package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'assets/manifest-v2.json']:
    result['source_sha256'][name] = hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
REPORT.write_text(json.dumps(result, ensure_ascii=False, indent=2))
print('Build gates recorded. Real browser and visual review are documented separately.', flush=True)
