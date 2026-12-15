export const VENUE_TYPES = ["Club", "Bar", "Espaço para eventos", "Teatro", "Festival", "Outro"] as const;
export type VenueType = (typeof VENUE_TYPES)[number];

export const VENUE_PRIORITIES = ["Alta", "Média", "Baixa"] as const;
export type VenuePriority = (typeof VENUE_PRIORITIES)[number];

/** Por qual campo a visão de cards agrupa. */
export const VENUE_GROUP_BYS = ["venue_type", "priority", "city", "accepts_events", "none"] as const;
export type VenueGroupBy = (typeof VENUE_GROUP_BYS)[number];

export const VENUE_GROUP_BY_LABEL: Record<VenueGroupBy, string> = {
  venue_type: "Tipo",
  priority: "Prioridade",
  city: "Cidade",
  accepts_events: "Aceita eventos",
  none: "Sem agrupar",
};

/**
 * Agrupamentos em que ARRASTAR entre categorias reatribui o campo. Cidade fica
 * de fora de propósito: cidade é texto livre e um venue não muda de cidade
 * porque alguém arrastou o card — ali o arrasto só reordena.
 */
export const VENUE_REASSIGNABLE_GROUPS: readonly VenueGroupBy[] = [
  "venue_type",
  "priority",
  "accepts_events",
];

// kept for DB compat — no longer exposed in UI
const VENUE_STAR_STATUSES = ["target", "played", "favorite"] as const;
type VenueStarStatus = (typeof VENUE_STAR_STATUSES)[number];

export type Venue = {
  id: number;
  name: string;
  venue_type: VenueType | null;
  star_status: VenueStarStatus | null;
  priority: VenuePriority | null;
  city: string | null;
  state: string | null;
  country: string | null;
  address: string | null;
  founded_year: number | null;
  capacity: number | null;
  owner_name: string | null;
  owner_role: string | null;
  owner_phone: string | null;
  owner_email: string | null;
  instagram: string | null;
  website: string | null;
  notes: string | null;
  photo_path: string | null;
  concept?: string | null;
  dominant_genre?: string | null;
  rider_equipment?: string | null;
  regular_audience?: string | null;
  djs_residentes?: string | null;
  lat: number | null;
  lng: number | null;
  geocoded_at: string | null;
  is_closed: number;
  /** 1 = a casa aluga/recebe evento de terceiro, não só contrata DJ. */
  accepts_events: number;
  /** Como é a parceria quando aceita eventos. Só faz sentido com accepts_events = 1. */
  partnership_type: string | null;
  /**
   * Posição MANUAL na visão de cards e na lista. 0 = nunca foi posicionado,
   * e aí vale o desempate de sempre (prioridade e depois nome).
   */
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type VenueCreateInput = Omit<
  Venue,
  "id" | "created_at" | "updated_at" | "lat" | "lng" | "geocoded_at" | "sort_order"
> & {
  lat?: number | null;
  lng?: number | null;
  geocoded_at?: string | null;
  /** Omitido no cadastro: entra como 0 pelo DEFAULT e só muda ao arrastar. */
  sort_order?: number;
};
export type VenueUpdateInput = Partial<VenueCreateInput> & { id: number };

export type VenueStats = {
  gigCount: number;
  totalRevenue: number;
  lastGigDate: string | null;
  avgRating: number | null;
};
