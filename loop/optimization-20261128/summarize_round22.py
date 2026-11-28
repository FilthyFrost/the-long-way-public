import json,sys
from pathlib import Path
b=Path(__file__).parent
rows=[]
for path in sorted(b.glob('round22*/report.json')):
 p=json.loads(path.read_text(encoding='utf-8')); result={'label':p.get('label'),'source':p.get('sourceCommit'),'query':p.get('extraQuery'),'failure':p.get('failure'),'errors':p.get('errors'),'concurrent':p.get('concurrentWork',False),'queries':p.get('gpuQueries'),'candidates':p.get('data',{}).get('candidates'),'loadingWallMs':p.get('loadingWallMs')}
 result['live']=[s for s in p.get('summaries',[]) if s['phase'] in ['garage-live','drive-live']]
 result['gates']=[{'action':g.get('action'),'passed':g.get('passed'),'failure':g.get('failure'),'bytesExact':g.get('bytesExact'),'pixelsExact':g.get('pixelsExact'),'rows':len(g.get('rows',[])), 'maxActionGap':max([r.get('maxFrameGapMs',0) for r in g.get('rows',[])],default=None)} for g in p.get('results',[]) if g.get('passed') is not None or 'parity' in g.get('action','') or 'reload' in g.get('action','')]
 rows.append(result)
(b/'round22-summary.json').write_text(json.dumps(rows,indent=2),encoding='utf-8')
for r in rows:
 print(r['label'],'failure=',r['failure'],'query=',r['query'])
 for s in r['live']: print(' ',s['phase'],'fps',round(s['actualRenderedFps'],3),'CPU99',round(s['cpu']['p99'],2),'gap99/max',round(s['gap']['p99'],2),round(s['gap']['max'],2))
 print(' gates',r['gates'])

