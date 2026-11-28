import json
from pathlib import Path
from collections import defaultdict
root=Path(__file__).parent;folder=root/'round26c-world-profile0'
r=json.loads((folder/'report.json').read_text(encoding='utf8'));p=json.loads((folder/'world.cpuprofile').read_text(encoding='utf8'));nodes={n['id']:n for n in p['nodes']};parents={c:n['id']for n in p['nodes']for c in n.get('children',[])}
c=r['worldProfile']['clock'];m=c['metrics'];offset=m['NavigationStart']*1000;bracket=[m['Timestamp']*1000-c['perfAfter'],m['Timestamp']*1000-c['perfBefore']]
a=next(x for x in r['results']if x['action']=='world-operations-native');out={'clock':{'offsetMs':offset,'bracketMs':bracket,'agrees':bracket[0]-.1<=offset<=bracket[1]+.1},'rows':[]}
intervals=[];t=p['startTime']/1000-offset
for node,us in zip(p['samples'],p['timeDeltas']):
 previous=t;t+=us/1000;intervals.append((previous,t,node))
def name(node):
 f=nodes[node]['callFrame'];return f"{f['functionName'] or '(anonymous)'} {f['url']}:{f['lineNumber']+1}"
def rank(d):return sorted(d.items(),key=lambda x:x[1],reverse=True)[:30]
for action in a['rows']:
 self=defaultdict(float);inclusive=defaultdict(float);long=[]
 for frame in action['samples']:
  if frame['cpu']<=16.667:continue
  fs=defaultdict(float);fi=defaultdict(float)
  for begin,end,node in intervals:
   overlap=max(0,min(end,frame['at']+frame['cpu'])-max(begin,frame['at']))
   if not overlap:continue
   self[name(node)]+=overlap;fs[name(node)]+=overlap
   visited=set()
   while node in nodes:
    key=name(node)
    if key not in visited:inclusive[key]+=overlap;fi[key]+=overlap;visited.add(key)
    if node not in parents:break
    node=parents[node]
  long.append({'at':frame['at'],'cpu':frame['cpu'],'gap':frame['gap'],'self':rank(fs),'inclusive':rank(fi)})
 out['rows'].append({'action':action['name'],'cycle':action['cycle'],'passed':action['passed'],'maxCpu':action['cpuMs']['max'],'maxGap':action['frameGapMs']['max'],'viewBefore':action['before'].get('viewState'),'viewAfter':action['after'].get('viewState'),'longFrames':long,'self':rank(self),'inclusive':rank(inclusive)})
(root/'round26-part-profile-attribution.json').write_text(json.dumps(out,indent=2),encoding='utf8')
print(json.dumps({'clock':out['clock'],'rows':[{'action':x['action'],'cycle':x['cycle'],'maxCpu':x['maxCpu'],'self':x['self'][:7],'inclusive':x['inclusive'][:10]}for x in out['rows']if x['longFrames']]},indent=2))
