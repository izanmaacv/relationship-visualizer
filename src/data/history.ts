import { datasetSchema, type Dataset } from "../schema/schema.ts";
import { checkFormatVersion } from "../schema/version.ts";

const DATABASE_NAME = "relationship-visualizer";
const STORE_NAME = "dataset-history";

export interface HistoryEntry {
  key: string;
  kind: "url" | "file";
  data?: string;
  url?: string;
  title: string;
  people: number;
  savedAt: number;
  openedAt: number;
  dataset: Dataset;
}

let databasePromise: Promise<IDBDatabase | undefined> | undefined;

function openDatabase(): Promise<IDBDatabase | undefined> {
  let factory: IDBFactory | undefined;
  try {
    factory = globalThis.indexedDB;
  } catch {
    return Promise.resolve(undefined);
  }
  if (!factory) return Promise.resolve(undefined);
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve) => {
    try {
      const request = factory.open(DATABASE_NAME, 1);
      let settled = false;
      const finish = (database?: IDBDatabase) => {
        if (settled) {
          database?.close();
          return;
        }
        settled = true;
        resolve(database);
      };
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          databasePromise = undefined;
        };
        finish(database);
      };
      request.onerror = () => finish();
      request.onblocked = () => finish();
    } catch {
      resolve(undefined);
    }
  });

  return databasePromise;
}

function readRequest<T>(createRequest: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return openDatabase().then(
    (database) =>
      new Promise((resolve) => {
        if (!database) {
          resolve(undefined);
          return;
        }
        try {
          const transaction = database.transaction(STORE_NAME, "readonly");
          const request = createRequest(transaction.objectStore(STORE_NAME));
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(undefined);
          transaction.onabort = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

function writeRequest(action: (store: IDBObjectStore) => void): Promise<void> {
  return openDatabase().then(
    (database) =>
      new Promise((resolve) => {
        if (!database) {
          resolve();
          return;
        }
        try {
          const transaction = database.transaction(STORE_NAME, "readwrite");
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => resolve();
          transaction.onabort = () => resolve();
          action(transaction.objectStore(STORE_NAME));
        } catch {
          resolve();
        }
      }),
  );
}

function parsedEntry(value: unknown): HistoryEntry | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const entry = value as Record<string, unknown>;
  if (
    typeof entry.key !== "string" ||
    (entry.kind !== "url" && entry.kind !== "file") ||
    typeof entry.title !== "string" ||
    typeof entry.people !== "number" ||
    !Number.isInteger(entry.people) ||
    entry.people < 0 ||
    typeof entry.savedAt !== "number" ||
    !Number.isFinite(entry.savedAt) ||
    typeof entry.openedAt !== "number" ||
    !Number.isFinite(entry.openedAt)
  ) {
    return undefined;
  }

  const candidate = entry.dataset;
  if (typeof candidate !== "object" || candidate === null) return undefined;
  const meta = "meta" in candidate ? candidate.meta : undefined;
  const version =
    typeof meta === "object" && meta !== null && "schema_version" in meta ? meta.schema_version : undefined;
  if (!checkFormatVersion(version).ok) return undefined;
  const dataset = datasetSchema.safeParse(candidate);
  if (!dataset.success) return undefined;

  if (entry.kind === "url") {
    if (typeof entry.data !== "string" || entry.key !== entry.data || typeof entry.url !== "string") return undefined;
  } else if (entry.key !== `file:${dataset.data.meta.id}` || entry.data !== undefined) {
    return undefined;
  }

  return {
    key: entry.key,
    kind: entry.kind,
    ...(typeof entry.data === "string" ? { data: entry.data } : {}),
    ...(typeof entry.url === "string" ? { url: entry.url } : {}),
    title: entry.title,
    people: entry.people,
    savedAt: entry.savedAt,
    openedAt: entry.openedAt,
    dataset: dataset.data,
  };
}

function entryKey(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || !("key" in value)) return undefined;
  return typeof value.key === "string" ? value.key : undefined;
}

export async function listHistory(): Promise<HistoryEntry[]> {
  const values = await readRequest<unknown[]>((store) => store.getAll());
  if (!values) return [];

  const entries: HistoryEntry[] = [];
  const invalidKeys: string[] = [];
  for (const value of values) {
    const entry = parsedEntry(value);
    if (entry) entries.push(entry);
    else {
      const key = entryKey(value);
      if (key) invalidKeys.push(key);
    }
  }
  await Promise.all(invalidKeys.map(removeHistory));
  return entries.sort((a, b) => b.openedAt - a.openedAt);
}

export async function saveHistory(entry: HistoryEntry): Promise<void> {
  if (!parsedEntry(entry)) return;
  await writeRequest((store) => store.put(entry));
}

export async function removeHistory(key: string): Promise<void> {
  await writeRequest((store) => store.delete(key));
}

export async function getHistory(key: string): Promise<HistoryEntry | undefined> {
  const value = await readRequest<unknown>((store) => store.get(key));
  const entry = parsedEntry(value);
  if (!entry && value !== undefined) await removeHistory(key);
  return entry;
}
