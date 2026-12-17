import { Check, Download, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { confirmDialog } from "@/components/ui/confirm";
import { useContextMenu, type ContextMenuEntry } from "@/components/ui/context-menu";
import { promptDialog } from "@/components/ui/prompt";
import { toast } from "@/components/ui/toaster";
import {
  IMAGE_EXTS,
  baseName,
  deleteAttachment,
  pickFiles,
  saveAttachment,
  useImageUrl,
} from "@/lib/uploads";
import { cn } from "@/lib/utils";
import {
  MARK_BACKGROUNDS,
  MARK_BACKGROUND_LABEL,
  type MarkBackground,
  type MarkKind,
  type MarkVersion,
} from "../types";

/**
 * Tira a extensão do nome do arquivo pra virar rótulo inicial da versão:
 * "logo-horizontal-branco.png" → "logo-horizontal-branco".
 */
function labelFromPath(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Classe/estilo do fundo da miniatura. Ver MarkBackground em types.ts. */
function bgStyle(bg: MarkBackground | undefined): {
  className: string;
  style?: React.CSSProperties;
} {
  switch (bg) {
    case "claro":
      return { className: "bg-white" };
    case "escuro":
      return { className: "bg-neutral-900" };
    case "xadrez":
      return {
        className: "bg-white",
        style: {
          backgroundImage:
            "conic-gradient(#0000 90deg, #0000001f 90deg 180deg, #0000 180deg 270deg, #0000001f 270deg)",
          backgroundSize: "14px 14px",
        },
      };
    default:
      return { className: "bg-muted" };
  }
}

/** Salva uma CÓPIA do arquivo onde o usuário escolher (mesmo par do AttachmentField). */
async function downloadCopy(path: string, title: string): Promise<void> {
  try {
    const [{ save: saveDialog }, { copyFile }] = await Promise.all([
      import("@tauri-apps/plugin-dialog"),
      import("@tauri-apps/plugin-fs"),
    ]);
    const name = baseName(path);
    const ext = name.includes(".") ? name.split(".").pop()! : "";
    const dest = await saveDialog({
      title,
      defaultPath: name,
      filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
    });
    if (!dest) return;
    await copyFile(path, dest);
    toast.success(`${name} salvo`);
  } catch (e) {
    toast.error(`Não consegui salvar: ${String(e)}`);
  }
}

type Props = {
  mark: MarkKind;
  /** Nome legível da marca ("Logotipo", "Isótipo") — rótulos e toasts. */
  markLabel: string;
  /** Caminho da versão PRINCIPAL (logo_path / isotype_path). */
  principal: string | null;
  onPrincipalChange: (path: string | null) => void;
  /** Lista inteira (das duas marcas) — o componente filtra a sua. */
  versions: MarkVersion[];
  onVersionsChange: (next: MarkVersion[]) => void;
  /** Subpasta em uploads/ (ex: "identity/logo"). */
  subdir: string;
};

/**
 * Tira de versões alternativas de uma marca. A principal segue no
 * AttachmentField acima (fonte única pro resto do app); aqui ficam as outras —
 * horizontal, empilhada, monocromática, reduzida.
 */
export function MarkVersions({
  mark,
  markLabel,
  principal,
  onPrincipalChange,
  versions,
  onVersionsChange,
  subdir,
}: Props) {
  const menu = useContextMenu();
  const mine = versions.filter((v) => v.mark === mark);

  /** Substitui/remove uma versão preservando a ordem da lista completa. */
  function replace(path: string, next: MarkVersion | null) {
    const out: MarkVersion[] = [];
    for (const v of versions) {
      if (v.mark === mark && v.path === path) {
        if (next) out.push(next);
      } else {
        out.push(v);
      }
    }
    onVersionsChange(out);
  }

  async function addVersions() {
    const srcs = await pickFiles({
      title: `Versões de ${markLabel.toLowerCase()}`,
      extensions: IMAGE_EXTS,
      filterName: "Imagens",
    }).catch((e) => {
      toast.error(`Erro: ${String(e)}`);
      return [] as string[];
    });
    if (srcs.length === 0) return;
    const added: MarkVersion[] = [];
    for (const src of srcs) {
      try {
        const dest = await saveAttachment(src, subdir);
        // Xadrez por padrão: é o jeito que todo editor mostra transparência, e
        // lê igual nos dois temas. Com "auto" (fundo do card), a versão
        // monocromática BRANCA sumia no tema claro e parecia upload falhado.
        added.push({ mark, path: dest, label: labelFromPath(src), bg: "xadrez" });
      } catch (e) {
        toast.error(`Erro em ${baseName(src)}: ${String(e)}`);
      }
    }
    if (added.length === 0) return;
    onVersionsChange([...versions, ...added]);
    toast.success(
      added.length === 1
        ? `Versão adicionada: ${added[0].label}`
        : `${added.length} versões adicionadas`
    );
  }

  async function rename(v: MarkVersion) {
    const name = await promptDialog({
      title: "Nome da versão",
      placeholder: "Horizontal branco, Reduzida, Empilhada…",
      defaultValue: v.label ?? "",
      confirmLabel: "Salvar",
    });
    if (name === null) return;
    replace(v.path, { ...v, label: name.trim() || undefined });
  }

  /**
   * Troca a principal pela versão escolhida. A antiga NÃO some: volta pra tira
   * como versão (perder o arquivo que estava em uso seria perda silenciosa).
   */
  function promote(v: MarkVersion) {
    const next: MarkVersion[] = [];
    for (const item of versions) {
      if (item.mark === mark && item.path === v.path) {
        if (principal) {
          next.push({
            mark,
            path: principal,
            label: labelFromPath(principal),
            bg: "xadrez",
          });
        }
      } else {
        next.push(item);
      }
    }
    onVersionsChange(next);
    onPrincipalChange(v.path);
    toast.success(`${v.label ?? baseName(v.path)} virou a principal`);
  }

  async function removeVersion(v: MarkVersion) {
    const ok = await confirmDialog({
      title: "Excluir versão",
      description: `Apaga o arquivo "${v.label ?? baseName(v.path)}" de ${markLabel.toLowerCase()}. Não dá pra desfazer.`,
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    await deleteAttachment(v.path);
    replace(v.path, null);
  }

  function entriesFor(v: MarkVersion): ContextMenuEntry[] {
    return [
      { label: "Renomear", icon: Pencil, onSelect: () => void rename(v) },
      {
        kind: "submenu",
        label: "Fundo da miniatura",
        hint: MARK_BACKGROUND_LABEL[v.bg ?? "auto"],
        entries: MARK_BACKGROUNDS.map((bg) => ({
          label: MARK_BACKGROUND_LABEL[bg],
          checked: (v.bg ?? "auto") === bg,
          onSelect: () => replace(v.path, { ...v, bg: bg === "auto" ? undefined : bg }),
        })),
      },
      { kind: "separator" },
      { label: "Tornar principal", icon: Star, onSelect: () => promote(v) },
      {
        label: "Baixar uma cópia",
        icon: Download,
        onSelect: () => void downloadCopy(v.path, `Salvar ${markLabel}`),
      },
      { kind: "separator" },
      {
        label: "Excluir",
        icon: Trash2,
        destructive: true,
        onSelect: () => void removeVersion(v),
      },
    ];
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {mine.length === 0
            ? "Sem outras versões"
            : `${mine.length} ${mine.length === 1 ? "outra versão" : "outras versões"}`}
        </span>
        <button
          type="button"
          onClick={() => void addVersions()}
          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        >
          <Plus className="h-3 w-3" />
          Adicionar versão
        </button>
      </div>

      {mine.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {mine.map((v) => (
            <VersionThumb
              key={v.path}
              version={v}
              onContextMenu={(e) => menu.open(e, entriesFor(v))}
              onDoubleClick={() => void rename(v)}
            />
          ))}
        </div>
      )}

      {menu.element}
    </div>
  );
}

function VersionThumb({
  version,
  onContextMenu,
  onDoubleClick,
}: {
  version: MarkVersion;
  onContextMenu: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
}) {
  const url = useImageUrl(version.path);
  const bg = bgStyle(version.bg);
  return (
    <button
      type="button"
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      title={`${version.label ?? baseName(version.path)} — duplo clique renomeia, botão direito abre o menu`}
      className="group w-24 overflow-hidden rounded-md border text-left transition hover:border-primary"
    >
      <div
        className={cn("flex h-16 items-center justify-center", bg.className)}
        style={bg.style}
      >
        {url ? (
          <img
            src={url}
            alt={version.label ?? "Versão"}
            className="max-h-14 max-w-[88px] object-contain"
          />
        ) : (
          <Check className="h-4 w-4 opacity-0" />
        )}
      </div>
      <div className="truncate px-1.5 py-1 text-[11px] text-muted-foreground group-hover:text-foreground">
        {version.label ?? baseName(version.path)}
      </div>
    </button>
  );
}
