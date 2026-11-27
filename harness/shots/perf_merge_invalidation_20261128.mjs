// Untimed diagnostic only. Install by benchmark owner; never use these wrappers in clean FPS runs.
export async function installMergeInvalidationAudit(page) {
  return page.evaluate(async()=>{
    const {MergeSnapshot}=await import('/src/game/render/mergeSnapshot.ts');
    const original=MergeSnapshot.prototype.valid,rows=[];
    const matrixDiff=(a,b)=>a.elements.flatMap((v,i)=>v!==b.elements[i]?[{i,expected:v,actual:b.elements[i]}]:[]);
    MergeSnapshot.prototype.valid=function(bytes=true){
      const result=original.call(this,bytes);
      if(!result&&rows.length<32){
        const row={at:performance.now(),bytes,frameDelta:matrixDiff(this.frameMatrix,this.frame.matrixWorld),nodes:[]};
        for(const stamp of this.nodes){
          const node=stamp.node,delta=matrixDiff(stamp.matrix,node.matrixWorld),reasons=[];
          if(stamp.parent!==node.parent)reasons.push('parent');
          if(stamp.name!==node.name)reasons.push('name');
          if(stamp.visible!==node.visible)reasons.push('visible');
          if(stamp.skip!==this.skip(node))reasons.push('skip');
          if(delta.length)reasons.push('matrix');
          if(stamp.geometry!==(node.isMesh?node.geometry:null))reasons.push('geometry');
          if(reasons.length)row.nodes.push({name:node.name,id:node.id,skippedAtCapture:stamp.skip,reasons,delta});
          if(row.nodes.length>=12)break;
        }
        row.looks=this.sources.flatMap((source,i)=>JSON.stringify(source.readLook?.()??source.look)!==this.looks[i]?[{index:i,expected:this.looks[i],actual:JSON.stringify(source.readLook?.()??source.look)}]:[]);
        rows.push(row);
      }
      return result;
    };
    window.__mergeInvalidationAudit={rows,stop(){MergeSnapshot.prototype.valid=original;}};
    return{installed:true,scope:'Untimed diagnostic only; metadata reason subset, no attribution when empty'};
  });
}
