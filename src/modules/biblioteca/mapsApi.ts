import { getDb } from "@/lib/db";
import { emitDataChanged } from "@/lib/events";
import {
  ENTITY_LINK_LABELS,
  ENTITY_LINK_TYPES,
  isEntityLinkType,
  resolveEntityLabel,
  type EntityLinkType,
} from "@/lib/entityLinks";

// Mapas MONTADOS À MÃO da Biblioteca. Convivem com o mapa automático das notas
// (aquele vem de note_links e não tem tabela própria): aqui cada mapa é um
// documento independente, com os cards que a pessoa escolheu pôr.
//
// O card é polimórfico: "texto" (caixa de texto livre), "nota" (uma nota da
// Biblioteca) ou qualquer um dos tipos de entityLinks.ts. O rótulo fica
// CACHEADO na linha — apagar a GIG não esvazia o mapa, o card continua lá com o
// nome que tinha quando foi posto.

// ── Tipos ────────────────────────────────────────────────────────────────────
export type MapNodeKind = "texto" | "nota" | EntityLinkType;

export const MAP_NODE_KINDS: MapNodeKind[] = ["texto", "nota", ...ENTITY_LINK_TYPES];

export const MAP_NODE_KIND_LABEL: Record<MapNodeKind, string> = {
  texto: "Texto livre",
  nota: "Nota",
  ...ENTITY_LINK_LABELS,
};

/** Tipos de conector. O traço é só aparência; o sentido quem dá é o rótulo. */
export const MAP_EDGE_KINDS = ["seta", "linha", "tracejada", "dupla", "bloqueio"] as const;
export type MapEdgeKind = (typeof MAP_EDGE_KINDS)[number];

export const MAP_EDGE_KIND_LABEL: Record<MapEdgeKind, string> = {
  seta: "Seta",
  linha: "Linha",
  tracejada: "Tracejada",
  dupla: "Dupla seta",
  bloqueio: "Bloqueio",
};

export type KnowledgeMap = {
  id: number;
  name: string;
  description: string | null;
  sort: number;
  created_at: string;
  updated_at: string;
};

export type MapNode = {
  id: number;
  map_id: number;
  kind: MapNodeKind;
  entity_id: number | null;
  label: string | null;
  body: string | null;
  x: number;
  y: number;
  color: string | null;
};

export type MapEdge = {
  id: number;
  map_id: number;
  source_node_id: number;
  target_node_id: number;
  kind: MapEdgeKind;
  label: string | null;
  color: string | null;
};

export type MapContent = { nodes: MapNode[]; edges: MapEdge[] };

export function isMapEdgeKind(v: string): v is MapEdgeKind {
  return (MAP_EDGE_KINDS as readonly string[]).includes(v);
}

/** Texto que o card mostra, sem ir ao banco: o rótulo cacheado, senão o corpo. */
export function nodeTitle(node: MapNode): string {
  const label = node.label?.trim();
  if (label) return label;
  if (node.kind === "texto") return node.body?.trim().slice(0, 60) || "(texto vazio)";
  return `${MAP_NODE_KIND_LABEL[node.kind]} #${node.entity_id ?? "?"}`;
}

// ── Mapas ────────────────────────────────────────────────────────────────────
export async function listMaps(): Promise<KnowledgeMap[]> {
  return getDb().select<KnowledgeMap[]>(
    `SELECT id, name, description, sort, created_at, updated_at
       FROM knowledge_maps ORDER BY sort, updated_at DESC`
  );
}

export async function createMap(name = ""): Promise<number> {
  const res = await getDb().execute("INSERT INTO knowledge_maps (name) VALUES ($1)", [
    name.trim() || "Novo mapa",
  ]);
  emitDataChanged();
  return Number(res.lastInsertId);
}

export async function renameMap(id: number, name: string): Promise<void> {
  await getDb().execute(
    "UPDATE knowledge_maps SET name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
    [name.trim() || "Mapa sem nome", id]
  );
  emitDataChanged();
}

export async function setMapDescription(id: number, description: string | null): Promise<void> {
  await getDb().execute(
    "UPDATE knowledge_maps SET description = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
    [description?.trim() || null, id]
  );
  emitDataChanged();
}

export async function deleteMap(id: number): Promise<void> {
  // CASCADE leva nós e conectores junto.
  await getDb().execute("DELETE FROM knowledge_maps WHERE id = $1", [id]);
  emitDataChanged();
}

/** Reordena gravando `sort` pela posição na lista. */
export async function reorderMaps(orderedIds: number[]): Promise<void> {
  const db = getDb();
  for (let i = 0; i < orderedIds.length; i++) {
    await db.execute("UPDATE knowledge_maps SET sort = $1 WHERE id = $2", [i, orderedIds[i]]);
  }
  emitDataChanged();
}

/**
 * "Salvar como se fosse um novo": copia mapa, cards e conectores. Os ids dos
 * nós mudam, então as arestas são reescritas pelo mapa velho→novo — sem isso a
 * cópia sairia com os conectores apontando pros nós do original.
 */
