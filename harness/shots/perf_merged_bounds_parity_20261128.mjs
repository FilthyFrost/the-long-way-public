// Recompute live merged bounds with native Three methods on detached geometries.
// No original bounds, attributes, source matrices or scene objects are modified.
export async function mergedBoundsParity(page) {
  return page.evaluate(async()=>{
    const THREE=await import('/node_modules/three/build/three.module.js'),rows=[],partRows=[];
    const same=(a,b)=>a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
    const bounds=g=>({box:g.boundingBox?[...g.boundingBox.min.toArray(),...g.boundingBox.max.toArray()]:null,sphere:g.boundingSphere?[...g.boundingSphere.center.toArray(),g.boundingSphere.radius]:null});
    for(const vehicle of window.__rt.game.vehicles){
      const group=vehicle.view.merged?.group;
      if(!group)continue;
      const merged=vehicle.view.merged;
      for(const [id,ranges] of merged.ranges){
        const original=new THREE.Box3();
        for(const range of ranges){
          const position=range.mesh.geometry.getAttribute('position');
          const view=new THREE.BufferAttribute(position.array.subarray(range.start*3,(range.start+range.count)*3),3);
          original.union(new THREE.Box3().setFromBufferAttribute(view));
        }
        const candidate=merged.boxOf(id),a=candidate?[...candidate.min.toArray(),...candidate.max.toArray()]:null,b=[...original.min.toArray(),...original.max.toArray()];
        partRows.push({frame:vehicle.build.frame,id,candidate:a,original:b,exact:!!a&&same(a,b)});
      }
      group.traverse(mesh=>{
        const source=mesh.geometry;if(!source?.attributes?.position)return;
        const before=bounds(source),clone=source.clone();
        try{
          THREE.BufferGeometry.prototype.computeBoundingSphere.call(clone);
          THREE.BufferGeometry.prototype.computeBoundingBox.call(clone);
          const original=bounds(clone),after=bounds(source);
          const boxRequired=mesh.name!=='merged:shadow-hull',boxExact=before.box?same(before.box,original.box):!boxRequired,sphereExact=!!before.sphere&&same(before.sphere,original.sphere);
          rows.push({frame:vehicle.build.frame,mesh:mesh.name,geometry:source.id,vertices:source.attributes.position.count,boxRequired,boxExact,sphereExact,sourceUnchanged:(before.box===null?after.box===null:!!after.box&&same(before.box,after.box))&&!!after.sphere&&same(before.sphere,after.sphere),candidate:before,original});
        }finally{clone.dispose();}
      });
    }
    return{action:'native-merged-bounds-exact-original',untimed:true,rows,partRows,passed:rows.length>0&&partRows.length>0&&partRows.every(r=>r.exact)&&rows.every(r=>r.boxExact&&r.sphereExact&&r.sourceUnchanged)};
  });
}

