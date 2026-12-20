// Storage layer: MongoDB when available, otherwise a local JSON file store.
// Both expose the same small collection API so the rest of the app never cares which is used.
import fs from 'node:fs';
import path from 'node:path';
import { MongoClient } from 'mongodb';

const COLLECTIONS = ['users', 'repos', 'symbols', 'files', 'indexRuns', 'conversations', 'messages', 'activities', 'probes', 'verifications', 'settings'];

function matches(doc, filter = {}) {
  return Object.entries(filter).every(([k, v]) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && '$in' in v) return v.$in.includes(doc[k]);
    return doc[k] === v;
  });
}

class FileCollection {
  constructor(store, name) {
    this.store = store;
    this.name = name;
  }
  get docs() {
    if (!this.store.data[this.name]) this.store.data[this.name] = [];
    return this.store.data[this.name];
  }
  async insertOne(doc) {
    this.docs.push(structuredClone(doc));
    this.store.save();
    return doc;
  }
  async insertMany(docs) {
    for (const d of docs) this.docs.push(structuredClone(d));
    this.store.save();
    return docs;
  }
  async find(filter = {}, { sort, limit } = {}) {
    let out = this.docs.filter((d) => matches(d, filter));
    if (sort) {
      const [[key, dir]] = Object.entries(sort);
      out = [...out].sort((a, b) => (a[key] > b[key] ? dir : a[key] < b[key] ? -dir : 0));
    }
    if (limit) out = out.slice(0, limit);
    return structuredClone(out);
  }
  async findOne(filter = {}) {
    const d = this.docs.find((x) => matches(x, filter));
    return d ? structuredClone(d) : null;
  }
  async updateOne(filter, set) {
    const d = this.docs.find((x) => matches(x, filter));
    if (d) {
      Object.assign(d, structuredClone(set));
      this.store.save();
    }
    return d ? 1 : 0;
  }
  async deleteMany(filter = {}) {
    const before = this.docs.length;
    this.store.data[this.name] = this.docs.filter((d) => !matches(d, filter));
    this.store.save();
    return before - this.store.data[this.name].length;
  }
  async count(filter = {}) {
    return this.docs.filter((d) => matches(d, filter)).length;
  }
}

class FileStore {
  constructor(file) {
    this.kind = 'Local file';
    this.file = file;
    this.data = Object.fromEntries(COLLECTIONS.map((c) => [c, []]));
    if (fs.existsSync(file)) {
      try {
        const loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (const c of Object.keys(loaded)) this.data[c] = loaded[c] || [];
      } catch {
        console.warn('[store] could not parse data file, starting fresh');
      }
    }
    this.timer = null;
  }
  collection(name) {
    return new FileCollection(this, name);
  }
  save() {
    // debounce disk writes
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 50);
  }
  flush() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data));
  }
}

class MongoCollection {
  constructor(col) {
    this.col = col;
  }
  strip(d) {
    if (!d) return d;
    const { _id, ...rest } = d;
    return rest;
  }
  async insertOne(doc) {
    await this.col.insertOne({ ...doc });
    return doc;
  }
  async insertMany(docs) {
    if (docs.length) await this.col.insertMany(docs.map((d) => ({ ...d })));
    return docs;
  }
  async find(filter = {}, { sort, limit } = {}) {
    let cur = this.col.find(filter);
    if (sort) cur = cur.sort(sort);
    if (limit) cur = cur.limit(limit);
    return (await cur.toArray()).map((d) => this.strip(d));
  }
  async findOne(filter = {}) {
    return this.strip(await this.col.findOne(filter));
  }
  async updateOne(filter, set) {
    const r = await this.col.updateOne(filter, { $set: set });
    return r.matchedCount;
  }
  async deleteMany(filter = {}) {
    const r = await this.col.deleteMany(filter);
    return r.deletedCount;
  }
  async count(filter = {}) {
    return this.col.countDocuments(filter);
  }
}

class MongoStore {
  constructor(client, db) {
    this.kind = 'MongoDB';
    this.client = client;
    this.db = db;
  }
  collection(name) {
    return new MongoCollection(this.db.collection(name));
  }
  flush() {}
}

export async function createStore({ mongoUri, dataFile, useMongo = true }) {
  if (useMongo && mongoUri) {
    try {
      const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 2500 });
      await client.connect();
      const db = client.db();
      await db.collection('symbols').createIndex({ repoId: 1, name: 1 });
      await db.collection('files').createIndex({ repoId: 1, path: 1 });
      await db.collection('users').createIndex({ email: 1 }, { unique: true });
      await db.collection('messages').createIndex({ conversationId: 1, createdAt: 1 });
      console.log(`[store] connected to MongoDB (${db.databaseName})`);
      return new MongoStore(client, db);
    } catch (err) {
      console.warn(`[store] MongoDB not reachable (${err.message}). Falling back to local file store.`);
    }
  }
  console.log(`[store] using local file store at ${dataFile}`);
  return new FileStore(dataFile);
}
