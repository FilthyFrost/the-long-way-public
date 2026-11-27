import fs from 'node:fs';
import path from 'node:path';
const dir=process.argv[2];
if(!dir)throw Error('directory required');
const p=JSON.parse(fs.readFileSync(path.join(dir,'live.cpuprofile'),'utf8')),r=JSON.parse(fs.readFileSync(path.join(dir,'report.json'),'utf8'));
const nodes=new Map(p.nodes.map(n=>[n.id,n])),parents=new Map();for(const n of p.nodes)for(const id of n.children??[])parents.set(id,n.id);
const label=n=>`${n.callFrame.functionName||'(anonymous)'} ${n.callFrame.url}:${n.callFrame.lineNumber+1}`;
const own=new Map(),inclusive=new Map(),samples=[];let t=p.startTime;
for(let i=0;i<p.samples.length;i++){const id=p.samples[i],d=p.timeDeltas[i]??0;t+=d;own.set(id,(own.get(id)??0)+d);let v=id;while(v){inclusive.set(v,(inclusive.get(v)??0)+d);v=parents.get(v);}samples.push({id,t,d});}
const top=m=>[...m].sort((a,b)=>b[1]-a[1]).slice(0,45).map(([id,us])=>({ms:us/1000,frame:label(nodes.get(id))}));
const rows=r.data.samples.filter(x=>['profiler-settle','drive-setup','drive-live','garage-live'].includes(x.phase));
const end=rows.at(-1).at+rows.at(-1).cpu,offset=end-p.endTime/1000;
const longs=[...rows].sort((a,b)=>b.cpu-a.cpu).slice(0,12).map(row=>{const hits=new Map();for(const s of samples){const at=s.t/1000+offset;if(at>=row.at&&at<=row.at+row.cpu)hits.set(s.id,(hits.get(s.id)??0)+s.d);}return{at:row.at,cpu:row.cpu,gap:row.gap,phase:row.phase,roadS:row.roadS,top:[...hits].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([id,us])=>{const stack=[];let v=id;while(v){stack.push(label(nodes.get(v)));v=parents.get(v);}return{ms:us/1000,stack};})};});
const out={diagnosticOnly:true,timeAlignment:'Approximate: last sampled frame end aligned with Profiler.endTime; CPU profile/CDP stop boundary may offset long-frame assignments by one or more frames.',durationMs:(p.endTime-p.startTime)/1000,self:top(own),inclusive:top(inclusive),longFrames:longs};
fs.writeFileSync(path.join(dir,'profile-summary.json'),JSON.stringify(out,null,2));console.log(JSON.stringify({self:out.self.slice(0,20),longFrames:out.longFrames.slice(0,4)},null,2));
