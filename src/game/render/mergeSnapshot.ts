import * as THREE from 'three';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
type Source = { object: THREE.Object3D; look: object; readLook?: ()=>object };
interface ArrayStamp { attribute: Attribute; array: ArrayLike<number>; values: Float64Array; schema: string; }
interface NodeStamp {
  node: THREE.Object3D; parent: THREE.Object3D | null; name: string; visible: boolean; skip: boolean;
  matrix: THREE.Matrix4; geometry: THREE.BufferGeometry | null;
  attrs: Array<[string,ArrayStamp]>; index: ArrayStamp | null;
  materials: THREE.Material[]; materialNames: string[]; tags: string; groups: string;
}
const schema = (a: Attribute): string => {
  const interleaved = a instanceof THREE.InterleavedBufferAttribute;
  return [a.count,a.itemSize,a.normalized,interleaved?a.offset:0,interleaved?a.data.stride:0].join(':');
};
const arrayStamp = (a: Attribute): ArrayStamp => ({attribute:a,array:a.array,values:Float64Array.from(a.array),schema:schema(a)});
const sameArray = (s: ArrayStamp, a: Attribute): boolean => {
  if(s.attribute!==a||s.array!==a.array||s.schema!==schema(a)||s.values.length!==a.array.length)return false;
  for(let i=0;i<s.values.length;i++)if(!Object.is(s.values[i],a.array[i]))return false;
  return true;
};
const tags = (o: THREE.Object3D): string => JSON.stringify([o.userData.mat,o.userData.mover,o.userData.ghostDepth,o.userData.ghostXray,(o as THREE.Mesh).geometry?.userData.crustGroups]);
const materialNames = (m: THREE.Material[]): string[] => m.map(x=>JSON.stringify([x.name,x.userData.carName]));
const groups = (g: THREE.BufferGeometry): string => JSON.stringify([g.groups,g.drawRange]);

/** Conservative exact pre-publication lease. No tolerance or geometry version-only assumptions.
 * Guard cost is O(source attribute values), outside the merge's soft time budget: measure it. */
export class MergeSnapshot {
  private readonly nodes: NodeStamp[] = [];
  private readonly frameMatrix: THREE.Matrix4;
  private readonly roots: THREE.Object3D[];
  private readonly looks: string[];
  constructor(private readonly frame: THREE.Object3D, private readonly sources: Source[], private readonly skip: (o: THREE.Object3D)=>boolean) {
    frame.updateMatrixWorld(true);
    this.frameMatrix=frame.matrixWorld.clone();
    this.roots=sources.map(s=>s.object);this.looks=sources.map(s=>JSON.stringify(s.readLook?.()??s.look));
    for(const source of sources) source.object.traverse(node=>{
      const mesh=node as THREE.Mesh,geometry=mesh.isMesh?mesh.geometry:null;
      const materials=mesh.isMesh?(Array.isArray(mesh.material)?mesh.material.slice():[mesh.material]):[];
      this.nodes.push({node,parent:node.parent,name:node.name,visible:node.visible,skip:skip(node),matrix:node.matrixWorld.clone(),geometry,
        attrs:geometry?Object.entries(geometry.attributes).map(([k,a])=>[k,arrayStamp(a)]):[],
        index:geometry?.index?arrayStamp(geometry.index):null,materials,materialNames:materialNames(materials),tags:tags(node),groups:geometry?groups(geometry):''});
    });
  }
  valid(): boolean {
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
        if(attrs.length!==s.attrs.length||attrs.some(([k,a],i)=>k!==s.attrs[i][0]||!sameArray(s.attrs[i][1],a))){valid=false;return;}
        if(geometry.index?(!s.index||!sameArray(s.index,geometry.index)):!!s.index)valid=false;
      });
    }
    return valid&&at===this.nodes.length;
  }
}
