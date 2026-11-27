import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { PartThumbs } from '../../src/game/modcar/thumbs';
const turn = () => new Promise<void>(resolve => setImmediate(resolve));
const internal = (t: PartThumbs) => t as unknown as { ensure(): THREE.WebGLRenderer; draw(o: THREE.Object3D | null, p?: number, q?: number, warm?: boolean): unknown; waitSubmitted(r: THREE.WebGLRenderer): Promise<string> };

it('warms the original icon scene using actual attributes and never encodes or publishes a PNG', async () => {
  const thumbs = new PartThumbs(), encoded = vi.fn(), submitted: THREE.Mesh[] = [];
  const renderer = { render: (scene: THREE.Scene) => scene.traverse(o => { if ((o as THREE.Mesh).isMesh) submitted.push(o as THREE.Mesh); }), domElement: { toDataURL: encoded }, dispose: vi.fn() };
  vi.spyOn(internal(thumbs), 'ensure').mockReturnValue(renderer as unknown as THREE.WebGLRenderer);
  vi.spyOn(internal(thumbs), 'waitSubmitted').mockResolvedValue('');
  const source = new THREE.Group();
  for (const size of [3, 4]) {
    const geometry = new THREE.BoxGeometry();
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * size).fill(1), size));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
    mesh.position.x = size; source.add(mesh);
  }
  const originals = source.children.map(o => (o as THREE.Mesh).geometry);
  await thumbs.prepare([source]);
  expect(thumbs.prepareStats.completed).toBe(true); expect(thumbs.prepareStats.models).toBe(1);
  expect(encoded).not.toHaveBeenCalled(); expect(thumbs.snapshotStats).toBeNull();
  expect(submitted.some(m => m.geometry.getAttribute('color').itemSize === 3)).toBe(true);
  expect(submitted.some(m => m.geometry.getAttribute('color').itemSize === 4)).toBe(true);
  for (const m of submitted) expect(originals).toContain(m.geometry);
  expect(source.parent).toBeNull(); expect(source.children).toHaveLength(2);
  thumbs.dispose();
});

it('holds the canvas while preparation waits and resumes ordinary requests afterward', async () => {
  const thumbs = new PartThumbs(), done = vi.fn();
  vi.spyOn(internal(thumbs), 'ensure').mockReturnValue({} as THREE.WebGLRenderer);
  const draw = vi.spyOn(internal(thumbs), 'draw').mockReturnValue('ordinary');
  let release!: (v: string) => void;
  vi.spyOn(internal(thumbs), 'waitSubmitted').mockImplementation(() => new Promise(resolve => { release = resolve; }));
  const prepared = thumbs.prepare([new THREE.Group()]); await turn();
  thumbs.request('a', async () => new THREE.Group(), done); thumbs.pump(); await turn();
  expect(draw).toHaveBeenCalledTimes(1); expect(done).not.toHaveBeenCalled();
  release(''); await prepared; thumbs.pump(); await turn();
  expect(draw).toHaveBeenCalledTimes(2); expect(done).toHaveBeenCalledWith('ordinary'); thumbs.dispose();
});

it('abandons failed preparation without blocking requests and stops after disposal', async () => {
  for (const dispose of [false, true]) {
    const thumbs = new PartThumbs();
    vi.spyOn(internal(thumbs), 'ensure').mockReturnValue({} as THREE.WebGLRenderer);
    const draw = vi.spyOn(internal(thumbs), 'draw').mockReturnValue(null);
    vi.spyOn(internal(thumbs), 'waitSubmitted').mockImplementation(async () => { if (dispose) thumbs.dispose(); return dispose ? 'disposed' : 'fence-failed'; });
    await thumbs.prepare([new THREE.Group(), new THREE.Group()]);
    expect(draw).toHaveBeenCalledTimes(1); expect(thumbs.prepareStats.completed).toBe(false);
    expect(thumbs.prepareStats.reason).toBe(dispose ? 'disposed' : 'fence-failed'); thumbs.dispose();
  }
});
