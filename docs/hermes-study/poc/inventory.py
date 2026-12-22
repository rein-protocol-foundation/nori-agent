"""Run against a clean archive with the three historical directories restored per README."""
import json,re,sys
from pathlib import Path
root=Path(sys.argv[1])
for folder in sorted((root/'plugins').glob('rein-*')):
    src=[p for p in folder.rglob('*') if p.suffix in ('.js','.ts','.mjs') and 'node_modules' not in p.parts]
    s='\n'.join(p.read_text() for p in src)
    entry=next(folder.glob('index.*'))
    tools=json.loads((folder/'openclaw.plugin.json').read_text()).get('contracts',{}).get('tools',[])
    hooks=sorted(set(re.findall(r"""api\.on(?:\?\.)?\(\s*['"]([a-z_]+)""",s)))
    imports=sorted(set(re.findall(r"""['"](@?openclaw/[^'"\s]+|@rein-protocol/[^'"\s]+)['"]""",s)))
    print('###',folder.name)
    print(f'\n`plugins/{folder.name}/{entry.name}` · {len(src)} file{"s" if len(src)!=1 else ""} · {sum(len(p.read_text().splitlines()) for p in src):,} lines\n')
    for label,items in [('Manifest tools',tools),('Hooks',hooks),('Imports',imports)]:
        if items:print('- '+label+' — '+', '.join('`'+t+'`' for t in items))
    print()
