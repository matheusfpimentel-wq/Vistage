import { getDb } from "@/lib/db";
import { emitDataChanged } from "@/lib/events";
import type { Gig } from "@/modules/gigs/types";
import type {
  Venue,
  VenueCreateInput,
  VenueStats,
  VenueUpdateInput,
} from "./types";

export type VenueFilters = {
  city?: string;
  search?: string;
  /** Tipos de venue aceitos. Lista vazia = todos (filtro desligado). */
  venueTypes?: string[];
  /** Prioridades aceitas. Lista vazia = todas. */
  priorities?: string[];
  state?: string;
  minCapacity?: number | null;
  maxCapacity?: number | null;
  /** `true` só os que aceitam evento, `false` só os que não, omitido = todos. */
  acceptsEvents?: boolean;
  /** `"open"` esconde os fechados, `"closed"` mostra só eles, omitido = todos. */
  closed?: "open" | "closed";
};

/** Quantos filtros estão realmente ligados — pro contador do botão "Filtros". */
export function countActiveVenueFilters(f: VenueFilters): number {
  let n = 0;
  if (f.city?.trim()) n++;
  if (f.state?.trim()) n++;
  if (f.venueTypes && f.venueTypes.length > 0) n++;
  if (f.priorities && f.priorities.length > 0) n++;
  if (f.minCapacity != null || f.maxCapacity != null) n++;
  if (f.acceptsEvents !== undefined) n++;
  if (f.closed) n++;
  return n;
}

/** Nota técnica acumulada num venue (som/energia/setup), com origem numa GIG. */
export type VenueTechNote = {
  id: number;
  venue_id: number;
  gig_id: number | null;
  text: string;
  created_at: string;
};

/** Salva uma nota técnica no venue (a partir do debrief de uma GIG). */
export async function addVenueTechNote(
  venueId: number,
  gigId: number | null,
  text: string
): Promise<number> {
  const db = getDb();
  const clean = text.trim();
  if (!clean) return 0;
  const res = await db.execute(
    "INSERT INTO venue_tech_notes (venue_id, gig_id, text) VALUES ($1, $2, $3)",
    [venueId, gigId, clean]
  );
  emitDataChanged();
  return Number(res.lastInsertId ?? 0);
}

/** Lista as notas técnicas de um venue, mais recentes primeiro. */
export async function listVenueTechNotes(venueId: number): Promise<VenueTechNote[]> {
  const db = getDb();
  return db.select<VenueTechNote[]>(
    "SELECT id, venue_id, gig_id, text, created_at FROM venue_tech_notes WHERE venue_id = $1 ORDER BY created_at DESC, id DESC",
    [venueId]
  );
}

export async function deleteVenueTechNote(id: number): Promise<void> {
  const db = getDb();
  await db.execute("DELETE FROM venue_tech_notes WHERE id = $1", [id]);
  emitDataChanged();
}

export async function listVenues(filters: VenueFilters = {}): Promise<Venue[]> {
  const db = getDb();
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.city && filters.city.trim().length > 0) {
    params.push(`%${filters.city.trim()}%`);
    where.push(`city LIKE $${params.length}`);
  }
  if (filters.search && filters.search.trim().length > 0) {
    const q = `%${filters.search.trim()}%`;
    params.push(q, q, q);
    const i = params.length;
    where.push(
      `(name LIKE $${i - 2} OR owner_name LIKE $${i - 1} OR notes LIKE $${i})`
    );
  }

  if (filters.state && filters.state.trim().length > 0) {
    params.push(`%${filters.state.trim()}%`);
    where.push(`state LIKE $${params.length}`);
  }
  // Lista vazia significa filtro DESLIGADO, não "nenhum tipo serve" — senão
  // desmarcar o último tipo esvaziaria a tela em vez de voltar ao normal.
  if (filters.venueTypes && filters.venueTypes.length > 0) {
    const ph = filters.venueTypes.map((t) => {
      params.push(t);
      return `$${params.length}`;
    });
    where.push(`venue_type IN (${ph.join(", ")})`);
  }
  if (filters.priorities && filters.priorities.length > 0) {
    const ph = filters.priorities.map((p) => {
      params.push(p);
      return `$${params.length}`;
    });
    where.push(`priority IN (${ph.join(", ")})`);
  }
  if (filters.minCapacity != null) {
    params.push(filters.minCapacity);
    where.push(`capacity >= $${params.length}`);
  }
  if (filters.maxCapacity != null) {
    params.push(filters.maxCapacity);
    where.push(`capacity <= $${params.length}`);
  }
  if (filters.acceptsEvents !== undefined) {
    params.push(filters.acceptsEvents ? 1 : 0);
    where.push(`accepts_events = $${params.length}`);
  }
  if (filters.closed === "open") where.push("is_closed = 0");
  if (filters.closed === "closed") where.push("is_closed = 1");

  const sql =
    "SELECT * FROM venues" +
    (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
    " ORDER BY name COLLATE NOCASE ASC";
  return db.select<Venue[]>(sql, params);
}

/**
 * Grava a ordem MANUAL dos venues: a posição de cada id vira o sort_order,
 * começando em 1 (0 fica reservado pra "nunca foi posicionado").
 *
 * Tudo num lote só: meia dúzia de UPDATEs soltos deixaria a lista numa ordem
 * inválida se um deles falhasse no meio.
 */
