/** Exact raw byte lease for typed geometry buffers. No version-only assumption. */
export class GeometryBytes {
  private readonly array: ArrayBufferView;
  private readonly source: Uint8Array;
  private readonly copy: Uint8Array;
  private readonly sourceWords: Uint32Array | null;
  private readonly copyWords: Uint32Array | null;
  private readonly wordBytes: number;

  constructor(array: ArrayBufferView) {
    this.array = array;
    this.source = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    this.copy = this.source.slice();
    this.wordBytes = array.byteOffset % 4 === 0 ? array.byteLength - array.byteLength % 4 : 0;
    this.sourceWords = this.wordBytes ? new Uint32Array(array.buffer, array.byteOffset, this.wordBytes / 4) : null;
    this.copyWords = this.wordBytes ? new Uint32Array(this.copy.buffer, 0, this.wordBytes / 4) : null;
  }

  matches(): boolean {
    if (this.array.byteLength !== this.copy.byteLength || this.source.byteLength !== this.copy.byteLength) return false;
    const a = this.sourceWords, b = this.copyWords;
    if (a && b) {
      let i = 0;
      const last = a.length - a.length % 4;
      for (; i < last; i += 4) {
        if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) return false;
      }
      for (; i < a.length; i++) if (a[i] !== b[i]) return false;
    }
    for (let i = this.wordBytes; i < this.source.length; i++) if (this.source[i] !== this.copy[i]) return false;
    return true;
  }
}
