import json
from pathlib import Path
from collections import defaultdict

ROOT = Path(__file__).parent

def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))

def profile_summary(folder, report):
    path = folder / 'live.cpuprofile'
    if not path.exists():
        return None
    p = read(path)
    nodes = {n['id']: n for n in p['nodes']}
    clock = report.get('profileClock', {})
    metrics = clock.get('metrics', {})
    offset = metrics.get('NavigationStart')
    if offset is None:
        return {'alignment': 'No NavigationStart clock receipt'}
    offset *= 1000
    bracket = [metrics['Timestamp']*1000-clock['perfAfter'], metrics['Timestamp']*1000-clock['perfBefore']]
    frames = [s for s in report['data']['samples'] if s['phase']=='drive-live']
    totals, longtotals = defaultdict(float), defaultdict(float)
    topframes = sorted(frames, key=lambda s:s['cpu'], reverse=True)[:20]
    detail = [dict(at=s['at'], cpu=s['cpu'], gap=s['gap'], programs=s['programs'], selfMs={}) for s in topframes]
    t = p['startTime']/1000-offset
    fi = 0
    for node, us in zip(p['samples'], p['timeDeltas']):
        previous = t
        t += us/1000
        while fi<len(frames) and frames[fi]['at']+frames[fi]['cpu'] < previous:
            fi+=1
        frame=nodes[node]['callFrame']
        key=f"{frame['functionName'] or '(anonymous)'} {frame['url']}:{frame['lineNumber']+1}"
        for s in frames[fi:fi+2]:
            overlap=max(0,min(t,s['at']+s['cpu'])-max(previous,s['at']))
            if overlap:
                totals[key]+=overlap
                if s['cpu']>16.667: longtotals[key]+=overlap
        for s in detail:
            overlap=max(0,min(t,s['at']+s['cpu'])-max(previous,s['at']))
            if overlap: s['selfMs'][key]=s['selfMs'].get(key,0)+overlap
    ranked=lambda d: sorted(d.items(),key=lambda x:x[1],reverse=True)[:30]
    for s in detail:s['selfMs']=ranked(s['selfMs'])
    return dict(diagnosticOnly=True, navigationOffsetMs=offset, offsetBracketMs=bracket,
        clockAgreement=bracket[0]-.1<=offset<=bracket[1]+.1,
        liveSelfMs=ranked(totals), longFrameSelfMs=ranked(longtotals), topFrames=detail)

def summarize():
    reports=[]
    for folder in sorted(ROOT.glob('round23*')):
        if not folder.is_dir() or not (folder/'report.json').exists():continue
        r=read(folder/'report.json')
        out={k:r.get(k) for k in ['label','sourceCommit','failure','concurrentWork','profile','gpuQueries','summaries','profileClock']}
        out['folder']=folder.name
        out['results']=[{k:x.get(k) for k in ['action','passed','failure','coverage','rows']} for x in r.get('results',[])]
        out['candidates']=r.get('data',{}).get('candidates')
        out['profileSummary']=profile_summary(folder,r)
        reports.append(out)
    (ROOT/'round23-summary.json').write_text(json.dumps(reports,indent=2),encoding='utf-8')
    print(json.dumps([dict(folder=r['folder'],failure=r['failure'],phases=[dict(phase=s['phase'],fps=s['actualRenderedFps'],cpuP99=s['cpu']['p99'],maxGap=s['gap']['max']) for s in r['summaries'] or [] if s['phase'].endswith('-live') or s['phase'].startswith('interaction-')]) for r in reports],indent=2))

if __name__=='__main__':summarize()
