import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useState } from "react";
import { DEFAULT_DATA } from "../data/defaultData.ts";
import { linkedDataset, withData } from "../data/datasetLink.ts";
import { getHistory, listHistory, removeHistory, saveHistory, type HistoryEntry } from "../data/history.ts";
import { hasMinorCharacters, mainCharactersOnly } from "../data/mainCharacters.ts";
import { DatasetError, fetchDataset, openDataset } from "../data/openDataset.ts";
import { localize } from "../layout/box.ts";
import { layoutModes } from "../layout/engine.ts";
import { directionByAt, groupByAt, layoutSettings } from "../layout/settings.ts";
import { relationTypesFor } from "../schema/relationTypes.ts";
import { groupBy as groupBySchema, type Arrangement, type Dataset, type DirectionBy, type GroupBy } from "../schema/schema.ts";
import { createTimeScale } from "../time/timeScale.ts";
import { DatasetMenu } from "./DatasetMenu.tsx";
import { Diagram } from "./Diagram.tsx";
import { autoGroupingLabel, effectiveGrouping, groupingLabels } from "./groupingLabels.ts";
import { GroupPanel } from "./GroupPanel.tsx";
import { allGroups, hideGroups, NO_GROUP, shownPeople, toggleGroup } from "./groupFilter.ts";
import { groupDetails } from "./groupDetails.ts";
import { personDetails } from "./personDetails.ts";
import { PersonPanel } from "./PersonPanel.tsx";
import { dashFor, derivedGroupRelations, edgeColor, groupRelations, parentKinds } from "./style.ts";
import { useLayout, type LayoutView } from "./useLayout.ts";

const Space = lazy(() => import("./Space.tsx"));

interface RemoteWork {
  key: string;
  historyKey: string;
  kind: "url";
  data: string;
  url: string;
  isDefault: boolean;
  label?: string;
}

interface FileWork {
  key: string;
  historyKey: string;
  kind: "file";
  label: string;
  dataset: Dataset;
}

type Work = RemoteWork | FileWork;

interface Failure {
  /** 開けなかったものの名前。 */
  name: string;
  message: string;
  issues: string[];
}

const failureOf = (name: string, cause: unknown): Failure => ({
  name,
  message: cause instanceof Error ? cause.message : String(cause),
  issues: cause instanceof DatasetError ? cause.issues : [],
});

function workForData(data: string, isDefault = false, label?: string): { work?: RemoteWork; failure?: Failure } {
  const found = linkedDataset(data);
  if (!found) {
    const message = "?data= には、GitHubの「所有者/リポジトリ」か、https:// で始まる統合JSONのURLを書いてください。";
    return { failure: { name: data, message, issues: [] } };
  }
  const { id, url } = found;
  return { work: { key: id, historyKey: id, kind: "url", data: id, url, isDefault, label } };
}

function defaultSelection(): { work?: RemoteWork; failure?: Failure } {
  return DEFAULT_DATA === "" ? {} : workForData(DEFAULT_DATA, true);
}

/** URLの指定がなければ既定データを選ぶ。 */
function fromAddress(): { work?: Work; failure?: Failure } {
  const data = new URLSearchParams(location.search).get("data");
  return data === null ? defaultSelection() : workForData(data);
}

const titleOf = ({ meta }: Dataset) => localize(meta.title, meta.default_lang);

