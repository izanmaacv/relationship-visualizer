import { localize } from "../layout/box.ts";
import type { Localized } from "../schema/schema.ts";
import type { VisibleCharacter } from "../time/snapshot.ts";
import type { PersonDetails } from "./personDetails.ts";

const statuses: Record<NonNullable<VisibleCharacter["status"]>, Localized> = {
  alive: { ja: "存命", en: "Alive" },
  dead: { ja: "死亡", en: "Dead" },
  missing: { ja: "行方不明", en: "Missing" },
  left: { ja: "退場", en: "Left" },
  unknown: { ja: "生死不明", en: "Unknown" },
};

interface Props {
  details: PersonDetails;
  lang: string;
  /** タグで隠していない人。指定がなければ全員 */
  shown?: ReadonlySet<string>;
  onSelect(id: string): void;
  onClose(): void;
}

export function PersonPanel({ details, lang, shown, onSelect, onClose }: Props) {
  const { person, rank, groups, relations } = details;
  const text = (value: Localized) => localize(value, lang);
  const name = text(person.name);
  const aliases = person.aliases?.[lang] ?? Object.values(person.aliases ?? {})[0] ?? [];
  const facts = [rank, person.status && statuses[person.status]].filter((f) => f !== undefined);

  return (
    <aside className="panel" aria-label={`${name}の詳細`}>
      <button className="close" onClick={onClose} aria-label="詳細を閉じる">
        ×
      </button>
      <h2>{name}</h2>
      {person.title && <p className="title">{text(person.title)}</p>}
      {facts.length > 0 && <p className="facts">{facts.map(text).join(" ・ ")}</p>}
      {aliases.length > 0 && <p className="facts">別名: {aliases.join("、")}</p>}
      {person.summary && <p>{text(person.summary)}</p>}

      {groups.length > 0 && (
        <section>
          <h3>所属</h3>
          <ul>
            {groups.map((g, i) => (
              <li key={i}>
                <i style={{ background: g.color }} />
                {text(g.name)}
                {g.role && <small>{text(g.role)}</small>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {relations.length > 0 && (
        <section>
          <h3>関係</h3>
          <dl>
            {relations.map(({ key, label, style, people }) => (
              <div key={key}>
                <dt style={{ borderColor: style.color }}>{text(label)}</dt>
                {people.map((p) => (
                  <dd key={p.relationId}>
                    {shown?.has(p.id) === false ? (
                      <span className="hidden-person">{text(p.name)}（タグで非表示）</span>
                    ) : (
                      <button onClick={() => onSelect(p.id)}>{text(p.name)}</button>
                    )}
                    {p.notes.length > 0 && <small>{p.notes.map(text).join("、")}</small>}
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        </section>
      )}

      {person.external_links && person.external_links.length > 0 && (
        <section>
          <h3>外部リンク</h3>
          <ul>
            {person.external_links.map((link, i) => (
              <li key={i}>
                <a href={text(link.url)} target="_blank" rel="noreferrer">
                  {text(link.label)}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
