import json, pathlib, subprocess, sys
name=sys.argv[1]
phase=sys.argv[2]
pid=subprocess.check_output(['docker','inspect','--format','{{.State.Pid}}','gb3-perf'],text=True).strip()
lines=pathlib.Path('/proc/'+pid+'/cgroup').read_text().splitlines()
cgroup=next((line.split(':',2)[2] for line in lines if line.startswith('0::')),None)
def read(path):
    try:return path.read_text().strip()
    except OSError:return None
stats={}
if cgroup is not None:
    root=pathlib.Path('/sys/fs/cgroup')/cgroup.lstrip('/')
    cpu=read(root/'cpu.stat')
    if cpu:
        vals=dict(line.split() for line in cpu.splitlines())
        stats['cpuUsec']=int(vals['usage_usec']) if 'usage_usec' in vals else None
    for key,file in [('memoryCurrentBytes','memory.current'),('memoryPeakBytes','memory.peak')]:
        v=read(root/file)
        stats[key]=int(v) if v and v.isdigit() else None
out=pathlib.Path('research-results')
if phase=='before':
    (out/(name+'-nginx-before.json')).write_text(json.dumps(stats))
else:
    before=json.loads((out/(name+'-nginx-before.json')).read_text())
    a,b=before.get('cpuUsec'),stats.get('cpuUsec')
    stats['cpuSeconds']=(b-a)/1e6 if a is not None and b is not None else None
    (out/(name+'-nginx.json')).write_text(json.dumps(stats))
    print('GB3_NGINX_SYSTEM '+json.dumps({'variant':name,**stats}))
