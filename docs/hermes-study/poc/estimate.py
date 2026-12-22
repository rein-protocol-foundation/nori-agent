"""Recalculate effort and weighted source reuse from the two report tables."""
from pathlib import Path
import re
root=Path(__file__).resolve().parents[1]
sizes={k:int(v.replace(',','')) for k,v in re.findall(r'### rein-([\w-]+)\n\n.*?files? · ([\d,]+) lines',(root/'plugin-inventory.md').read_text())}
totals=[0]*7
seen=set()
for row in (root/'plugin-migration-matrix.md').read_text().splitlines():
    if not re.match(r'^\|[\w-]+\|[A-G]\|',row):continue
    _,name,category,reuse,build,test,*_=row.split('|')
    assert name not in seen
    seen.add(name)
    if category=='G':continue
    size=sizes[name]
    lo,hi=map(int,reuse.split('–'))
    values=[size,lo*size,hi*size,*map(int,build.split('–')),*map(int,test.split('–'))]
    totals=[x+y for x,y in zip(totals,values)]
assert seen==set(sizes) and len(seen)==18
n,lo,hi,b,B,t,T=totals
print(n,round(lo/n,1),round(hi/n,1),b,B,t,T,b+t,B+T)
