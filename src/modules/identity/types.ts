export const SOCIAL_NETWORKS = [
  "Instagram",
  "TikTok",
  "YouTube",
  "X (Twitter)",
  "LinkedIn",
  "Threads",
  "Spotify",
  "SoundCloud",
  "Beatport",
  "Bandcamp",
  "Mixcloud",
  "Apple Music",
  "Website",
  "Outro",
] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

export type SocialLink = {
  network: SocialNetwork | string;
  handle: string;
  url: string;
};

type PaletteColor = {
  hex: string;
  /** Rótulo opcional (ex: "Roxo principal", "Acento", "Texto escuro"). */
  label?: string;
};

type FontEntry = {
  /** Nome da fonte (ex: "Clash Display", "Inter"). */
  name: string;
  /** Uso opcional (ex: "Títulos", "Corpo", "Destaque"). */
  role?: string;
  /** Caminho opcional do arquivo da fonte anexado. */
  file_path?: string | null;
};

/** Um arquivo de mídia na galeria de identidade (foto ou vídeo local). */
export type IdentityPhoto = {
  /** Caminho absoluto do arquivo em uploads/. */
  path: string;
  /** Legenda opcional. */
  caption?: string;
  /** "photo" (padrão) ou "video". */
  type?: "photo" | "video";
  /** Álbum ao qual a foto pertence. Vazio/ausente = "Sem álbum". */
  album?: string;
};

/** Qual marca a versão representa. */
export type MarkKind = "logo" | "isotype";

export const MARK_BACKGROUNDS = ["auto", "claro", "escuro", "xadrez"] as const;
/**
 * Fundo da miniatura. Uma versão monocromática BRANCA é invisível sobre card
 * branco — e não adianta só "clarear no tema escuro", porque o arquivo é que é
 * claro, não o tema. Por isso o fundo é dado da versão, não do tema.
 */
export type MarkBackground = (typeof MARK_BACKGROUNDS)[number];

export const MARK_BACKGROUND_LABEL: Record<MarkBackground, string> = {
  auto: "Automático",
  claro: "Fundo claro",
  escuro: "Fundo escuro",
  xadrez: "Xadrez (transparência)",
};

/**
 * Uma VERSÃO do logotipo ou do isótipo (horizontal, empilhada, monocromática
 * branca/preta, reduzida…). A principal continua em
 * `logo_path`/`isotype_path` — é ela que o resto do app usa; estas são as
 * alternativas, guardadas em `mark_versions`.
 */
export type MarkVersion = {
  mark: MarkKind;
  /** Caminho absoluto do arquivo em uploads/. */
  path: string;
  /** Nome da versão (ex: "Horizontal branco", "Reduzida"). */
  label?: string;
  bg?: MarkBackground;
};

/** Link para uma pasta externa de fotos (Google Drive, Dropbox, etc). */
export type FolderLink = {
  name: string;
  url: string;
};

export type ArtistIdentity = {
  id: 1;
  artist_name: string | null;
  bio_short: string | null;
  bio_long: string | null;
  socials: SocialLink[];
  logo_path: string | null;
  isotype_path: string | null;
  /** Outras versões da marca (a principal fica em logo_path/isotype_path). */
  mark_versions: MarkVersion[];
  presskit_path: string | null;
  /** Link (URL) para o presskit hospedado externamente. */
  presskit_link: string | null;
  /** Arquivo do manual de marca (PDF). */
  brand_manual_path: string | null;
  /** Paleta livre (qualquer número de cores). Substitui primary/secondary. */
  palette: PaletteColor[];
  /** Fontes da marca (tipografia). */
  fonts: FontEntry[];
  /** Galeria de fotos (arquivos locais). */
  photos: IdentityPhoto[];
  /** Links para pastas externas de fotos. */
  folder_links: FolderLink[];
  notes: string | null;
  updated_at: string;
};

export type ArtistIdentityInput = Omit<ArtistIdentity, "id" | "updated_at">;

export const TEMPLATE_CATEGORIES = [
  "Story",
  "Carrossel",
  "Agenda",
  "Banner",
  "Capa",
  "Outro",
] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export type ArtistTemplate = {
  id: number;
  name: string;
  /** Tipo: um dos TEMPLATE_CATEGORIES ou um nome livre (via "Outro"). */
  category: string | null;
  file_path: string | null;
  thumbnail_path: string | null;
  content: string | null;
  notes: string | null;
  created_at: string;
};

export type ArtistTemplateCreateInput = Omit<ArtistTemplate, "id" | "created_at">;
