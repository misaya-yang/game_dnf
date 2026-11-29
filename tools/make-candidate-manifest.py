#!/usr/bin/env python3
"""Hash the files actually present in a frozen Ashen Oath candidate, not its upstream release index."""
from pathlib import Path
import argparse,hashlib,json,os,re,tempfile

def digest(path):
 with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def collect(root):
 paths=set()
 for name in ('package.json','package-lock.json','index.html','animation-preview.html','tsconfig.json','vite.config.ts','vitest.config.ts',
              'start.py','start.bat','start.command','README.md','AGENTS.md'):
  p=root/name
  if p.is_file():paths.add(p)
 for folder in ('src','tests','tools','build','docs','LICENSES'):
  paths.update(p for p in (root/folder).rglob('*') if p.is_file() and '__pycache__' not in p.parts and not p.name.startswith('.'))
 stale=sorted(str(p.relative_to(root)) for p in paths if p.name.endswith(('.orig','.rej','.bak','~')))
 if stale:raise ValueError('Unreviewed edit backup in frozen sources: '+', '.join(stale))
 h=root/'build/index.html';entry=re.search(r'\btype="module"[^>]*\bsrc="([^"]+)"',h.read_text())
 if not entry:raise ValueError('Production HTML entry is missing: run build before indexing.')
 launch_chunk=root/'build'/entry[1].removeprefix('./')
 if launch_chunk not in paths:raise ValueError('Production module reference not found in build inventory.')
 manifest=root/'assets/manifest-v2.json';d=json.loads(manifest.read_text());paths.add(manifest)
 for row in d['files']+d['animationSources']:
  p=(root/row['path']).resolve()
  if not p.is_relative_to(root):raise ValueError('Asset path outside project root.')
  if digest(p)!=row['sha256']:raise ValueError('Runtime asset hash mismatched: '+row['path'])
  paths.add(p)
 rows={str(p.relative_to(root)):{'size':p.stat().st_size,'sha256':digest(p)} for p in sorted(paths)}
 return {'scope':'candidate only; not a release or Library synchronization proof','entry':str(launch_chunk.relative_to(root)),
         'runtimeManifestSHA256':digest(manifest),'files':rows}

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[1]);p.add_argument('--out',type=Path,required=True)
 args=p.parse_args();meta=collect(args.root.resolve())
 args.out.parent.mkdir(parents=True,exist_ok=True)
 with tempfile.NamedTemporaryFile('w',delete=False,dir=args.out.parent) as f:
  json.dump(meta,f,ensure_ascii=False,indent=2); f.write('\n');tmp=f.name
 os.replace(tmp,args.out)
 print(meta['entry'],len(meta['files']))
if __name__=='__main__':main()
