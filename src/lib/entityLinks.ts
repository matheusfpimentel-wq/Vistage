// Vínculo polimórfico reutilizável (entity_type + entity_id).
//
// Fonte única de verdade para "que entidades existem, como se chamam e como
// listá-las" — usada pela Biblioteca de Documentos (associar um arquivo do Drive
// a qualquer entidade) e disponível para outros pontos que precisem de um
// seletor Tipo → Entidade. Os imports são dinâmicos (mesmo padrão do LinkPicker
// das tarefas) para não puxar todos os módulos no bundle inicial.

export const ENTITY_LINK_TYPES = [
  "gig",
  "party",
  "contact",
  "track",
  "venue",
  "supplier",
  "meeting",
  "content",
  "task",
  "class",
  "student",
  "fan",
  "idea",
] as const;

export type EntityLinkType = (typeof ENTITY_LINK_TYPES)[number];

export const ENTITY_LINK_LABELS: Record<EntityLinkType, string> = {
  gig: "GIG",
  party: "Festa",
  contact: "Contato",
  track: "Track Musical",
  venue: "Venue",
  supplier: "Fornecedor",
  meeting: "Reunião",
  content: "Conteúdo",
  task: "Tarefa",
  class: "Aula",
  student: "Aluno",
  fan: "Fã",
  idea: "Ideia",
};

/**
 * Onde cada tipo MORA na navegação — o MÓDULO, sem registro. Use só quando não
 * houver id em mãos; com id, `recordRoute` leva direto ao registro.
 */
export const ENTITY_LINK_ROUTE: Record<EntityLinkType, string> = {
  gig: "/gigs",
  party: "/festas",
  contact: "/pessoas",
  track: "/musica",
  venue: "/venues",
  supplier: "/pessoas",
  // Reuniões tem página própria (/reunioes). Apontar pra /tarefas era um bug:
  // levava ao módulo errado e o ?open= de lá tentava abrir uma TAREFA com o id
  // da reunião — ou nada, ou o registro errado.
  meeting: "/reunioes",
  content: "/conteudo",
  task: "/tarefas",
  class: "/aulas",
  student: "/aulas",
  fan: "/fas",
  idea: "/ideias",
};

/**
 * Tipos que a busca global devolve além dos vínculos polimórficos: moram em
 * sub-abas (Patrimônio, Desejos) ou em tabelas sem vínculo (faixa da
 * Biblioteca, nota, lançamento).
 */
export type RecordLinkType =
  | EntityLinkType
  | "transaction"
  | "library_track"
  | "note"
  | "equipment"
  | "equipment_wish";

/**
 * Link pro REGISTRO, não pro módulo: é o que a busca global, a paleta de
 * comandos e os cards de mapa usam.
 *
 * O parâmetro NÃO é o mesmo em todo lugar de propósito. `?open=` já significa
 * "a entidade principal desta página" nos 11 módulos que o escutam — e em
 * /financeiro isso é o lançamento, em /aulas é o aluno. Quem divide a página
 * com outra entidade ganha nome próprio: `?lancamento=`, `?item=`, `?desejo=`,
 * `?aula=`, `?faixa=`, `?note=`, `?supplier=`. (O Radix desmonta a aba
 * inativa, então não chega a haver dois leitores do mesmo parâmetro ao mesmo
 * tempo; o nome distinto é pra o link dizer o que abre, e pra continuar certo
 * se um dia alguma aba passar a ficar montada.)
 *
 * Quem recebe cada um está em UI_GUIDELINES §16. Mudar o nome aqui sem mexer
 * no receptor faz o link virar navegação muda — vai pro módulo e não abre nada.
 */