export function App() {
  const [address] = useState(fromAddress);
  const [work, setWork] = useState<Work | undefined>(address.work);
  const [historyItems, setHistoryItems] = useState<HistoryEntry[]>([]);
  const [loaded, setLoaded] = useState<{ work: RemoteWork; dataset: Dataset; revision: number }>();
  const [failure, setFailure] = useState(address.failure);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    let active = true;
    void listHistory().then((items) => {
      if (active) setHistoryItems(items);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!work || work.kind !== "url") {
      setLoaded(undefined);
      return;
    }
    const currentWork = work;
    const abort = new AbortController();
    void (async () => {
      const cached = await getHistory(currentWork.historyKey);
      if (abort.signal.aborted) return;
      if (cached) {
        setLoaded({ work: currentWork, dataset: cached.dataset, revision: 0 });
        void saveHistory({ ...cached, openedAt: Date.now() })
          .then(() => listHistory())
          .then((items) => {
            if (!abort.signal.aborted) setHistoryItems(items);
          })
          .catch(() => {});
      }

      let dataset: Dataset;
      try {
        dataset = await fetchDataset(currentWork.url, abort.signal);
      } catch (cause: unknown) {
        if (abort.signal.aborted) return;
        if (cached) setSavedNotice(true);
        else setFailure(failureOf(currentWork.label ?? currentWork.data, cause));
        return;
      }
      if (abort.signal.aborted) return;

      const now = Date.now();
      const changed = !cached || JSON.stringify(cached.dataset) !== JSON.stringify(dataset);
      const entry: HistoryEntry = {
        key: currentWork.historyKey,
        kind: "url",
        data: currentWork.data,
        url: currentWork.url,
        title: titleOf(dataset),
        people: dataset.characters.length,
        savedAt: cached?.savedAt ?? now,
        openedAt: now,
        dataset,
      };
      if (abort.signal.aborted) return;
      if (changed) setLoaded({ work: currentWork, dataset, revision: now });
      setFailure(undefined);
      setSavedNotice(false);
      void saveHistory(entry)
        .then(() => listHistory())
        .then((items) => {
          if (!abort.signal.aborted) setHistoryItems(items);
        })
        .catch(() => {});
    })();
    return () => abort.abort();
  }, [work]);

  const choose = (next?: Work) => {
    setWork(next);
    setLoaded(undefined);
    setFailure(undefined);
    setSavedNotice(false);
    const data = next?.kind === "url" && !next.isDefault ? next.data : undefined;
    history.replaceState(null, "", withData(location.href, data));
  };

  const openUrl = (data: string): boolean => {
    const selection = workForData(data);
    if (!selection.work) {
      setFailure(selection.failure);
      return false;
    }
    choose(selection.work);
    return true;
  };

  const refreshHistory = () => {
    void listHistory()
      .then(setHistoryItems)
      .catch(() => {});
  };

  const openFile = async (file: File) => {
    try {
      const dataset = openDataset(await file.text());
      const now = Date.now();
      const historyKey = `file:${dataset.meta.id}`;
      const entry: HistoryEntry = {
        key: historyKey,
        kind: "file",
        title: titleOf(dataset),
        people: dataset.characters.length,
        savedAt: now,
        openedAt: now,
        dataset,
      };
      const next: FileWork = {
        key: `${historyKey}:${now}`,
        historyKey,
        kind: "file",
        label: entry.title,
        dataset,
      };
      choose(next);
      void saveHistory(entry).then(refreshHistory);
    } catch (cause) {
      setFailure(failureOf(file.name, cause));
    }
  };

  const selectHistory = async (entry: HistoryEntry) => {
    if (entry.kind === "url") {
      openUrl(entry.data ?? "");
      return;
    }
    const latest = (await getHistory(entry.key)) ?? entry;
    const now = Date.now();
    const next: FileWork = {
      key: `${entry.key}:${now}`,
      historyKey: entry.key,
      kind: "file",
      label: latest.title,
      dataset: latest.dataset,
    };
    choose(next);
    void saveHistory({ ...latest, openedAt: now }).then(refreshHistory);
  };

  const deleteHistory = (entry: HistoryEntry) => {
    void removeHistory(entry.key);
    setHistoryItems((items) => items.filter((item) => item.key !== entry.key));
    if (work?.historyKey !== entry.key) return;
    const fallback = defaultSelection();
    if (fallback.work?.historyKey === entry.key) {
      choose(undefined);
      return;
    }
    choose(fallback.work);
    if (fallback.failure) setFailure(fallback.failure);
  };

  const currentDataset =
    work?.kind === "file" ? work.dataset : loaded?.work === work ? loaded?.dataset : undefined;
  const currentTitle = currentDataset
    ? titleOf(currentDataset)
    : (work?.label ?? (work?.kind === "url" ? work.data : "データセットを開く"));
  const menu = (
    <DatasetMenu
      currentTitle={currentTitle}
      currentKey={work?.historyKey}
      history={historyItems}
      onSelect={selectHistory}
      onRemove={deleteHistory}
      onOpenUrl={openUrl}
      onOpenFile={(file) => void openFile(file)}
    />
  );
  const alert = failure && (
    <div className="alert" role="alert">
      <div>
        「{failure.name}」を開けません。{failure.message}
        {failure.issues.length > 0 && (
          <ul>
            {failure.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
      </div>
      <button aria-label="メッセージを閉じる" onClick={() => setFailure(undefined)}>
        ×
      </button>
    </div>
  );
  const savedVersionNotice = savedNotice && (
    <p className="saved-version-notice" role="status">
      保存した版を表示しています（最新を取得できませんでした）
    </p>
  );
  if (!currentDataset) {
    return (
      <main>
        <header>{menu}</header>
        {alert}
        {savedVersionNotice}
        {!failure && (
          <p className="notice">
            {work ? "読み込み中…" : "データセットを開くか、履歴から選んでください。"}
          </p>
        )}
      </main>
    );
  }
  const revision = loaded?.work === work ? (loaded?.revision ?? 0) : 0;
  return (
    <Viewer
      key={`${work?.key ?? "empty"}:${revision}`}
      dataset={currentDataset}
      menu={menu}
      alert={alert}
      savedVersionNotice={savedVersionNotice}
    />
  );
}

/** 選択欄の候補が開いているか。開いている間のEscは、候補を閉じるためのもの。 */
function choosing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLSelectElement)) return false;
  return !CSS.supports("selector(:open)") || target.matches(":open");
}

