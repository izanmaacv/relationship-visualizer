import { describe, expect, it } from "vitest";
import { linkedDataset, withData } from "../src/data/datasetLink.ts";

const raw = (repo: string) => `https://raw.githubusercontent.com/${repo}/HEAD/dist/dataset.json`;
const rawRef = (repo: string, ref: string) => `https://raw.githubusercontent.com/${repo}/${ref}/dist/dataset.json`;

describe("画面のURLで作品を指定する", () => {
  it("旧一覧のeuropean-royalty idを読み替える", () => {
    expect(linkedDataset("european-royalty")).toEqual({
      id: "izanmaacv/dataset-european-royalty",
      url: raw("izanmaacv/dataset-european-royalty"),
    });
    expect(linkedDataset("ash-tower")).toBeUndefined();
    expect(linkedDataset("twin-crowns")).toBeUndefined();
  });

  it.each(["a-b/data.set", "https://github.com/a-b/data.set", "https://github.com/a-b/data.set.git", "a-b/data.set/"])(
    "GitHubのリポジトリを指定できる: %s",
    (data) => expect(linkedDataset(data)).toEqual({ id: "a-b/data.set", url: raw("a-b/data.set") }),
  );

  it.each([
    ["a-b/data.set@v1.2.3", "a-b/data.set", "v1.2.3"],
    ["https://github.com/a-b/data.set@release/2026", "a-b/data.set", "release/2026"],
    ["a-b/data.set.git@main", "a-b/data.set", "main"],
  ])("GitHubのrefを固定できる: %s", (input, repo, ref) => {
    expect(linkedDataset(input)).toEqual({ id: `${repo}@${ref}`, url: rawRef(repo, ref) });
  });

  it("統合JSONのURLを指定できる", () => {
    const url = "https://example.com/data/dataset.json?v=1";
    expect(linkedDataset(url)).toEqual({ id: url, url });
  });

  it.each([
    "none",
    "javascript:alert(1)",
    "data:application/json,{}",
    "../secret.json",
    "https://",
    "a-b/data.set@release/../main",
  ])(
    "読めない指定を断る: %s",
    (data) => expect(linkedDataset(data)).toBeUndefined(),
  );

  it("アドレスを書き換えて、読み戻せる", () => {
    expect(withData("https://app.example/?x=1&data=old#h", "a/b")).toBe("https://app.example/?x=1&data=a/b#h");
    expect(withData("https://app.example/?data=old", undefined)).toBe("https://app.example/");
    const url = "https://example.com/d.json?v=1&w=a%2Fb#c";
    expect(new URL(withData("https://app.example/", url)).searchParams.get("data")).toBe(url);
    const pinned = "a-b/data.set@release/v1";
    expect(new URL(withData("https://app.example/", pinned)).searchParams.get("data")).toBe(pinned);
  });

  it("リポジトリのrefを読みやすく保ち、ほかのパラメーターも残す", () => {
    const data = "izanmaacv/dataset-european-royalty@v1.0";
    const href = withData("https://app.example/?mode=map&data=old&x=a%2Fb#section", data);
    expect(href).toBe("https://app.example/?mode=map&x=a%2Fb&data=izanmaacv/dataset-european-royalty@v1.0#section");
    expect(new URL(href).searchParams.get("data")).toBe(data);
  });
});
