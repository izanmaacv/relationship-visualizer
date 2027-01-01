import { relationTypesFor, type RelationType } from "../schema/relationTypes.ts";
import { relationCategory, type Localized, type Meta } from "../schema/schema.ts";
import type { Snapshot, VisibleCharacter } from "../time/snapshot.ts";

export interface RelatedPerson {
  relationId: string;
  id: string;
  name: Localized;
  /** 養子・異父母などの区別と、その関係だけの言葉 */
  notes: Localized[];
}

export interface RelationSection {
  key: string;
  label: Localized;
  style: RelationType;
  people: RelatedPerson[];
}

export interface PersonDetails {
  person: VisibleCharacter;
  rank?: Localized;
  groups: { id: string; name: Localized; color: string; role?: Localized }[];
  relations: RelationSection[];
}

const kindNotes: Record<string, Record<string, Localized>> = {
  child_of: {
    adoptive: { ja: "養子縁組", en: "adoptive" },
    foster: { ja: "育ての親子", en: "foster" },
    step: { ja: "義理", en: "step" },
  },
  sibling: {
    half: { ja: "異父・異母", en: "half" },
    adoptive: { ja: "養子縁組", en: "adoptive" },
    sworn: { ja: "義兄弟", en: "sworn" },
  },
};

/** 人物1人の情報を、その人から見た言い方でまとめる。渡した時点で見えている内容だけを使う。 */
export function personDetails(snapshot: Snapshot, meta: Meta, id: string): PersonDetails | undefined {
  const people = new Map(snapshot.characters.map((c) => [c.id, c]));
  const person = people.get(id);
  if (!person) return undefined;

  const types = relationTypesFor(meta);
  const sections = new Map<string, RelationSection>();
  for (const r of snapshot.relations) {
    if (r.source !== id && r.target !== id) continue;
    const style = types[r.type]!;
    const written = r.source === id;
    const other = people.get(written ? r.target : r.source)!;
    const key = style.directed && !written ? `${r.type}:inverse` : r.type;
    const label = written ? style.label : (style.inverseLabel ?? style.label);
    const section = sections.get(key) ?? { key, label, style, people: [] };
    sections.set(key, section);
    const kind = r.kind && kindNotes[r.type]?.[r.kind];
    section.people.push({
      relationId: r.id,
      id: other.id,
      name: other.name,
      notes: [kind, r.label].filter((note) => note !== undefined && note !== ""),
    });
  }

  const typeOrder = Object.keys(types);
  const rankOf = ({ key, style }: RelationSection) =>
    relationCategory.options.indexOf(style.category) * typeOrder.length + typeOrder.indexOf(key.split(":")[0]!);
  return {
    person,
    rank: meta.ranks?.find((r) => r.id === person.rank)?.label,
    groups: snapshot.groups.flatMap((g) =>
      g.members.filter((m) => m.id === id).map((m) => ({ id: g.id, name: g.name, color: g.color, role: m.role })),
    ),
    relations: [...sections.values()].sort((a, b) => rankOf(a) - rankOf(b) || a.key.length - b.key.length),
  };
}