export async function reorderVenues(orderedIds: number[]): Promise<void> {
  if (orderedIds.length === 0) return;
  const db = getDb();
  await db.executeBatch(
    orderedIds.map((id, i) => ({
      sql: "UPDATE venues SET sort_order = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
      params: [i + 1, id],
    }))
  );
  emitDataChanged();
}

export async function getVenue(id: number): Promise<Venue | null> {
  const db = getDb();
  const rows = await db.select<Venue[]>("SELECT * FROM venues WHERE id = $1", [id]);
  return rows[0] ?? null;
}

export async function createVenue(input: VenueCreateInput): Promise<number> {
  const db = getDb();
  const cols = Object.keys(input);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const values = cols.map((k) => (input as Record<string, unknown>)[k]);
  const res = await db.execute(
    `INSERT INTO venues (${cols.join(", ")}) VALUES (${placeholders})`,
    values
  );
  emitDataChanged();
  return Number(res.lastInsertId);
}

export async function updateVenue(input: VenueUpdateInput): Promise<void> {
  const db = getDb();
  const { id, ...rest } = input;
  const cols = Object.keys(rest);
  if (cols.length === 0) return;
  const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(", ");
  const values = cols.map((k) => (rest as Record<string, unknown>)[k]);
  values.push(id);
  await db.execute(
    `UPDATE venues SET ${sets}, updated_at = CURRENT_TIMESTAMP WHERE id = $${values.length}`,
    values
  );
  // Mantém venue_name/city/address nas GIGs sincronizados com o venue.
  if (rest.name || rest.city !== undefined || rest.address !== undefined) {
    const updated: string[] = [];
    const params: unknown[] = [];
    if (rest.name) { params.push(rest.name); updated.push(`venue_name = $${params.length}`); }
    if (rest.city !== undefined) { params.push(rest.city); updated.push(`venue_city = $${params.length}`); }
    if (rest.address !== undefined) { params.push(rest.address); updated.push(`venue_address = $${params.length}`); }
    if (updated.length > 0) {
      params.push(id);
      await db.execute(
        `UPDATE gigs SET ${updated.join(", ")} WHERE venue_id = $${params.length}`,
        params
      );
    }
  }
  emitDataChanged();
}

export async function deleteVenue(id: number): Promise<void> {
  const db = getDb();
  // GIGs e festas vinculadas perdem venue_id (venue_name já está salvo e não é apagado).
  await db.execute("UPDATE gigs SET venue_id = NULL WHERE venue_id = $1", [id]);
  await db.execute("UPDATE parties SET venue_id = NULL WHERE venue_id = $1", [id]);
  await db.execute("DELETE FROM venues WHERE id = $1", [id]);
  const { unlinkTasksFromEntity } = await import("@/modules/tasks/api");
  await unlinkTasksFromEntity("venue", id);
  emitDataChanged();
}

export async function getVenueStats(venueId: number): Promise<VenueStats> {
  const db = getDb();
  const rows = await db.select<
    {
      n: number;
      total: number | null;
      last: string | null;
      avg_c: number | null;
      avg_t: number | null;
      avg_r: number | null;
      avg_f: number | null;
    }[]
  >(
    `SELECT COUNT(*) as n,
            SUM(cache_amount) as total,
            MAX(date) as last,
            AVG(rating_charisma) as avg_c,
            AVG(rating_technique) as avg_t,
            AVG(rating_repertoire) as avg_r,
            AVG(rating_floor) as avg_f
       FROM gigs WHERE venue_id = $1`,
    [venueId]
  );
  const r = rows[0];
  const ratings = [r.avg_c, r.avg_t, r.avg_r, r.avg_f].filter(
    (v): v is number => typeof v === "number"
  );
  return {
    gigCount: r.n ?? 0,
    totalRevenue: r.total ?? 0,
    lastGigDate: r.last ?? null,
    avgRating:
      ratings.length > 0 ? ratings.reduce((s, v) => s + v, 0) / ratings.length : null,
  };
}

export async function listGigsByVenue(venueId: number): Promise<Gig[]> {
  const db = getDb();
  return db.select<Gig[]>(
    "SELECT * FROM gigs WHERE venue_id = $1 ORDER BY date DESC",
    [venueId]
  );
}

export async function geocodeVenue(
  venue: Pick<Venue, "id" | "name" | "city" | "state" | "country">
): Promise<{ lat: number; lng: number } | null> {
  const parts = [venue.name, venue.city, venue.state, venue.country].filter(Boolean);
  const q = encodeURIComponent(parts.join(", "));
  try {
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${q}`,
      { headers: { "User-Agent": "Vistage/1.0" } }
    );
    const data = await resp.json() as { lat: string; lon: string }[];
    if (!data[0]) return null;
    return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
  } catch {
    return null;
  }
}

export async function saveVenueCoords(
  id: number,
  lat: number,
  lng: number
): Promise<void> {
  const db = getDb();
  await db.execute(
    "UPDATE venues SET lat = $1, lng = $2, geocoded_at = CURRENT_TIMESTAMP WHERE id = $3",
    [lat, lng, id]
  );
  emitDataChanged();
}
