// In-memory stand-in for the slice of the Mongoose API the server uses.
// Installed via Module._load interception BEFORE requiring src/server.js,
// so route integration tests run without a real MongoDB.
const Module = require('module');

const stores = new Map();

function matches(doc, q) {
    return Object.entries(q || {}).every(([k, v]) => {
        if (v && typeof v === 'object' && !(v instanceof Date)) {
            if ('$lt' in v) return doc[k] < v.$lt;
            return false;
        }
        return doc[k] === v;
    });
}

class Query {
    constructor(docs) {
        this.docs = docs;
        this._sort = null;
        this._limit = null;
    }
    sort(spec) {
        this._sort = spec;
        return this;
    }
    limit(n) {
        this._limit = n;
        return this;
    }
    then(res, rej) {
        let out = [...this.docs];
        if (this._sort) {
            const [k, dir] = Object.entries(this._sort)[0];
            out.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * dir);
        }
        if (this._limit != null) out = out.slice(0, this._limit);
        return Promise.resolve(out).then(res, rej);
    }
}

function makeModel(name, schema) {
    if (stores.has(name)) return stores.get(name).Model;
    const store = [];
    class Model {
        constructor(doc = {}) {
            Object.assign(this, doc);
            for (const [k, def] of Object.entries(schema.def || {})) {
                if (this[k] === undefined) {
                    if (Array.isArray(def.type)) this[k] = [];
                    else if (def.default !== undefined)
                        this[k] = def.default === Date.now ? new Date() : def.default;
                }
            }
            if (this._id === undefined) this._id = `${name}-${store.length + 1}`;
        }
        async save() {
            if (!store.includes(this)) store.push(this);
            return this;
        }
        static async findOne(q) {
            return store.find(d => matches(d, q)) || null;
        }
        static find(q = {}) {
            return new Query(store.filter(d => matches(d, q)));
        }
        static async deleteOne(q) {
            const i = store.findIndex(d => matches(d, q));
            if (i >= 0) store.splice(i, 1);
            return { deletedCount: i >= 0 ? 1 : 0 };
        }
        static async deleteMany(q) {
            let n = 0;
            for (let i = store.length - 1; i >= 0; i--) {
                if (matches(store[i], q)) {
                    store.splice(i, 1);
                    n++;
                }
            }
            return { deletedCount: n };
        }
        static async findOneAndUpdate(q, upd) {
            const d = store.find(x => matches(x, q));
            if (d) Object.assign(d, upd);
            return d || null;
        }
    }
    stores.set(name, { Model, store });
    return Model;
}

class Schema {
    constructor(def) {
        this.def = def;
    }
}

const fakeMongoose = {
    Schema,
    connect: async () => ({}),
    model: (name, schema) => makeModel(name, schema),
};

function install() {
    const origLoad = Module._load;
    Module._load = function (req, ...args) {
        if (req === 'mongoose') return fakeMongoose;
        return origLoad.call(this, req, ...args);
    };
    return stores;
}

module.exports = { install, stores };
