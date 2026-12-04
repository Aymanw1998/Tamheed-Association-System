// IndexedDB for the tests (the downloads for listening offline, owner
// 2026-12-03); jsdom has none, nor structuredClone, which it needs.
import v8 from "v8";

if (typeof global.structuredClone !== "function") global.structuredClone = (value) => v8.deserialize(v8.serialize(value));
// eslint-disable-next-line import/first
require("fake-indexeddb/auto");
