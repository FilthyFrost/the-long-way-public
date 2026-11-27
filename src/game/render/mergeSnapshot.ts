import { GeometryBytes } from './geometryBytes';
import * as THREE from 'three';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
type Source = { object: THREE.Object3D; look: object; readLook?: ()=>object };
interface ArrayStamp { attribute: Attribute; array: ArrayLike<number>; values: GeometryBytes | null; schema: string; }
interface NodeStamp {
  node: THREE.Object3D; parent: THREE.Object3D | null; name: string; visible: boolean; skip: boolean;
  matrix: THREE.Matrix4; geometry: THREE.BufferGeometry | null;
  attrs: Array<[string,ArrayStamp]>; index: ArrayStamp | null;
  materials: THREE.Material[]; materialNames: string[]; tags: string; groups: string;
}
const schema = (a: Attribute): string => {
  const interleaved = a instanceof THREE.InterleavedBufferAttribute;
  return [a.count,a.itemSize,a.normalized,interleaved?a.offset:0,interleaved?a.data.stride:0,a.array.length,a.array.byteOffset,a.array.byteLength].join(':');
};
const arrayStamp = (a: Attribute, lazy: boolean): ArrayStamp => ({attribute:a,array:a.array,values:lazy ? null : new GeometryBytes(a.array),schema:schema(a)});
const sameArray = (s: ArrayStamp, a: Attribute, bytes = true): boolean => {
  if(s.attribute!==a||s.array!==a.array||s.schema!==schema(a))return false;
  return !bytes || s.values === null || s.values.matches();
};
const tags = (o: THREE.Object3D): string => JSON.stringify([o.userData.mat,o.userData.mover,o.userData.ghostDepth,o.userData.ghostXray,(o as THREE.Mesh).geometry?.userData.crustGroups]);
const materialNames = (m: THREE.Material[]): string[] => m.map(x=>JSON.stringify([x.name,x.userData.carName]));
const groups = (g: THREE.BufferGeometry): string => JSON.stringify([g.groups,g.drawRange]);

/** Exact source snapshot. valid(false) checks metadata only and must be paired with
 * an atomic validMesh check before each read AND valid() before publication.
 * Optional lazy capture records bytes at the first actual read, not at construction;
 * publication checks every recorded byte dependency, including overlapping views.
 * Full guards retain raw byte checks, without geometry version-only assumptions. */
export class MergeSnapshot {
  private readonly nodes: NodeStamp[] = [];
  private readonly meshes = new Map<THREE.Object3D, NodeStamp[]>();
  private readonly frameMatrix: THREE.Matrix4;
  private readonly roots: THREE.Object3D[];
  private readonly looks: string[];
  private readonly captured = new Map<ArrayLike<number>, GeometryBytes>();
  readonly captureStats = { arrays: 0, bytes: 0 };
  constructor(private readonly frame: THREE.Object3D, private readonly sources: Source[], private readonly skip: (o: THREE.Object3D)=>boolean, private readonly lazyCapture = false) {
    frame.updateMatrixWorld(true);
    this.frameMatrix=frame.matrixWorld.clone();
    this.roots=sources.map(s=>s.object);this.looks=sources.map(s=>JSON.stringify(s.readLook?.()??s.look));
    for(const source of sources) source.object.traverse(node=>{
      const mesh=node as THREE.Mesh,geometry=mesh.isMesh?mesh.geometry:null;
      const materials=mesh.isMesh?(Array.isArray(mesh.material)?mesh.material.slice():[mesh.material]):[];
      this.nodes.push({node,parent:node.parent,name:node.name,visible:node.visible,skip:skip(node),matrix:node.matrixWorld.clone(),geometry,
        attrs:geometry?Object.entries(geometry.attributes).map(([k,a])=>[k,arrayStamp(a,lazyCapture)]):[],
        index:geometry?.index?arrayStamp(geometry.index,lazyCapture):null,materials,materialNames:materialNames(materials),tags:tags(node),groups:geometry?groups(geometry):''});
    });
    for (const stamp of this.nodes) if (stamp.geometry) {
      const list = this.meshes.get(stamp.node);
      if (list) list.push(stamp); else this.meshes.set(stamp.node, [stamp]);
    }
  }
  /** Capture/check bytes immediately before one synchronous mesh copy. Unread geometry is not a dependency. */
  validMesh(mesh: THREE.Mesh): boolean {
    const stamps = this.meshes.get(mesh);
    if (!stamps?.length) return false;
    return stamps.every(s => {
      const g = mesh.geometry;
      if (g !== s.geometry) return false;
      const attrs = Object.entries(g.attributes);
      return attrs.length === s.attrs.length && attrs.every(([k,a],i) => k === s.attrs[i][0] && this.readArray(s.attrs[i][1],a))
        && (g.index ? !!s.index && this.readArray(s.index,g.index) : !s.index);
    });
  }
  private readArray(stamp: ArrayStamp, attribute: Attribute): boolean {
    if (!sameArray(stamp,attribute,false)) return false;
    if (!this.lazyCapture) return stamp.values!.matches();
    // Worker-writable shared memory cannot be leased across a synchronous CPU copy.
    if (typeof SharedArrayBuffer !== 'undefined' && attribute.array.buffer instanceof SharedArrayBuffer) return false;
    try {
      if (!stamp.values) {
        let captured = this.captured.get(attribute.array);
        if (!captured) {
          captured = new GeometryBytes(attribute.array);
          this.captured.set(attribute.array,captured);
          this.captureStats.arrays++; this.captureStats.bytes += attribute.array.byteLength;
          stamp.values = captured;
          // The typed-array copy and subsequent geometry read share this JS turn; no worker can write it.
          return true;
        }
        stamp.values = captured;
      }
      return stamp.values.matches();
    } catch { return false; }
  }
  valid(bytes = true): boolean {
    this.frame.updateMatrixWorld(true);
    if(!this.frame.matrixWorld.equals(this.frameMatrix)||this.sources.length!==this.roots.length)return false;
    let at=0,valid=true;
    for(let i=0;i<this.sources.length;i++){
      const source=this.sources[i];
      if(source.object!==this.roots[i]||JSON.stringify(source.readLook?.()??source.look)!==this.looks[i])return false;
      source.object.traverse(node=>{
        const s=this.nodes[at++],mesh=node as THREE.Mesh;
        if(!valid||!s||s.node!==node||s.parent!==node.parent||s.name!==node.name||s.visible!==node.visible||s.skip!==this.skip(node)||!s.matrix.equals(node.matrixWorld)||s.tags!==tags(node)){valid=false;return;}
        const geometry=mesh.isMesh?mesh.geometry:null;
        if(geometry!==s.geometry){valid=false;return;}
        if(!geometry)return;
        const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
        if(materials.length!==s.materials.length||materials.some((m,i)=>m!==s.materials[i])||JSON.stringify(materialNames(materials))!==JSON.stringify(s.materialNames)||groups(geometry)!==s.groups){valid=false;return;}
        const attrs=Object.entries(geometry.attributes);
        if(attrs.length!==s.attrs.length||attrs.some(([k,a],i)=>k!==s.attrs[i][0]||!sameArray(s.attrs[i][1],a,bytes&&!this.lazyCapture))){valid=false;return;}
        if(geometry.index?(!s.index||!sameArray(s.index,geometry.index,bytes&&!this.lazyCapture)):!!s.index)valid=false;
      });
    }
    if (!valid || at !== this.nodes.length) return false;
    if (bytes && this.lazyCapture) for (const captured of this.captured.values()) if (!captured.matches()) return false;
    return true;
  }
}
