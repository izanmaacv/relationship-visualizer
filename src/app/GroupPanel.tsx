import { localize } from "../layout/box.ts";
import type { Localized } from "../schema/schema.ts";
import type { GroupDetails } from "./groupDetails.ts";

interface Props {
  details: GroupDetails;
  lang: string;
  onSelect(id: string): void;
  onClose(): void;
}

export function GroupPanel({ details, lang, onSelect, onClose }: Props) {
  const text = (value: Localized) => localize(value, lang);
  const explicit = details.relations.filter((relation) => !relation.derived);
  const derived = details.relations.filter((relation) => relation.derived);
  const direct = lang === "ja" ? `（直轄 ${details.own}人）` : `(${details.own} direct)`;
  return (
    <aside className="panel" aria-label={`${text(details.name)}の詳細`}>
      <button className="close" onClick={onClose} aria-label="詳細を閉じる">
        ×
      </button>
      <h2 style={{ borderLeft: `4px solid ${details.color}`, paddingLeft: 8 }}>{text(details.name)}</h2>
      {details.summary && <p>{text(details.summary)}</p>}
      <p className="facts">
        {details.count} {lang === "ja" ? "人" : details.count === 1 ? "person" : "people"}
        {details.own !== details.count && direct}
      </p>

      <section>
        <h3>{lang === "ja" ? "所属する人" : "Members"}</h3>
        {details.members.length > 0 ? (
          <ul>
            {details.members.map((person) => (
              <li key={person.id}>
                <button onClick={() => onSelect(person.id)}>{text(person.name)}</button>
                {person.role && <small>{text(person.role)}</small>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="facts">{lang === "ja" ? "該当する人はいません" : "No members"}</p>
        )}
      </section>

      {explicit.length > 0 && (
        <section>
          <h3>{lang === "ja" ? "グループ間の関係" : "Group relations"}</h3>
          <ul>
            {explicit.map((relation) => (
              <li key={relation.key}>
                <span className="group-relation-label" style={{ borderColor: relation.color }}>
                  {text(relation.label)}
                </span>
                {text(relation.name)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {derived.length > 0 && (
        <section>
          <h3>{lang === "ja" ? "人物の関係から補完" : "Derived from people"}</h3>
          <ul>
            {derived.map((relation) => (
              <li key={relation.key}>
                <span className="group-relation-label" style={{ borderColor: relation.color }}>
                  {text(relation.label)}
                </span>
                {text(relation.name)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
