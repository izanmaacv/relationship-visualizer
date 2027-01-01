const GITHUB = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9-]+\/[\w.-]+?)(?:\.git)?(?:@([A-Za-z0-9._/-]+))?\/?$/;
const LEGACY_IDS: Record<string, string> = {
  "european-royalty": "izanmaacv/dataset-european-royalty",
};

/**
 * 画面のURLの `?data=` が指す作品。GitHubの「所有者/リポジトリ」か統合JSONのURLを受け付ける。
 * どれでもなければ undefined。
 */
export function linkedDataset(data: string): { id: string; url: string } | undefined {
  const match = GITHUB.exec(LEGACY_IDS[data] ?? data);
  const repo = match?.[1];
  const ref = match?.[2];
  if (ref?.includes("..")) return undefined;
  const id = repo ? `${repo}${ref ? `@${ref}` : ""}` : undefined;
  const url = repo ? `https://raw.githubusercontent.com/${repo}/${ref ?? "HEAD"}/dist/dataset.json` : data;
  if (!/^https?:\/\//.test(url) || !URL.canParse(url)) return undefined;
  return { id: id ?? url, url };
}

/** 画面のURLの `?data=` を書き換える。undefined なら消す。 */
export function withData(href: string, data: string | undefined): string {
  const url = new URL(href);
  const query = url.search
    .slice(1)
    .split("&")
    .filter((part) => {
      if (!part) return false;
      const separator = part.indexOf("=");
      const key = (separator < 0 ? part : part.slice(0, separator)).replaceAll("+", " ");
      try {
        return decodeURIComponent(key) !== "data";
      } catch {
        return true;
      }
    });
  if (data !== undefined) {
    const value = encodeURIComponent(data).replaceAll("%2F", "/").replaceAll("%40", "@").replaceAll("%3A", ":");
    query.push(`data=${value}`);
  }
  url.search = query.join("&");
  return url.href;
}
