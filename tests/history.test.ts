import { indexedDB } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { listHistory, removeHistory, saveHistory, getHistory, type HistoryEntry } from "../src/data/history.ts";
import { buildExample } from "./helpers.ts";

const databaseName = "relationship-visualizer";
const storeName = "dataset-history";
const dataset = buildExample("ash-tower");

function entry(key: string, openedAt: number, title = key): HistoryEntry {
  return {
    key,
    kind: "url",
    data: key,
    url: `https://example.com/${key}.json`,
    title,
    people: dataset.characters.length,
    savedAt: 1,
    openedAt,
    dataset,
  };
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function inject(value: unknown): Promise<void> {
  const database = await requestResult(indexedDB.open(databaseName, 1));
  const transaction = database.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).put(value);
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
  database.close();
}

async function readStored(key: string): Promise<unknown> {
  const database = await requestResult(indexedDB.open(databaseName, 1));
  const value = await requestResult(database.transaction(storeName, "readonly").objectStore(storeName).get(key));
  database.close();
  return value;
}

Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: indexedDB });

beforeEach(async () => {
  await Promise.all((await listHistory()).map(({ key }) => removeHistory(key)));
});

describe("データセットの履歴", () => {
  it("保存し、開いた順の新しいものから一覧にする", async () => {
    await saveHistory(entry("owner/old", 10));
    await saveHistory(entry("owner/new", 30));
    await saveHistory(entry("owner/middle", 20));

    expect((await listHistory()).map(({ key }) => key)).toEqual(["owner/new", "owner/middle", "owner/old"]);
  });

  it("同じキーの保存で内容を更新する", async () => {
    await saveHistory(entry("owner/data", 10, "古い名前"));
    await saveHistory(entry("owner/data", 20, "新しい名前"));

    expect(await getHistory("owner/data")).toMatchObject({ title: "新しい名前", openedAt: 20 });
    expect(await listHistory()).toHaveLength(1);
  });

  it("手元のファイルも id をキーに保存する", async () => {
    const file: HistoryEntry = {
      ...entry(`file:${dataset.meta.id}`, 10),
      key: `file:${dataset.meta.id}`,
      kind: "file",
      data: undefined,
      url: undefined,
    };
    await saveHistory(file);

    expect(await getHistory(file.key)).toMatchObject({ kind: "file", key: file.key });
  });

  it("個別に削除する", async () => {
    await saveHistory(entry("owner/keep", 10));
    await saveHistory(entry("owner/remove", 20));
    await removeHistory("owner/remove");

    expect((await listHistory()).map(({ key }) => key)).toEqual(["owner/keep"]);
    expect(await getHistory("owner/remove")).toBeUndefined();
  });

  it("不正なキャッシュは一覧から捨ててストアから削除する", async () => {
    const invalid = structuredClone(dataset);
    invalid.meta.schema_version = "2.0";
    await inject({ ...entry("owner/invalid", 10), dataset: invalid });

    expect(await listHistory()).toEqual([]);
    expect(await readStored("owner/invalid")).toBeUndefined();
  });

  it("データセットのスキーマが不正なキャッシュも一覧から捨てる", async () => {
    await inject({
      ...entry("owner/invalid-schema", 10),
      dataset: { ...dataset, characters: "invalid" },
    });

    expect(await listHistory()).toEqual([]);
    expect(await readStored("owner/invalid-schema")).toBeUndefined();
  });

  it("getHistory でも不正なキャッシュを削除する", async () => {
    const invalid = structuredClone(dataset);
    invalid.meta.schema_version = "2.0";
    await inject({ ...entry("owner/invalid", 10), dataset: invalid });

    expect(await getHistory("owner/invalid")).toBeUndefined();
    expect(await readStored("owner/invalid")).toBeUndefined();
  });

  it("IndexedDB が使えなくても保存・読み込みは失敗しない", async () => {
    const original = globalThis.indexedDB;
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    try {
      await expect(saveHistory(entry("owner/no-storage", 10))).resolves.toBeUndefined();
      await expect(listHistory()).resolves.toEqual([]);
      await expect(getHistory("owner/no-storage")).resolves.toBeUndefined();
      await expect(removeHistory("owner/no-storage")).resolves.toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: original });
    }
  });
});
