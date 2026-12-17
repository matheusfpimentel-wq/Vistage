import type { Contact, ContactPriority, RelationshipType } from "@/modules/crm/types";
import type { Supplier } from "@/modules/suppliers/types";
import type { PersonRef } from "./api";

export type Role = RelationshipType;

/**
 * Pessoa unificada: um contato, um fornecedor puro, ou um contato que também é
 * fornecedor (papel duplo, via fornecedor espelho).
 *
 * Vive aqui, e não dentro da página, porque a tabela e os cards são arquivos
 * próprios desde que ganharam o contrato das outras tabelas (UI_GUIDELINES §11).
 */
export type Person = {
  /** Chave estável da linha: "c<id>" pra contato, "s<id>" pra fornecedor. */
  key: string;
  /** Contato canônico, quando a pessoa é um contato. */
  contact: Contact | null;
  /** Fornecedor puro (sem contato vinculado), quando aplicável. */
  supplier: Supplier | null;
  /** id do fornecedor vinculado (papel Fornecedor), seja puro ou espelho. */
  supplierId: number | null;
  name: string;
  city: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  instagram: string | null;
  roles: Role[];
  priority: ContactPriority | null;
  /** Rank numérico p/ ordenar por prioridade (rating 1–5; 0 = sem nota). */
  priorityRank: number;
  /** Data do último contato registrado (YYYY-MM-DD) — só contatos têm. */
  lastInteraction: string | null;
  /** Posição manual (0 = nunca foi posicionado). */
  sortOrder: number;
};

/** Qual tabela a pessoa representa, pro UPDATE cair no lugar certo. */
export function personRef(p: Person): PersonRef | null {
  if (p.contact) return { kind: "contact", id: p.contact.id };
  if (p.supplier) return { kind: "supplier", id: p.supplier.id };
  return null;
}

export const PERSON_GROUP_BY = ["none", "role", "city", "priority"] as const;
export type PersonGroupBy = (typeof PERSON_GROUP_BY)[number];

export const PERSON_GROUP_LABEL: Record<PersonGroupBy, string> = {
  none: "Sem agrupar",
  role: "Papel",
  city: "Cidade",
  priority: "Prioridade",
};

/** Rótulo do grupo "sem valor" (cidade em branco, pessoa sem papel…). */
export const PERSON_NO_GROUP = "__none__";

/**
 * Em que grupos a pessoa entra. Por PAPEL ela entra em vários, de propósito:
 * quem é Contratante e Parceiro tem que aparecer nas duas listas.
 */
export function personGroupKeys(p: Person, by: PersonGroupBy): string[] {
  if (by === "role") return p.roles.length > 0 ? [...p.roles] : [PERSON_NO_GROUP];
  if (by === "city") return [p.city?.trim() || PERSON_NO_GROUP];
  if (by === "priority") return [p.priority ?? PERSON_NO_GROUP];
  return [PERSON_NO_GROUP];
}

/** Agrupa mantendo a ordem de exibição dentro de cada grupo. */
export function groupPersons(
  rows: Person[],
  by: PersonGroupBy
): { key: string; label: string; rows: Person[] }[] {
  const map = new Map<string, Person[]>();
  for (const p of rows) {
    for (const key of personGroupKeys(p, by)) {
      const arr = map.get(key);
      if (arr) arr.push(p);
      else map.set(key, [p]);
    }
  }
  return [...map.entries()]
    .sort((a, b) =>
      a[0] === PERSON_NO_GROUP ? 1 : b[0] === PERSON_NO_GROUP ? -1 : a[0].localeCompare(b[0], "pt-BR")
    )
    .map(([key, group]) => ({
      key,
      label: key === PERSON_NO_GROUP ? "Sem definição" : key,
      rows: group,
    }));
}
