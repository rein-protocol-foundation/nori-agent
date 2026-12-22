from concurrent.futures import ThreadPoolExecutor
from workers import run_worker
with ThreadPoolExecutor(2) as pool:
    assert all(pool.map(run_worker, ['codex','claude']))
print('both independent Git trees verified')
