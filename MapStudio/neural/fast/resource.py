"""Low frequency process-tree sample. Group browser, harness and worker separately."""
import sys, json, time
from pathlib import Path
import psutil

root = psutil.Process(int(sys.argv[1]))
observer = psutil.Process()
excluded = {observer.pid}
if observer.ppid() != root.pid:
    excluded.add(observer.ppid())  # Windows venv launcher
stop = Path(sys.argv[2]) / 'stop'
with (stop.parent / 'usage.jsonl').open('w', encoding='utf-8') as f:
    previous = {}
    while root.is_running() and not stop.exists():
        stamp = time.time()
        data = dict(time=stamp, machineCPU=psutil.cpu_percent(), rssMiB={}, cpuSeconds={}, pids={})
        for p in [root] + root.children(recursive=True):
            if p.pid in excluded:
                continue
            try:
                name = p.name().lower().split('.')[0]
                with p.oneshot():
                    cpu = p.cpu_times()
                    usage = cpu.user + cpu.system
                    group = 'worker' if name.startswith('python') else 'browser' if name in ('chrome','msedge') else 'runner'
                    data['pids'].setdefault(group,[]).append(p.pid)
                    data['cpuSeconds'][group] = data['cpuSeconds'].get(group,0) + usage - previous.get(p.pid,usage)
                    previous[p.pid] = usage
                    data['rssMiB'][group] = data['rssMiB'].get(group,0) + p.memory_info().rss / 1048576
            except psutil.Error:
                pass
        print(json.dumps(data),file=f,flush=True)
        time.sleep(.25)