interface ViewerProps {
  dataset: Dataset;
  menu: React.ReactNode;
  alert: React.ReactNode;
  savedVersionNotice: React.ReactNode;
}

function Viewer({ dataset, menu, alert, savedVersionNotice }: ViewerProps) {
  const [characterFilter, setCharacterFilter] = useState<"all" | "main">(dataset.meta.layout?.characters ?? "all");
  const hasMinor = useMemo(() => hasMinorCharacters(dataset), [dataset]);
  const viewDataset = useMemo(
    () => (characterFilter === "main" && hasMinor ? mainCharactersOnly(dataset) : dataset),
    [characterFilter, dataset, hasMinor],
  );
  const { meta } = viewDataset;
  const groupings = groupingLabels(meta);
  const scale = useMemo(() => createTimeScale(meta), [meta]);
  const { points } = scale;
  const types = useMemo(() => relationTypesFor(meta), [meta]);
  const defaults = useMemo(() => layoutSettings(meta), [meta]);

  const [mode, setMode] = useState(layoutModes[0]!.id);
  const [dimensions, setDimensions] = useState<2 | 3>(2);
  const [step, setStep] = useState(0);
  const [spoilerGuard, setSpoilerGuard] = useState(true);
  const [lang, setLang] = useState(meta.default_lang);
  const [selected, setSelected] = useState<string>();
  const [selectedGroup, setSelectedGroup] = useState<string>();
  const [showDerived, setShowDerived] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [generations, setGenerations] = useState(defaults.tree.generations);
  const [treeScope, setTreeScope] = useState<"all" | "focus">("all");
  const [arrangement, setArrangement] = useState(defaults.network.arrangement);
  const [directionByChoice, setDirectionByChoice] = useState<DirectionBy | "auto">("auto");
  const [groupByChoice, setGroupByChoice] = useState<GroupBy | "auto">("auto");

  const [off, setOff] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => setCharacterFilter(dataset.meta.layout?.characters ?? "all"), [dataset]);

  const spatial = layoutModes.find((m) => m.id === mode)!.spatial;
  const time = points[step]!.value;
  const directionBy = effectiveGrouping(directionByChoice, directionByAt(defaults, scale, time));
  const groupBy = effectiveGrouping(groupByChoice, groupByAt(defaults, scale, time));
  const layoutDataset = mode === "tree" && treeScope === "all" ? dataset : viewDataset;
  const { view, error } = useLayout(layoutDataset, {
    mode,
    ...(spatial && { dimensions }),
    time,
    spoilerGuard,
    ...(hasMinor && { characters: characterFilter }),
    lang,
    ...(mode === "network" && { directionBy, arrangement }),
    ...(mode === "tree" && {
      treeScope,
      ...(treeScope === "focus" && { focus: selected, generations }),
    }),
    ...(mode === "faction" && { groupBy }),
  });
  useEffect(() => setSelectedGroup(undefined), [mode, dataset]);
  useEffect(() => {
    if (selected && !viewDataset.characters.some((character) => character.id === selected)) {
      setSelected(undefined);
    }
    if (selectedGroup && selectedGroup !== NO_GROUP && !viewDataset.groups.some((group) => group.id === selectedGroup)) {
      setSelectedGroup(undefined);
    }
  }, [selected, selectedGroup, viewDataset]);
  const visibleRegionIds = useMemo(
    () => new Set(view ? hideGroups(view, off).regions.map((region) => region.groupId) : []),
    [view, off],
  );
  useEffect(() => {
    if (selectedGroup && view?.request.mode === "faction" && !visibleRegionIds.has(selectedGroup)) {
      setSelectedGroup(undefined);
    }
  }, [selectedGroup, view, visibleRegionIds]);
  const filtered = view && view.request.mode !== "tree" ? shownPeople(view.snapshot, off) : undefined;
  const focusId = mode === "faction" ? undefined : view?.layout.focus ?? selected;
  const focus = view?.snapshot.characters.find((c) => c.id === focusId && (filtered?.has(c.id) ?? true));
  const details =
    view &&
    (panelOpen || mode !== "tree" || treeScope === "all") &&
    focus &&
    focus.id === selected
      ? personDetails(view.snapshot, meta, focus.id)
      : undefined;
  const select = (id: string | undefined) => {
    setSelectedGroup(undefined);
    setSelected(id);
    setPanelOpen(true);
  };
  const selectGroup = (id: string | undefined) => {
    setSelected(undefined);
    setSelectedGroup(id);
    setPanelOpen(true);
  };
  const closePanel = () => {
    if (mode === "faction") {
      setSelectedGroup(undefined);
      return;
    }
    if (mode === "tree" && treeScope === "focus") setPanelOpen(false);
    else select(undefined);
  };
  const selectedGroupDetails =
    view && mode === "faction" && selectedGroup
      ? groupDetails(
          view.snapshot,
          view.layout,
          meta,
          view.request.groupBy ?? groupBy,
          selectedGroup,
          filtered ?? new Set(),
        )
      : undefined;

  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && (details || selectedGroupDetails) && !choosing(event.target)) closePanel();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onEscape(event);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);

  return (
    <main className={settingsOpen ? "settings-open" : undefined}>
      <header>
        {menu}
        <nav aria-label="表示モード">
          {layoutModes.map((m) => (
            <button key={m.id} aria-pressed={m.id === mode} onClick={() => setMode(m.id)}>
              {localize(m.label, "ja")}
            </button>
          ))}
        </nav>
        {spatial && (
          <div className="field" role="group" aria-label="次元">
            {([2, 3] as const).map((d) => (
              <button key={d} aria-pressed={d === dimensions} onClick={() => setDimensions(d)}>
                {d}D
              </button>
            ))}
          </div>
        )}
        <div className="field time">
          <button disabled={step === 0} onClick={() => setStep(step - 1)} aria-label="前の時点">
            ◀
          </button>
          <select aria-label="時点" value={step} onChange={(e) => setStep(Number(e.target.value))}>
            {points.map((p, i) => (
              <option key={p.id} value={i}>
                {localize(p.label, lang)}
              </option>
            ))}
          </select>
          <button disabled={step === points.length - 1} onClick={() => setStep(step + 1)} aria-label="次の時点">
            ▶
          </button>
        </div>
        <button className="settings-toggle" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>
          設定
        </button>
        <div className="settings">
          <label className="field">
            <input type="checkbox" checked={spoilerGuard} onChange={(e) => setSpoilerGuard(e.target.checked)} />
            ネタバレ防止
          </label>
          {hasMinor && (
            <label className="field">
              {lang === "ja" ? "人物" : "People"}
              <select value={characterFilter} onChange={(e) => setCharacterFilter(e.target.value as "all" | "main")}>
                <option value="all">{lang === "ja" ? "全員" : "Everyone"}</option>
                <option value="main">{lang === "ja" ? "主要人物のみ" : "Main characters only"}</option>
              </select>
            </label>
          )}
          {mode === "tree" && (
            <>
              <label className="field">
                {lang === "ja" ? "範囲" : "Scope"}
                <select
                  aria-label={lang === "ja" ? "範囲" : "Scope"}
                  value={treeScope}
                  onChange={(e) => setTreeScope(e.target.value as "all" | "focus")}
                >
                  <option value="all">{lang === "ja" ? "全員" : "All"}</option>
                  <option value="focus">{lang === "ja" ? "選んだ人の家系" : "Selected person's family"}</option>
                </select>
              </label>
              {treeScope === "focus" && (
                <div className="field" role="group" aria-label={lang === "ja" ? "世代数" : "Generations"}>
                  {lang === "ja" ? "前後" : "Around"}
                  <button
                    disabled={generations === 1}
                    onClick={() => setGenerations(generations === "all" ? 2 : generations - 1)}
                    aria-label={lang === "ja" ? "世代を減らす" : "Fewer generations"}
                  >
                    −
                  </button>
                  <output>
                    {generations === "all"
                      ? lang === "ja"
                        ? "全世代"
                        : "All generations"
                      : lang === "ja"
                        ? `${generations}世代`
                        : `${generations} generations`}
                  </output>
                  <button
                    disabled={generations === "all"}
                    onClick={() => generations !== "all" && setGenerations(generations + 1)}
                    aria-label={lang === "ja" ? "世代を増やす" : "More generations"}
                  >
                    ＋
                  </button>
                  <button aria-pressed={generations === "all"} onClick={() => setGenerations("all")}>
                    {lang === "ja" ? "全世代" : "All"}
                  </button>
                </div>
              )}
            </>
          )}
          {mode === "network" && directionBy !== "none" && (
            <label className="field">
              並べ方
              <select value={arrangement} onChange={(e) => setArrangement(e.target.value as Arrangement)}>
                <option value="generations">世代順</option>
                <option value="boxes">四角い枠</option>
                <option value="radial">円形</option>
              </select>
            </label>
          )}
          {mode === "network" && (
            <label className="field">
              陣営
              <select
                value={directionByChoice}
                onChange={(e) => setDirectionByChoice(e.target.value as DirectionBy | "auto")}
              >
                <option value="auto">{autoGroupingLabel(groupings, directionBy)}</option>
                {groupings.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
                <option value="none">なし</option>
              </select>
            </label>
          )}
          {mode === "faction" && (
            <>
              <select
                aria-label="分け方"
                value={groupByChoice}
                onChange={(e) => {
                  setSelectedGroup(undefined);
                  setGroupByChoice(e.target.value as GroupBy | "auto");
                }}
              >
                <option value="auto">{autoGroupingLabel(groupings, groupBy)}</option>
                {groupings.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
              <label className="field">
                <input type="checkbox" checked={showDerived} onChange={(e) => setShowDerived(e.target.checked)} />
                {lang === "ja" ? "人物の関係から補う" : "Derive from people’s relations"}
              </label>
            </>
          )}
          {meta.supported_langs.length > 1 && (
            <select aria-label="言語" value={lang} onChange={(e) => setLang(e.target.value)}>
              {meta.supported_langs.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          )}
        </div>
      </header>
      {alert}
      {savedVersionNotice}
      {view && filtered && (
        <GroupTags
          snapshot={view.snapshot}
          lang={lang}
          off={off}
          includeUnassigned={mode === "faction" && view.layout.regions.some((region) => region.unassigned)}
          onToggle={(id) => setOff(toggleGroup(dataset, off, id))}
          onAll={(on) => setOff(on ? new Set() : allGroups(dataset))}
        />
      )}

      {error && <p className="notice">配置を計算できません: {error}</p>}
      {view && (
        <div className="stage">
          {view.request.dimensions === 3 ? (
            <Suspense fallback={<p className="notice diagram">3Dを準備中…</p>}>
              <Space
                view={view}
                types={types}
                selected={focus?.id}
                selectedGroup={selectedGroup}
                showDerived={showDerived}
                off={off}
                onSelect={select}
                onSelectGroup={selectGroup}
              />
            </Suspense>
          ) : (
            <Diagram
              view={view}
              types={types}
              selected={focus?.id}
              selectedGroup={selectedGroup}
              showDerived={showDerived}
              off={off}
              onSelect={select}
              onSelectGroup={selectGroup}
            />
          )}
          {details && (
            <PersonPanel
              key={details.person.id}
              details={details}
              lang={lang}
              shown={filtered}
              onSelect={select}
              onClose={closePanel}
            />
          )}
          {selectedGroupDetails && (
            <GroupPanel
              key={selectedGroupDetails.id}
              details={selectedGroupDetails}
              lang={lang}
              onSelect={(id) => {
                setMode("network");
                select(id);
              }}
              onClose={closePanel}
            />
          )}
        </div>
      )}
      {view && (
        <footer>
          <span>
            {view.snapshot.characters.length}人が登場
            {filtered && filtered.size < view.snapshot.characters.length && `（${filtered.size}人を表示）`}
          </span>
          {focus && (
            <span>
              {view.request.mode === "tree" && view.request.treeScope === "focus" ? "中心: " : "選択中: "}
              <strong>{localize(focus.name, lang)}</strong>
              {focus.title && `（${localize(focus.title, lang)}）`}
            </span>
          )}
          {view.layout.omittedEdges ? <span>配置の都合で省いた親子の線: {view.layout.omittedEdges}本</span> : null}
          {view.layout.nodes.some((n) => n.duplicate) && <span>＝ 同じ人物がほかの場所にも出ています</span>}
          <Legend view={view} types={types} />
        </footer>
      )}
    </main>
  );
}

interface GroupTagsProps {
  snapshot: LayoutView["snapshot"];
  lang: string;
  off: ReadonlySet<string>;
  includeUnassigned: boolean;
  onToggle(id: string): void;
  onAll(on: boolean): void;
}

function GroupTags({ snapshot, lang, off, includeUnassigned, onToggle, onAll }: GroupTagsProps) {
  const order = (category: string) => groupBySchema.options.findIndex((id) => id === category);
  const groups = [...snapshot.groups].sort((a, b) => order(a.category) - order(b.category));
  const members = new Set(groups.flatMap((g) => g.members.map((m) => m.id)));
  const tags = [
    ...groups.map((g) => ({ id: g.id, label: localize(g.name, lang), color: g.color })),
    ...(includeUnassigned || snapshot.characters.some((c) => !members.has(c.id))
      ? [{ id: NO_GROUP, label: lang === "ja" ? "所属なし" : "Unassigned", color: "#94a3b8" }]
      : []),
  ];
  return (
    <div className="tags" role="group" aria-label="表示するグループ">
      <button onClick={() => onAll(true)}>すべてオン</button>
      <button onClick={() => onAll(false)}>すべてオフ</button>
      {tags.map(({ id, label, color }) => (
        <button key={id} className="tag" aria-pressed={!off.has(id)} onClick={() => onToggle(id)}>
          <i style={{ background: color }} />
          {label}
        </button>
      ))}
    </div>
  );
}

function Legend({ view, types }: { view: LayoutView; types: ReturnType<typeof relationTypesFor> }) {
  const { lang, mode, dimensions } = view.request;
  if (mode === "faction") {
    const explicit = Object.entries(groupRelations);
    const derived = Object.entries(derivedGroupRelations);
    return (
      <>
        <span>
          {lang === "ja"
            ? "グループを押すと、所属する人と関係を表示します"
            : "Select a group to view its members and relations"}
        </span>
        <ul>
          {explicit.map(([type, style]) => (
            <li key={type}>
              <svg width="30" height="8" aria-hidden="true">
                <line
                  x2="30"
                  y1="4"
                  y2="4"
                  stroke={style.color}
                  strokeWidth={style.width}
                  strokeDasharray={dashFor(style.line)}
                />
              </svg>
              {localize(style.label, lang)}
            </li>
          ))}
          {derived.map(([kind, style]) => (
            <li key={kind}>
              <svg width="30" height="8" aria-hidden="true">
                <line x2="30" y1="4" y2="4" stroke={style.color} strokeWidth="2" strokeDasharray="4 3" />
              </svg>
              {localize(style.label, lang)}
            </li>
          ))}
        </ul>
      </>
    );
  }
  const kinds = new Map(view.layout.edges.map((e) => [e.type === "child_of" ? `child_of:${e.kind}` : e.type, e]));
  return (
    <ul>
      {[...kinds].map(([key, { type, kind }]) => {
        const style = types[type]!;
        const label = (type === "child_of" && kind && parentKinds[kind]?.label) || style.label;
        const double = style.line === "double";
        return (
          <li key={key}>
            <svg width="30" height="8" aria-hidden="true">
              {(double && dimensions !== 3 ? [2, 6] : [4]).map((y) => (
                <line
                  key={y}
                  x2="30"
                  y1={y}
                  y2={y}
                  stroke={edgeColor({ type, kind }, style)}
                  strokeWidth={double ? (dimensions === 3 ? 4 : 1.5) : 2.5}
                  strokeDasharray={dashFor(style.line, type, kind)}
                />
              ))}
            </svg>
            {localize(label, lang)}
          </li>
        );
      })}
    </ul>
  );
}
