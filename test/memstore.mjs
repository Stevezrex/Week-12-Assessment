// In memory stand in for a Netlify Blobs store. Same conditional write rules.
export class MemStore {
  constructor({ latency = 0 } = {}) {
    this.m = new Map();
    this.n = 0;
    this.latency = latency;
    this.reads = 0;
    this.writes = 0;
  }
  async tick() {
    if (this.latency) await new Promise((r) => setTimeout(r, this.latency));
    else await Promise.resolve();
  }
  async get(key, opts = {}) {
    this.reads++;
    await this.tick();
    const e = this.m.get(key);
    if (!e) return null;
    return opts.type === 'json' ? JSON.parse(e.data) : e.data;
  }
  async getWithMetadata(key, opts = {}) {
    this.reads++;
    await this.tick();
    const e = this.m.get(key);
    if (!e) return null;
    return { data: opts.type === 'json' ? JSON.parse(e.data) : e.data, etag: e.etag, metadata: {} };
  }
  async setJSON(key, data, opts = {}) {
    await this.tick();
    const cur = this.m.get(key);
    if (opts.onlyIfNew && cur) return { modified: false };
    if (opts.onlyIfMatch !== undefined && (!cur || cur.etag !== opts.onlyIfMatch)) return { modified: false };
    this.writes++;
    const etag = `"v${++this.n}"`;
    this.m.set(key, { data: JSON.stringify(data), etag });
    return { modified: true, etag };
  }
  async delete(key) {
    await this.tick();
    this.m.delete(key);
  }
  list(opts = {}) {
    const blobs = [...this.m.entries()]
      .filter(([k]) => !opts.prefix || k.startsWith(opts.prefix))
      .map(([key, e]) => ({ key, etag: e.etag }));
    if (opts.paginate) {
      const self = this;
      return (async function* () {
        await self.tick();
        yield { blobs, directories: [] };
      })();
    }
    return Promise.resolve({ blobs, directories: [] });
  }
  resetCounts() { this.reads = 0; this.writes = 0; }
}
