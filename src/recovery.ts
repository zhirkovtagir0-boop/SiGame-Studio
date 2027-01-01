import type JSZip from "jszip";
import type { Snapshot } from "./history";
import { openArchive } from "./siq";

interface Draft { xml: string; contentPath: string; name: string; updatedAt: number }
const DB_NAME = "sigame-studio-recovery";
const STORE = "draft";
let db: Promise<IDBDatabase> | undefined;
let lastArchive: JSZip | undefined;

function connect(): Promise<IDBDatabase> {
  if (db) return db;
  db = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); db = undefined; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  return db;
}
async function read<T>(key: string): Promise<T | undefined> {
  const database = await connect();
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE).objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}
async function write(change: (store: IDBObjectStore) => void): Promise<void> {
  const database = await connect();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
    change(transaction.objectStore(STORE));
  });
}
export async function draftInfo(): Promise<Draft | undefined> { return read<Draft>("metadata"); }
export async function loadDraft(): Promise<Snapshot | undefined> {
  const database = await connect();
  const result = await new Promise<{ draft?: Draft; zip?: Blob }>((resolve, reject) => {
    const transaction = database.transaction(STORE);
    const store = transaction.objectStore(STORE);
    const metadata = store.get("metadata"), archive = store.get("archive");
    transaction.oncomplete = () => resolve({ draft:metadata.result, zip:archive.result });
    transaction.onerror = () => reject(transaction.error);
  });
  if (!result.draft || !result.zip) return undefined;
  const archive = await openArchive(result.zip);
  lastArchive = archive;
  return { xml:result.draft.xml, contentPath:result.draft.contentPath, archive };
}
export async function saveDraft(value: Snapshot, name: string): Promise<void> {
  const zip = value.archive !== lastArchive ? await value.archive.generateAsync({ type:"blob", compression:"DEFLATE" }) : undefined;
  await write(store => {
    if (zip) store.put(zip, "archive");
    store.put({ xml:value.xml, contentPath:value.contentPath, name, updatedAt:Date.now() } satisfies Draft, "metadata");
  });
  lastArchive = value.archive;
}
export async function clearDraft(): Promise<void> {
  await write(store => store.clear());
  lastArchive = undefined;
}