export async function duplicateMap(id: number, name?: string): Promise<number> {
  const db = getDb();
  const src = await db.select<KnowledgeMap[]>(
    "SELECT id, name, description, sort, created_at, updated_at FROM knowledge_maps WHERE id = $1",
    [id]
  );
  if (!src[0]) throw new Error("Mapa não encontrado");

  const res = await db.execute(
    "INSERT INTO knowledge_maps (name, description, sort) VALUES ($1, $2, $3)",
    [name?.trim() || `${src[0].name} (cópia)`, src[0].description, src[0].sort]
  );
  const newId = Number(res.lastInsertId);

  const { nodes, edges } = await mapContent(id);
  const idMap = new Map<number, number>();
  for (const n of nodes) {
    const r = await db.execute(
      `INSERT INTO knowledge_map_nodes (map_id, kind, entity_id, label, body, x, y, color)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [newId, n.kind, n.entity_id, n.label, n.body, n.x, n.y, n.color]
    );
    idMap.set(n.id, Number(r.lastInsertId));
  }
  for (const e of edges) {
    const s = idMap.get(e.source_node_id);
    const t = idMap.get(e.target_node_id);
    if (s == null || t == null) continue;
    await db.execute(
      `INSERT INTO knowledge_map_edges (map_id, source_node_id, target_node_id, kind, label, color)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [newId, s, t, e.kind, e.label, e.color]
    );
  }
  emitDataChanged();
  return newId;
}

// ── Conteúdo do mapa ─────────────────────────────────────────────────────────
export async function mapContent(mapId: number): Promise<MapContent> {
  const db = getDb();
  const nodes = await db.select<MapNode[]>(
    `SELECT id, map_id, kind, entity_id, label, body, x, y, color
       FROM knowledge_map_nodes WHERE map_id = $1 ORDER BY id`,
    [mapId]
  );
  const edges = await db.select<MapEdge[]>(
    `SELECT id, map_id, source_node_id, target_node_id, kind, label, color
       FROM knowledge_map_edges WHERE map_id = $1 ORDER BY id`,
    [mapId]
  );
  return { nodes, edges };
}

async function touch(mapId: number): Promise<void> {
  await getDb().execute("UPDATE knowledge_maps SET updated_at = CURRENT_TIMESTAMP WHERE id = $1", [
    mapId,
  ]);
}

export type NewNode = {
  kind: MapNodeKind;
  entity_id?: number | null;
  label?: string | null;
  body?: string | null;
  x?: number;
  y?: number;
  color?: string | null;
};

export async function addNode(mapId: number, node: NewNode): Promise<number> {
  const res = await getDb().execute(
    `INSERT INTO knowledge_map_nodes (map_id, kind, entity_id, label, body, x, y, color)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      mapId,
      node.kind,
      node.entity_id ?? null,
      node.label ?? null,
      node.body ?? null,
      node.x ?? 40,
      node.y ?? 40,
      node.color ?? null,
    ]
  );
  await touch(mapId);
  emitDataChanged();
  return Number(res.lastInsertId);
}

export async function updateNode(
  id: number,
  patch: Partial<Pick<MapNode, "label" | "body" | "color" | "entity_id" | "kind">>
): Promise<void> {
  const cols: string[] = [];
  const params: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    cols.push(`${k} = $${cols.length + 1}`);
    params.push(v);
  }
  if (cols.length === 0) return;
  params.push(id);
  await getDb().execute(
    `UPDATE knowledge_map_nodes SET ${cols.join(", ")} WHERE id = $${params.length}`,
    params
  );
  emitDataChanged();
}

/** Posição do card (arrastar). Não mexe em updated_at do mapa a cada pixel:
 *  arrastar é arrumação, e o carimbo serve pra ordenar a lista por edição. */
export async function setNodePos(id: number, x: number, y: number): Promise<void> {
  await getDb().execute("UPDATE knowledge_map_nodes SET x = $1, y = $2 WHERE id = $3", [x, y, id]);
}

export async function removeNode(id: number): Promise<void> {
  // CASCADE leva os conectores que tocavam o card.
  await getDb().execute("DELETE FROM knowledge_map_nodes WHERE id = $1", [id]);
  emitDataChanged();
}

export async function addEdge(
  mapId: number,
  source: number,
  target: number,
  kind: MapEdgeKind = "seta"
): Promise<void> {
  if (source === target) return;
  await getDb().execute(
    `INSERT INTO knowledge_map_edges (map_id, source_node_id, target_node_id, kind)
     VALUES ($1, $2, $3, $4)`,
    [mapId, source, target, kind]
  );
  await touch(mapId);
  emitDataChanged();
}

export async function updateEdge(
  id: number,
  patch: Partial<Pick<MapEdge, "kind" | "label" | "color">>
): Promise<void> {
  const cols: string[] = [];
  const params: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    cols.push(`${k} = $${cols.length + 1}`);
    params.push(v);
  }
  if (cols.length === 0) return;
  params.push(id);
  await getDb().execute(
    `UPDATE knowledge_map_edges SET ${cols.join(", ")} WHERE id = $${params.length}`,
    params
  );
  emitDataChanged();
}

export async function removeEdge(id: number): Promise<void> {
  await getDb().execute("DELETE FROM knowledge_map_edges WHERE id = $1", [id]);
  emitDataChanged();
}

/**
 * Relê os rótulos cacheados dos cards de entidade. Usado pelo botão "Atualizar
 * nomes": o cache é de propósito (mapa não se esvazia quando a GIG some), mas
 * quando a pessoa RENOMEIA a entidade ela quer ver o nome novo.
 */
export async function refreshNodeLabels(mapId: number): Promise<number> {
  const { nodes } = await mapContent(mapId);
  let changed = 0;
  for (const n of nodes) {
    if (n.entity_id == null) continue;
    let fresh: string | null = null;
    if (isEntityLinkType(n.kind)) {
      fresh = await resolveEntityLabel(n.kind, n.entity_id);
    } else if (n.kind === "nota") {
      const rows = await getDb().select<{ title: string }[]>(
        "SELECT title FROM notes WHERE id = $1",
        [n.entity_id]
      );
      fresh = rows[0]?.title?.trim() || null;
    }
    if (fresh && fresh !== n.label) {
      await updateNode(n.id, { label: fresh });
      changed++;
    }
  }
  return changed;
}
