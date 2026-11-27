import * as THREE from 'three';
import type { VariantPack, VariantRange } from './variantPack';

export const VARIANT_PRUNE_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('variantprune') === '1';

/** The union, not a regrouping: every instance and every surviving triangle retain their original order. */
export function activeVariantMask(picks: ArrayLike<number>, count: number, variants: number): number | null {
  if (!Number.isInteger(count) || count < 0 || count > picks.length || !Number.isInteger(variants) || variants < 1 || variants > 30) return null;
  let mask=0;
  for(let i=0;i<count;i++){const p=picks[i];if(!Number.isInteger(p)||p<0||p>=variants)return null;mask|=1<<p;}
  return mask;
}
interface State { geometry: THREE.BufferGeometry; index: THREE.BufferAttribute; enabled: boolean; valid: boolean; mask: number; written: number; savedRange: {start:number;count:number}; write:()=>void }
const states=new WeakMap<THREE.BufferGeometry,State>();
/** Native parity switch: same object/material/index-buffer identity, original full index stream when false. */
export function setVariantPruningEnabled(geometry:THREE.BufferGeometry,enabled:boolean):boolean {const s=states.get(geometry);if(!s||!s.valid)return false;s.enabled=enabled;s.write();return true;}

export class VariantIndexPruner {
  private readonly source: THREE.BufferAttribute;
  private readonly variant: THREE.BufferAttribute;
  private readonly sourceArray: Uint16Array | Uint32Array;
  private readonly variantArray: ArrayLike<number>;
  private readonly sourceVersion:number;
  private readonly variantVersion:number;
  private readonly ranges:readonly VariantRange[];
  private readonly all:number;
  private lastPick:THREE.BufferAttribute|null=null;
  private lastVersion=-1;
  private lastArray:ArrayLike<number>|null=null;
  private lastCount=-1;
  private mask=0;

  static create(pack:VariantPack):VariantIndexPruner|null {
    const index=pack.geometry.index,a=pack.geometry.getAttribute('aVar');
    if(!index||index.itemSize!==1||!(index.array instanceof Uint16Array||index.array instanceof Uint32Array)||!(a instanceof THREE.BufferAttribute)||a.itemSize!==1||a.normalized||!(a.array instanceof Float32Array)||!pack.ranges||!Number.isInteger(pack.variants)||pack.variants<1||pack.variants>30||pack.ranges.length!==pack.variants)return null;
    let end=0;for(let i=0;i<pack.ranges.length;i++){const r=pack.ranges[i];if(r.variant!==i||r.start!==end||!Number.isSafeInteger(r.count)||r.count<0||r.count%3!==0)return null;end+=r.count;}
    if(end!==index.count)return null;
    return new VariantIndexPruner(pack);
  }
  private constructor(pack:VariantPack){
    this.source=pack.geometry.index!;this.variant=pack.geometry.getAttribute('aVar') as THREE.BufferAttribute;
    this.sourceArray=this.source.array as Uint16Array|Uint32Array;this.variantArray=this.variant.array;
    this.sourceVersion=this.source.version;this.variantVersion=this.variant.version;
    this.ranges=pack.ranges!.map(r=>({...r}));this.all=(1<<pack.variants)-1;
  }
  apply(geometry:THREE.BufferGeometry,pick:THREE.BufferAttribute,count:number):void {
    if(count===0)return;
    let state=states.get(geometry);
    if(!state&&(geometry.drawRange.start!==0||geometry.drawRange.count<this.source.count))return;
    const valid=this.source.array===this.sourceArray&&this.source.version===this.sourceVersion&&this.variant.array===this.variantArray&&this.variant.version===this.variantVersion&&geometry.getAttribute('aVar')===this.variant&&(geometry.index===this.source||geometry.index===state?.index)&&pick.itemSize===1&&!pick.normalized&&pick.array instanceof Float32Array&&!(this.lastPick===pick&&this.lastArray!==pick.array&&this.lastVersion===pick.version);
    if(!valid){if(state){if(geometry.index===state.index){geometry.setIndex(this.source);geometry.setDrawRange(state.savedRange.start,state.savedRange.count);}state.written=-1;state.valid=false;}return;}
    if(state)state.valid=true;
    if(this.lastPick!==pick||this.lastArray!==pick.array||this.lastVersion!==pick.version||this.lastCount!==count){
      this.mask=activeVariantMask(pick.array,count,this.ranges.length)??this.all;
      this.lastPick=pick;this.lastArray=pick.array;this.lastVersion=pick.version;this.lastCount=count;
    }
    // All variants required: no index allocation/copy until this draw first benefits.
    if(!state&&this.mask===this.all)return;
    if(!state){
      const data=this.sourceArray.slice(),index=new THREE.BufferAttribute(data,1);index.setUsage(THREE.DynamicDrawUsage);
      state={geometry,index,enabled:true,valid:true,mask:this.mask,written:-1,savedRange:{...geometry.drawRange},write:()=>{}};
      const s=state;
      s.write=()=>{
        const mask=s.enabled?s.mask:this.all;if(mask===s.written)return;
        let at=0;for(const r of this.ranges)if(mask&(1<<r.variant)){data.set(this.sourceArray.subarray(r.start,r.start+r.count),at);at+=r.count;}
        index.clearUpdateRanges();if(at)index.addUpdateRange(0,at);index.needsUpdate=true;
        geometry.setIndex(index);geometry.setDrawRange(0,at);s.written=mask;
        geometry.userData.variantPrune={originalIndices:this.sourceArray.length,selectedIndices:at,usedMask:s.mask,enabled:s.enabled};
      };
      states.set(geometry,state);
    }
    state.mask=this.mask;state.write();
  }
}
