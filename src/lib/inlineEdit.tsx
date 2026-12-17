import { useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { toast } from "@/components/ui/toaster";
import { useContextMenu } from "@/components/ui/context-menu";
import { cn } from "@/lib/utils";

/**
 * Edição INLINE numa célula de tabela: clique duplo abre o campo ali mesmo,
 * sem passar pelo formulário.
 *
 * Mesma mecânica que a aba Planilha das GIGs já usava (clique duplo, Enter
 * salva, Esc cancela, erro em toast), extraída daqui pra valer nas quatro
 * tabelas em vez de só numa aba. A diferença é o CONTROLE: a planilha digita
 * tudo como texto e valida depois — aqui campo de lista vira dropdown, porque
 * é o que não deixa escrever um status que não existe.
 *
 * A lista do dropdown sai num POP-UP (o mesmo portal do menu de contexto), não
 * dentro da célula: seis opções empilhadas na célula esticariam a linha e
 * empurrariam a tabela inteira pra baixo a cada edição.
 *
 * O clique SIMPLES na linha deixou de abrir o formulário — ele brigava com o
 * clique duplo, porque o formulário abria antes do segundo clique chegar. O
 * formulário agora abre pelo botão direito → "Editar", pela coluna de ações ou
 * pelo teclado (Enter/Espaço na linha focada).
 *
 * Quem persiste é a PÁGINA, não a tabela: cada `save` chama a API do módulo,
 * que é onde moram os efeitos colaterais (transição de status da GIG, histórico
 * de stage de uma track, espelhamento no Financeiro). A tabela só sabe qual
 * campo a célula representa.
 */

export type InlineOption = { value: string; label: string };

type EditorBase = {
  /** Nome do campo, pro título da célula e pra mensagem de erro. */
  label: string;
};

export type InlineEditor<T> =
  | (EditorBase & {
      kind: "text" | "number" | "date" | "time";
      get: (row: T) => string;
      save: (row: T, raw: string) => Promise<void>;
    })
  | (EditorBase & {
      kind: "select";
      options: readonly InlineOption[];
      /** Permite esvaziar o campo: acrescenta "—" no topo da lista. */
      clearable?: boolean;
      get: (row: T) => string;
      save: (row: T, value: string) => Promise<void>;
    })
  /**
   * Campo de VÁRIOS valores (os papéis de uma pessoa). A lista fica aberta
   * enquanto se marca: papel é coisa que se mexe em conjunto — "virou parceiro
   * e deixou de ser alvo" são dois cliques —, e fechar a cada marca obrigaria a
   * reabrir o menu pra cada um.
   */
  | (EditorBase & {
      kind: "multi";
      options: readonly InlineOption[];
      get: (row: T) => string[];
      save: (row: T, values: string[]) => Promise<void>;
    });

/**
 * Converte texto digitado em número aceitando o formato brasileiro:
 * "1.234,56" e "1234,56" viram 1234.56. Vazio vira null (campo limpo).
 * Devolve `undefined` quando não dá pra ler um número — aí não salvamos.
 */
export function parseDecimalBR(raw: string): number | null | undefined {
  const s = raw.replace(/[R$\s]/g, "").trim();
  if (s === "") return null;
  // Com vírgula presente, o ponto só pode ser separador de milhar.
  const normalized = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : undefined;
}

/** Lista de opções com marca na atual. */
function OptionList<T>({
  row,
  editor,
  onPick,
}: {
  row: T;
  editor: Extract<InlineEditor<T>, { kind: "select" }>;
  onPick: (value: string) => void;
}) {
  const current = editor.get(row);
  const opts = editor.clearable
    ? [{ value: "", label: "—" }, ...editor.options]
    : editor.options;
  return (
    <div className="px-1 py-1">
      <div className="px-1 pb-1 text-xs text-muted-foreground">{editor.label}</div>
      {opts.map((o) => (
        <button
          key={o.value}
          type="button"
          role="menuitemradio"
          aria-checked={o.value === current}
          onClick={() => onPick(o.value)}
          className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <Check
            className={cn(
              "h-4 w-4 shrink-0",
              o.value === current ? "opacity-100" : "opacity-0"
            )}
          />
          {o.label || "—"}
        </button>
      ))}
    </div>
  );
}

/**
 * Lista de marcáveis. O estado vive AQUI, não na linha: a linha só é relida
 * depois do refresh da página, e sem rascunho local as marcas voltariam ao
 * estado antigo entre um clique e o outro.
 */
function MultiList<T>({
  row,
  editor,
  onChange,
}: {
  row: T;
  editor: Extract<InlineEditor<T>, { kind: "multi" }>;
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState<string[]>(() => editor.get(row));
  return (
    <div className="px-1 py-1">
      <div className="px-1 pb-1 text-xs text-muted-foreground">{editor.label}</div>
      {editor.options.map((o) => {
        const on = draft.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            role="menuitemcheckbox"
            aria-checked={on}
            onClick={() => {
              const next = on ? draft.filter((v) => v !== o.value) : [...draft, o.value];
              setDraft(next);
              onChange(next);
            }}
            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <Check className={cn("h-4 w-4 shrink-0", on ? "opacity-100" : "opacity-0")} />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function useInlineEdit<T>(rowKey: (row: T) => string | number) {
  const [at, setAt] = useState<{ row: string | number; col: string } | null>(null);
  const [draft, setDraft] = useState("");
  const picker = useContextMenu();
  // Trava a edição em voo: o Enter dispara o commit e o blur logo atrás
  // dispararia um segundo, gravando duas vezes.
  const committing = useRef(false);

  function isEditing(row: T, colId: string): boolean {
    return at != null && at.row === rowKey(row) && at.col === colId;
  }

  function cancel() {
    setAt(null);
  }

  async function commit(row: T, editor: InlineEditor<T>, raw: string) {
    // "multi" não passa por aqui (não tem campo de digitação nem Enter); o
    // early-return também é o que estreita o tipo de `get`/`save` abaixo.
    if (editor.kind === "multi") return;
    if (committing.current) return;
    committing.current = true;
    setAt(null);
    if (raw === editor.get(row)) return; // nada mudou
    if (editor.kind === "number" && parseDecimalBR(raw) === undefined) {
      toast.error(`${editor.label}: "${raw}" não é um número.`);
      return;
    }
    try {
      await editor.save(row, raw);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.error(`Erro ao salvar ${editor.label}: ${msg}`);
    }
  }

  async function commitMulti(
    row: T,
    editor: Extract<InlineEditor<T>, { kind: "multi" }>,
    values: string[]
  ) {
    try {
      await editor.save(row, values);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast.error(`Erro ao salvar ${editor.label}: ${msg}`);
    }
  }

  function open(
    e: { preventDefault: () => void; clientX: number; clientY: number },
    row: T,
    colId: string,
    editor: InlineEditor<T>
  ) {
    if (editor.kind === "multi") {
      picker.open(e, [
        {
          kind: "node",
          render: () => (
            <MultiList
              row={row}
              editor={editor}
              onChange={(values) => void commitMulti(row, editor, values)}
            />
          ),
        },
      ]);
      return;
    }
    if (editor.kind === "select") {
      picker.open(e, [
        {
          kind: "node",
          render: (close) => (
            <OptionList
              row={row}
              editor={editor}
              onPick={(v) => {
                close();
                committing.current = false;
                void commit(row, editor, v);
              }}
            />
          ),
        },
      ]);
      return;
    }
    setAt({ row: rowKey(row), col: colId });
    setDraft(editor.get(row));
    committing.current = false;
  }

  /**
   * Props pro `<td>`. Sem editor, devolve objeto vazio: a célula segue só de
   * leitura e o clique duplo sobe pra linha, que abre o formulário.
   */
  function cellProps(row: T, colId: string, editor?: InlineEditor<T>) {
    if (!editor) return {};
    return {
      onDoubleClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        open(e, row, colId, editor);
      },
      title: `Clique duplo pra editar ${editor.label}`,
    };
  }

  /** O campo de digitação. Chame só quando `isEditing` for verdadeiro. */
  function field(row: T, editor: InlineEditor<T>): ReactNode {
    return (
      <input
        autoFocus
        type={editor.kind === "date" ? "date" : editor.kind === "time" ? "time" : "text"}
        inputMode={editor.kind === "number" ? "decimal" : undefined}
        className="w-full min-w-0 rounded bg-background px-1 py-0.5 text-sm outline-none ring-1 ring-primary"
        value={draft}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit(row, editor, draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void commit(row, editor, draft);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            cancel();
          }
        }}
      />
    );
  }

  return { isEditing, cancel, cellProps, field, element: picker.element };
}