export function recordRoute(type: RecordLinkType, id: number): string {
  switch (type) {
    case "gig":
      return `/gigs?open=${id}`;
    case "party":
      return `/festas?open=${id}`;
    case "contact":
      return `/pessoas?open=${id}`;
    case "supplier":
      return `/pessoas?supplier=${id}`;
    case "track":
      return `/musica?open=${id}`;
    case "venue":
      return `/venues?open=${id}`;
    case "meeting":
      return `/reunioes?open=${id}`;
    case "content":
      return `/conteudo?open=${id}`;
    case "task":
      return `/tarefas?open=${id}`;
    case "student":
      return `/aulas?open=${id}`;
    case "class":
      return `/aulas?aula=${id}`;
    case "fan":
      return `/fas?open=${id}`;
    case "idea":
      return `/ideias?open=${id}`;
    case "transaction":
      return `/financeiro?lancamento=${id}`;
    case "equipment":
      return `/financeiro?tab=equipment&item=${id}`;
    case "equipment_wish":
      return `/financeiro?tab=equipment&sub=wishlist&desejo=${id}`;
    case "library_track":
      return `/biblioteca?tab=musicas&faixa=${id}`;
    case "note":
      return `/biblioteca?tab=conhecimento&note=${id}`;
  }
}

export type EntityOption = { id: number; label: string };

export function isEntityLinkType(v: string): v is EntityLinkType {
  return (ENTITY_LINK_TYPES as readonly string[]).includes(v);
}

/** Lista as entidades de um tipo como opções {id, label} para o seletor. */
export async function loadEntityOptions(type: EntityLinkType): Promise<EntityOption[]> {
  switch (type) {
    case "gig": {
      const { listGigs } = await import("@/modules/gigs/api");
      const { gigDisplayName } = await import("@/modules/gigs/displayName");
      return (await listGigs()).map((g) => ({ id: g.id, label: `${gigDisplayName(g)} · ${g.date}` }));
    }
    case "party": {
      const { listParties } = await import("@/modules/parties/api");
      return (await listParties()).map((p) => ({ id: p.id, label: p.title }));
    }
    case "contact": {
      const { listContacts } = await import("@/modules/crm/api");
      return (await listContacts()).map((c) => ({ id: c.id, label: c.name }));
    }
    case "track": {
      const { listTracks } = await import("@/modules/music/api");
      return (await listTracks()).map((t) => ({ id: t.id, label: t.title_final ?? t.title_working }));
    }
    case "venue": {
      const { listVenues } = await import("@/modules/venues/api");
      return (await listVenues()).map((v) => ({ id: v.id, label: v.name }));
    }
    case "supplier": {
      const { listSuppliers } = await import("@/modules/suppliers/api");
      return (await listSuppliers()).map((s) => ({ id: s.id, label: s.name }));
    }
    case "meeting": {
      const { listMeetings } = await import("@/modules/meetings/api");
      return (await listMeetings()).map((m) => ({ id: m.id, label: m.title }));
    }
    case "content": {
      const { listContent } = await import("@/modules/content/api");
      return (await listContent()).map((c) => ({ id: c.id, label: c.title }));
    }
    case "task": {
      const { listTasks } = await import("@/modules/tasks/api");
      return (await listTasks()).map((t) => ({ id: t.id, label: t.title }));
    }
    case "class": {
      const { listClasses } = await import("@/modules/classes/api");
      return (await listClasses()).map((c) => ({ id: c.id, label: c.title?.trim() || `Aula · ${c.student_name}` }));
    }
    case "student": {
      const { listStudents } = await import("@/modules/classes/api");
      return (await listStudents()).map((s) => ({ id: s.id, label: s.name }));
    }
    case "fan": {
      const { listFans } = await import("@/modules/fans/api");
      return (await listFans()).map((f) => ({ id: f.id, label: f.name }));
    }
    case "idea": {
      const { listIdeas } = await import("@/modules/ideas/api");
      return (await listIdeas()).map((i) => ({ id: i.id, label: i.title }));
    }
  }
}

/** Resolve o rótulo de UMA entidade (fallback para vínculos antigos sem label
 *  cacheado). Carrega a lista do tipo e busca pelo id. */
export async function resolveEntityLabel(type: EntityLinkType, id: number): Promise<string> {
  try {
    const opts = await loadEntityOptions(type);
    return opts.find((o) => o.id === id)?.label ?? `${ENTITY_LINK_LABELS[type]} #${id}`;
  } catch {
    return `${ENTITY_LINK_LABELS[type]} #${id}`;
  }
}
