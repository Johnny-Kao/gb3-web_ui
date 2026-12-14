import json, re, statistics, pathlib, os
root=pathlib.Path('research-results')
variants=['baseline','candidate','baseline-repeat']
fields=['elapsedMs','cpuSeconds','peakRssBytes','finalRssBytes','peakPssBytes','finalPssBytes','localTransferBytes','codeTransferBytes','capabilityRequests','mapRequests']
data={}
def med(values):
    return statistics.median(values) if values else None
for name in variants:
    rows=[]; ready=[]; server={}
    log=root/(name+'.log')
    if log.exists():
        for line in log.read_text(errors='replace').splitlines():
            for key,target in [('GB3_INTEGRATED_METRIC ',rows),('GB3_MAP_READY_METRIC ',ready)]:
                if key in line:
                    try: target.append(json.JSONDecoder().raw_decode(line.split(key,1)[1])[0])
                    except ValueError: pass
    p=root/(name+'-nginx.json')
    if p.exists(): server=json.loads(p.read_text())
    data[name]={'rows':rows,'mapReady':ready,'server':server,'scenarios':{}}
    for scenario in sorted({row.get('scenario','') for row in rows}):
        relevant=[row for row in rows if row.get('scenario')==scenario]
        passed=[row for row in relevant if row.get('status')=='passed']
        data[name]['scenarios'][scenario]={'total':len(relevant),'passed':len(passed),**{f:med([x[f] for x in passed if isinstance(x.get(f),(float,int))]) for f in fields}}
base=data['baseline']['scenarios']
def percent(v,b):
    return None if v is None or b is None or b==0 else 100*(b-v)/b
def fmt(n):
    return 'n/a' if n is None else f'{n:,.2f}'
def change(n):
    return 'n/a' if n is None else f'{n:+.1f}%'
lines=['# Integrated benchmark','Same runner, common HAR harness (ArcGIS requests outside HAR may vary), Nginx, fresh Chromium context; 3 repeats per scenario. Positive percentages mean reductions. Failed scenarios excluded from timing comparisons. Browser CPU is sampled process CPU seconds; RSS sums may double-count shared pages. PSS is reported only when available. GPU dedicated memory is not measured.']
for s,b in base.items():
    lines+=['','## '+s,'| Variant | Pass | Wall ms | Reduction | CPU sec | CPU reduction | Peak RSS MiB | RSS reduction | Peak PSS MiB | JS/CSS KiB |','|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
    for name in variants:
        m=data[name]['scenarios'].get(s,{})
        def mb(k): return m[k]/1048576 if m.get(k) is not None else None
        lines.append('| '+name+' | '+str(m.get('passed',0))+'/'+str(m.get('total',0))+' | '+fmt(m.get('elapsedMs'))+' | '+change(percent(m.get('elapsedMs'),b.get('elapsedMs')))+' | '+fmt(m.get('cpuSeconds'))+' | '+change(percent(m.get('cpuSeconds'),b.get('cpuSeconds')))+' | '+fmt(mb('peakRssBytes'))+' | '+change(percent(m.get('peakRssBytes'),b.get('peakRssBytes')))+' | '+fmt(mb('peakPssBytes'))+' | '+fmt(m['codeTransferBytes']/1024 if m.get('codeTransferBytes') is not None else None)+' |')
lines+=['','## Startup and equal-weight workload totals','Startup is median of recorded initial map-ready observations, before onboarding dismissal. Workload sum uses the medians of all four successful scenarios, not a population-weighted prediction.','| Variant | Map-ready ms | Reduction | Sum scenario medians ms | Reduction | Nginx CPU sec (batch) | Nginx peak RAM MiB |','|---|---:|---:|---:|---:|---:|---:|']
def workload(d):
    if len(base)!=4 or any(d['scenarios'].get(s,{}).get('passed')!=3 for s in base):return None
    return sum(d['scenarios'][s]['elapsedMs'] for s in base)
def ready(d):
    return med([x['elapsedMs'] for x in d['mapReady'] if isinstance(x.get('elapsedMs'),(float,int))])
for name,d in data.items():
    srv=d['server']
    lines.append('| '+name+' | '+fmt(ready(d))+' | '+change(percent(ready(d),ready(data['baseline'])))+' | '+fmt(workload(d))+' | '+change(percent(workload(d),workload(data['baseline'])))+' | '+fmt(srv.get('cpuSeconds'))+' | '+fmt(srv['memoryPeakBytes']/1048576 if srv.get('memoryPeakBytes') is not None else None)+' |')
lines+=['','## Aggregate reduction and baseline-repeat drift','Equal-weight sums of per-scenario medians; only compare if all 12 samples in each variant passed. Positive percentages mean reduction.','| Metric | Baseline | Candidate | Baseline repeat | Candidate reduction | Repeat reduction |','|---|---:|---:|---:|---:|---:|']
def sum_field(d,k):
    if len(base)!=4 or any(d['scenarios'].get(s,{}).get('passed')!=3 or d['scenarios'][s].get(k) is None for s in base):return None
    return sum(d['scenarios'][s][k] for s in base)
def safe_ready(d):
    return ready(d) if workload(d) is not None and len(d['mapReady'])==12 else None
def server_cpu(d):
    return d['server'].get('cpuSeconds') if workload(d) is not None else None
for label,getter in [('Map ready (ms)',safe_ready),('Wall time (ms)',workload),('Browser CPU (s)',lambda d:sum_field(d,'cpuSeconds')),('Peak RSS sum (MiB)',lambda d: (v/1048576 if (v:=sum_field(d,'peakRssBytes')) is not None else None)),('JS/CSS transfer sum (KiB)',lambda d:(v/1024 if (v:=sum_field(d,'codeTransferBytes')) is not None else None)),('WMS GetCapabilities',lambda d:sum_field(d,'capabilityRequests')),('WMS GetMap',lambda d:sum_field(d,'mapRequests')),('Nginx CPU (s)',server_cpu)]:
    b,c,r=[getter(data[n]) for n in variants]
    lines.append('| '+label+' | '+fmt(b)+' | '+fmt(c)+' | '+fmt(r)+' | '+change(percent(c,b))+' | '+change(percent(r,b))+' |')
report='\n'.join(lines)+'\n'
(root/'summary.md').write_text(report)
(root/'metrics.json').write_text(json.dumps(data,indent=2))
print(report)
if os.environ.get('GITHUB_STEP_SUMMARY'):
    with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as f: f.write(report)
