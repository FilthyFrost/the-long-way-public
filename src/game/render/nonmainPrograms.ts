import * as THREE from 'three';

export interface ProgramDescriptor {
  owner: string;
  object: THREE.Object3D;
  camera: THREE.Camera;
  scene: THREE.Scene;
  target: THREE.WebGLRenderTarget;
  face?: number;
}
export interface NonmainPreparationReceipt {
  status: 'ready' | 'partial' | 'timeout';
  elapsedMs: number;
  owners: { owner: string; status: 'pending' | 'ready' | 'failed' | 'timeout'; submitMs: number; reason?: string }[];
}

/** Loading-only compilation. Restore all live renderer state before awaiting. */
export async function prepareNonmainPrograms(renderer: THREE.WebGLRenderer, descriptors: readonly ProgramDescriptor[], timeoutMs=30000): Promise<NonmainPreparationReceipt> {
  const start = performance.now();
  const receipt: NonmainPreparationReceipt = { status: 'ready', elapsedMs: 0, owners: [] };
  const pending: Promise<void>[] = [];
  let closed=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const budget=Number.isFinite(timeoutMs)?Math.max(0,timeoutMs):30000;
  for (const descriptor of descriptors) {
    const row: NonmainPreparationReceipt['owners'][number] = { owner: descriptor.owner, status: 'pending', submitMs: 0 };
    receipt.owners.push(row);
    if(performance.now()-start>=budget){row.status='timeout';row.reason='Loading preparation deadline exceeded before submission';receipt.status='timeout';continue;}
    const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const viewport = renderer.getViewport(new THREE.Vector4()), scissor = renderer.getScissor(new THREE.Vector4()), test = renderer.getScissorTest();
    const submitStart = performance.now();
    const fail = (error: unknown): void => { if(closed)return;row.status = 'failed'; row.reason = String(error); if(receipt.status!=='timeout')receipt.status = 'partial'; };
    try {
      renderer.setRenderTarget(descriptor.target, descriptor.face ?? 0, 0);
      // Attach rejection handler immediately; no private scene is drawn.
      pending.push(renderer.compileAsync(descriptor.object, descriptor.camera, descriptor.scene).then(() => {if(!closed&&row.status==='pending')row.status='ready';}, fail));
    } catch (error) { fail(error); }
    finally {
      try {
        renderer.setRenderTarget(target, face, mip);
        renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(test);
      } catch (error) { fail(error); }
      row.submitMs = performance.now() - submitStart;
    }
  }
  try {
    const settled=await Promise.race([Promise.all(pending).then(()=>true),new Promise<false>(resolve=>{timer=setTimeout(()=>resolve(false),Math.max(0,budget-(performance.now()-start)));})]);
    if(!settled){receipt.status='timeout';for(const row of receipt.owners)if(row.status==='pending'){row.status='timeout';row.reason='Compilation readiness deadline exceeded';}}
  }finally{closed=true;if(timer!==undefined)clearTimeout(timer);receipt.elapsedMs=performance.now()-start;}
  return receipt;
}
