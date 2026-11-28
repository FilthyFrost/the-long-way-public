// Untimed native-module oracle. Operates only on detached clones of actual vehicle data.
export async function quickPerfParity(page) {
  return page.evaluate(async()=>{
    const {quickPerf,quickPerfUncached,quickPerfCache,compare}=await import('/src/core/modcar/stats.ts');
    const {derive}=await import('/src/core/modcar/derive.ts');
    const enabled=new URLSearchParams(location.search).get('quickperfcache')==='1',rows=[];
    const exact=(a,b)=>{
      if(Object.is(a,b))return true;
      if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
      const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&exact(a[k],b[k]));
    };
    const before={...quickPerfCache.stats};
    for(const vehicle of window.__rt.game.vehicles){
      const source=derive(structuredClone(vehicle.build));
      const cases=[['actual',()=>{}],['fuel-mass',d=>{d.spec.mass+=.00001;}],['wheel',d=>{d.wheels[0].rr+=.00001;d.wheels[0].grip[0]+=.00001;}],['engine',d=>{d.spec.engine.curve[0][1]+=.00001;}],['gear',d=>{d.spec.gearbox.ratios[0]+=.00001;}],['fluid-mass',d=>{d.spec.mass+=.014;}]];
      quickPerfCache.clear();const d=structuredClone(source);
      for(const [name,mutate] of cases){
        const initial={...quickPerfCache.stats};mutate(d);
        const oracle=quickPerfUncached(d),first=quickPerf(d),second=quickPerf(structuredClone(d));
        const after={...quickPerfCache.stats};
        rows.push({frame:vehicle.build.frame,name,exact:exact(first,oracle)&&exact(second,oracle),cardExact:exact(compare(oracle,first),compare(oracle,oracle)),misses:after.misses-initial.misses,hits:after.hits-initial.hits,counterExact:!enabled||(after.misses-initial.misses===1&&after.hits-initial.hits===1)});
      }
      const oracle=quickPerfUncached(d,false),actual=quickPerf(d,false);
      rows.push({frame:vehicle.build.frame,name:'cannot-drive',exact:exact(actual,oracle),cardExact:exact(compare(oracle,actual),compare(oracle,oracle)),counterExact:true});
      const first=quickPerf(d);first.mass=-999999;const second=quickPerf(d);
      rows.push({frame:vehicle.build.frame,name:'caller-mutation-isolated',exact:exact(second,quickPerfUncached(d)),cardExact:true,counterExact:true});
    }
    return{action:'native-quickperf-original-and-card-parity',untimed:true,detachedActualVehicleData:true,enabled,before,after:{...quickPerfCache.stats},rows,passed:rows.length>0&&rows.every(r=>r.exact&&r.cardExact&&r.counterExact)};
  });
}
