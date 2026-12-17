import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CalendarCheck,
  Copy,
  ExternalLink,
  Instagram,
  LayoutGrid,
  List,
  Mail,
  MapPin,
  MessageCircle,
  Plus,
  Star,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toaster";
import { useContextMenu, type ContextMenuEntry } from "@/components/ui/context-menu";
import { EmptyState } from "@/components/shared/EmptyState";
import { SkeletonList } from "@/components/shared/Skeleton";
import { ModuleToolbar } from "@/components/shared/ModuleToolbar";
import { ViewToggle } from "@/components/shared/ViewToggle";
import { ListDensityToggle, useListDensity } from "@/components/shared/ListDensityToggle";
import { useModuleView } from "@/lib/moduleView";
import { persistDocSetting } from "@/lib/docSettings";
import { useNewItemShortcut } from "@/lib/shortcuts";
import { exportPeopleCsv } from "@/lib/csv";
import { toLocalISODate, waLink } from "@/lib/format";
import { open as openShell } from "@tauri-apps/plugin-shell";
// CRM (contatos)
import { ContactForm } from "@/modules/crm/forms/ContactForm";
import { ContactDetail } from "@/modules/crm/forms/ContactDetail";
import {
  addInteraction,
  createContact,
  deleteContact,
  getContact,
  listContacts,
  updateContact,
  upsertSupplierMirror,
} from "@/modules/crm/api";
import {
  CONTACT_PRIORITIES,
  RELATIONSHIP_TYPES,
  priorityToRating,
  ratingToPriority,
  type Contact,
  type ContactPriority,
  type ContactRelationshipType,
} from "@/modules/crm/types";
import { RELATIONSHIP_ICON } from "@/modules/crm/relationMeta";
// Fornecedores
import { SupplierForm } from "@/modules/suppliers/forms/SupplierForm";
import { SupplierDetail } from "@/modules/suppliers/SupplierDetail";
import {
  deleteSupplier,
  listSupplierContactLinks,
  listSuppliers,
  setSupplierContact,
  updateSupplier,
} from "@/modules/suppliers/api";
import { GigForm } from "@/modules/gigs/forms/GigForm";
import { reorderPeople } from "./api";
import {
  PERSON_GROUP_BY,
  PERSON_GROUP_LABEL,
  personRef,
  type Person,
  type PersonGroupBy,
  type Role,
} from "./types";
import { copyValue } from "./components/PersonBits";
import { PersonCards } from "./views/PersonCards";
import { PersonTable } from "./views/PersonTable";

/**
 * Aba Pessoas: contatos e fornecedores numa lista só.
 *
 * Os filtros NÃO têm janela. "Filtros" abre um menu com um submenu por campo
 * (papéis, prioridade, cidade com as cidades que existem) — escolher um papel
 * era abrir um diálogo, marcar e fechar, e as mesmas opções ainda ocupavam uma
 * faixa de ícones no topo. O menu fica aberto enquanto se marca.
 */

// Prefixo `vistage.filter.` / `vistage.cols.` = chave PORTÁTIL: viaja no
// .vistage e volta ao abrir o documento noutra máquina.
const ROLE_FILTER_KEY = "vistage.filter.pessoas.roles";
const PRIORITY_FILTER_KEY = "vistage.filter.pessoas.priorities";
const CITY_FILTER_KEY = "vistage.filter.pessoas.cities";
const GROUP_BY_KEY = "vistage.cols.groupBy.pessoas";

type Filters = { roles: Role[]; priorities: ContactPriority[]; cities: string[] };

/** Lê uma lista salva, descartando valor que não existe mais. */
function loadFilterList(key: string, allowed?: readonly string[]): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (x): x is string => typeof x === "string" && (!allowed || allowed.includes(x))
    );
  } catch {
    return [];
  }
}

function loadGroupBy(): PersonGroupBy {
  try {
    const v = localStorage.getItem(GROUP_BY_KEY);
    return v && (PERSON_GROUP_BY as readonly string[]).includes(v) ? (v as PersonGroupBy) : "none";
  } catch {
    return "none";
  }
}

export function PessoasPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [persons, setPersons] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filters>(() => ({
    roles: loadFilterList(ROLE_FILTER_KEY, RELATIONSHIP_TYPES) as Role[],
    priorities: loadFilterList(PRIORITY_FILTER_KEY, CONTACT_PRIORITIES) as ContactPriority[],
    cities: loadFilterList(CITY_FILTER_KEY),
  }));
  const [groupBy, setGroupBy] = useState<PersonGroupBy>(loadGroupBy);
  const [view, setView] = useModuleView<"cards" | "list">("pessoas", "cards");
  const [density, setDensity] = useListDensity("pessoas");

  const [contactFormOpen, setContactFormOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Person["supplier"]>(null);

  const [contactDetailId, setContactDetailId] = useState<number | null>(null);
  const [supplierDetailId, setSupplierDetailId] = useState<number | null>(null);

  const [gigFormOpen, setGigFormOpen] = useState(false);
  const [gigPromoter, setGigPromoter] = useState<Contact | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [contacts, suppliers, links] = await Promise.all([
        listContacts(),
        listSuppliers(),
        listSupplierContactLinks(),
      ]);
      const supplierByContact = new Map<number, number>();
      for (const l of links) if (l.contact_id != null) supplierByContact.set(l.contact_id, l.id);
      const linkedSupplierIds = new Set(supplierByContact.values());

      const list: Person[] = [];
      for (const c of contacts) {
        const supId = supplierByContact.get(c.id) ?? null;
        list.push({
          key: `c${c.id}`,
          contact: c,
          supplier: null,
          supplierId: supId,
          name: c.name,
          city: c.city,
          company: c.company,
          email: c.email,
          phone: c.phone,
          instagram: c.instagram,
          roles: [
            ...c.relationship_types,
            ...(supId != null ? (["Fornecedor"] as Role[]) : []),
          ],
          priority: ratingToPriority(c.rating),
          priorityRank: c.rating ?? 0,
          lastInteraction: c.last_interaction_at,
          sortOrder: c.sort_order ?? 0,
        });
      }
      for (const s of suppliers) {
        if (linkedSupplierIds.has(s.id)) continue; // já representado pelo contato
        list.push({
          key: `s${s.id}`,
          contact: null,
          supplier: s,
          supplierId: s.id,
          name: s.name,
          city: s.city,
          company: null,
          email: s.email,
          phone: s.phone,
          instagram: s.instagram,
          roles: ["Fornecedor"],
          priority: ratingToPriority(s.rating),
          priorityRank: s.rating ?? 0,
          lastInteraction: null,
          sortOrder: s.sort_order ?? 0,
        });
      }
      // Ordem de exibição: quem foi POSICIONADO à mão primeiro (sort_order > 0),
      // na ordem escolhida; o resto cai no desempate de sempre — prioridade e
      // depois nome. Sem isso, arrastar não teria efeito nenhum ao recarregar.
      list.sort((a, b) => {
        const ao = a.sortOrder || Number.MAX_SAFE_INTEGER;
        const bo = b.sortOrder || Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
        if (a.priorityRank !== b.priorityRank) return b.priorityRank - a.priorityRank;
        return a.name.localeCompare(b.name, "pt-BR");
      });
      setPersons(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Deep-links de compatibilidade: ?open=<contactId>, ?supplier=<id>, ?role=…
  useEffect(() => {
    const openId = searchParams.get("open");
    const supId = searchParams.get("supplier");
    if (openId) {
      const id = Number(openId);
      void getContact(id).then((c) => {
        if (c) setContactDetailId(c.id);
      });
    }
    if (supId && !Number.isNaN(Number(supId))) setSupplierDetailId(Number(supId));
    const r = searchParams.get("role");
    if (r && (RELATIONSHIP_TYPES as readonly string[]).includes(r)) {
      setFilters((f) => ({ ...f, roles: [r as Role] }));
    }
    if (openId || supId) setSearchParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Cidades que existem de fato — é o que o submenu de cidade oferece. */
  const cities = useMemo(() => {
    const set = new Set<string>();
    for (const p of persons) {
      const c = p.city?.trim();
      if (c) set.add(c);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [persons]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return persons.filter((p) => {
      // multi-seleção: mostra quem tem QUALQUER um dos papéis marcados (OU).
      if (filters.roles.length > 0 && !p.roles.some((r) => filters.roles.includes(r)))
        return false;
      if (filters.priorities.length > 0 && !(p.priority && filters.priorities.includes(p.priority)))
        return false;
      if (filters.cities.length > 0 && !filters.cities.includes(p.city?.trim() ?? "")) return false;
      if (q) {
        const hay = [p.name, p.city, p.company, p.email, p.phone, p.instagram]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [persons, filters, search]);

  const activeFilterCount =
    filters.roles.length + filters.priorities.length + filters.cities.length;

  function newContact() {
    setEditingContact(null);
    setContactFormOpen(true);
  }
  useNewItemShortcut(newContact);

  function openPerson(p: Person) {
    if (p.contact) setContactDetailId(p.contact.id);
    else if (p.supplierId != null) setSupplierDetailId(p.supplierId);
  }

  // Editar abre o mesmo diálogo de detalhe (editável, com abas por relação).
  function editPerson(p: Person) {
    if (p.contact) {
      setContactDetailId(p.contact.id);
    } else if (p.supplier) {
      setEditingSupplier(p.supplier);
      setSupplierFormOpen(true);
    }
  }

  /**
   * Grava um campo editado na célula. Traduz `priority` pro `rating` (1..5) que
   * as duas tabelas guardam, e manda pro lado certo — contato ou fornecedor.
   */
  async function inlineSave(p: Person, patch: Record<string, unknown>): Promise<void> {
    const mapped: Record<string, unknown> = { ...patch };
    if ("priority" in mapped) {
      mapped.rating = priorityToRating((mapped.priority as ContactPriority | null) ?? null);
      delete mapped.priority;
    }
    if (p.contact) {
      await updateContact({ id: p.contact.id, ...mapped });
      // Contato com fornecedor espelho: mantém o par em sincronia, como o
      // formulário já faz ao salvar (idempotente por contact_id).
      if (p.supplierId != null) {
        const fresh = await getContact(p.contact.id);
        if (fresh) await upsertSupplierMirror(fresh);
      }
    } else if (p.supplier) {
      await updateSupplier({ id: p.supplier.id, ...mapped });
    }
    await refresh();
  }

  async function setRoles(p: Person, roles: string[]): Promise<void> {
    if (!p.contact) return;
    await updateContact({
      id: p.contact.id,
      relationship_types: roles as ContactRelationshipType[],
    });
    await refresh();
  }

  async function handleReorder(ordered: Person[]): Promise<void> {
    const refs = ordered.map(personRef).filter((r): r is NonNullable<typeof r> => r != null);
    // Pinta a nova ordem na hora; o refresh depois confirma com o banco.
    setPersons((prev) => {
      const pos = new Map(ordered.map((p, i) => [p.key, i + 1]));
      return [...prev]
        .map((p) => (pos.has(p.key) ? { ...p, sortOrder: pos.get(p.key)! } : p))
        .sort((a, b) => (a.sortOrder || Number.MAX_SAFE_INTEGER) - (b.sortOrder || Number.MAX_SAFE_INTEGER));
    });
    await reorderPeople(refs);
    await refresh();
  }

  /** Um clique = contato registrado hoje (o card pedia data e nota). */
  async function registerContact(p: Person): Promise<void> {
    if (!p.contact) return;
    try {
      await addInteraction(p.contact.id, toLocalISODate(), "Contato registrado pela lista");
      toast.success(`Contato com ${p.name} registrado hoje`);
      await refresh();
    } catch (e) {
      toast.error(`Erro: ${String(e)}`);
    }
  }

  // Inverso do toggle: dá o papel "Contato" a um fornecedor puro, criando um
  // contato espelho e vinculando-o (suppliers.contact_id). Aditivo e opt-in.
  async function makeContact(p: Person) {
    if (!p.supplier) return;
    const s = p.supplier;
    try {
      const contactId = await createContact({
        name: s.name,
        types: [],
        phone: s.phone,
        email: s.email,
        instagram: s.instagram,
        city: s.city,
        tags: [],
        notes: s.notes,
        rating: s.rating,
        photo_path: null,
        follower_count: null,
        venue_id: null,
        company: null,
      });
      await setSupplierContact(s.id, contactId);
      toast.success(`${s.name} agora também é contato`);
      await refresh();
    } catch (e) {
      toast.error(`Erro: ${String(e)}`);
    }
  }

  async function handleDelete(p: Person) {
    if (p.contact) {
      const ok = await confirmDialog({
        title: "Excluir",
        description: `Excluir o contato "${p.name}"? GIGs vinculadas perderão a referência ao promoter.${
          p.supplierId != null ? " O fornecedor espelho não será removido." : ""
        }`,
        confirmLabel: "Excluir",
        destructive: true,
      });
      if (!ok) return;
      await deleteContact(p.contact.id);
    } else if (p.supplier) {
      const ok = await confirmDialog({
        title: "Excluir",
        description: `Excluir o fornecedor "${p.name}"?`,
        confirmLabel: "Excluir",
        destructive: true,
      });
      if (!ok) return;
      await deleteSupplier(p.supplier.id);
    }
    toast.success("Excluído");
    await refresh();
  }

  /** Exclusão em lote: UMA confirmação, dizendo o que vai embora. */
  async function handleDeleteMany(rows: Person[]) {
    const contacts = rows.filter((p) => p.contact).length;
    const suppliers = rows.length - contacts;
    const ok = await confirmDialog({
      title: `Excluir ${rows.length} pessoas`,
      description:
        `Excluir ${rows.length} pessoas` +
        (contacts > 0 ? ` (${contacts} contato(s)` : "") +
        (suppliers > 0 ? `${contacts > 0 ? ", " : " ("}${suppliers} fornecedor(es)` : "") +
        (contacts > 0 || suppliers > 0 ? ")" : "") +
        "? GIGs vinculadas perderão a referência ao promoter. Não dá pra desfazer.",
      confirmLabel: `Excluir ${rows.length}`,
      destructive: true,
    });
    if (!ok) return;
    for (const p of rows) {
      if (p.contact) await deleteContact(p.contact.id);
      else if (p.supplier) await deleteSupplier(p.supplier.id);
    }
    toast.success(`${rows.length} excluídas`);
    await refresh();
  }

  async function setPriorityMany(rows: Person[], priority: ContactPriority | null) {
    const rating = priorityToRating(priority);
    for (const p of rows) {
      if (p.contact) await updateContact({ id: p.contact.id, rating });
      else if (p.supplier) await updateSupplier({ id: p.supplier.id, rating });
    }
    toast.success(
      priority ? `Prioridade ${priority} em ${rows.length}` : `Prioridade limpa em ${rows.length}`
    );
    await refresh();
  }

  async function addRoleMany(rows: Person[], role: ContactRelationshipType) {
    const targets = rows.filter((p) => p.contact);
    for (const p of targets) {
      const current = p.contact!.relationship_types;
      if (current.includes(role)) continue;
      await updateContact({ id: p.contact!.id, relationship_types: [...current, role] });
    }
    const skipped = rows.length - targets.length;
    toast.success(
      `Papel ${role} em ${targets.length}` +
        (skipped > 0 ? ` · ${skipped} fornecedor(es) puro(s) ignorado(s)` : "")
    );
    await refresh();
  }

  async function exportMany(rows: Person[]) {
    try {
      const path = await exportPeopleCsv(
        rows.map((p) => ({
          name: p.name,
          roles: p.roles,
          priority: p.priority,
          city: p.city,
          company: p.company,
          email: p.email,
          phone: p.phone,
          instagram: p.instagram,
          lastInteraction: p.lastInteraction,
        }))
      );
      if (path) toast.success(`Exportado: ${path}`);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    }
  }

  function startGigWithContact(contact: Contact) {
    setGigPromoter(contact);
    setContactDetailId(null);
    setGigFormOpen(true);
  }

  // ── Botão direito da linha/card: abrir, copiar, registrar ────────────────
  const igUrl = (handle: string) =>
    `https://instagram.com/${handle.replace(/^@/, "").trim()}`;

  function rowEntries(p: Person): ContextMenuEntry[] {
    const open: ContextMenuEntry[] = [];
    const wa = waLink(p.phone);
    if (wa)
      open.push({
        label: "WhatsApp",
        icon: MessageCircle,
        onSelect: () => void openShell(wa).catch(() => {}),
      });
    if (p.instagram)
      open.push({
        label: "Instagram",
        icon: Instagram,
        onSelect: () => void openShell(igUrl(p.instagram!)).catch(() => {}),
      });
    if (p.email)
      open.push({
        label: "Email",
        icon: Mail,
        onSelect: () => void openShell(`mailto:${p.email}`).catch(() => {}),
      });

    const copy: ContextMenuEntry[] = [];
    if (p.email)
      copy.push({ label: "Email", onSelect: () => void copyValue(p.email!, "Email") });
    if (p.phone)
      copy.push({ label: "Telefone", onSelect: () => void copyValue(p.phone!, "Telefone") });
    if (p.instagram)
      copy.push({
        label: "Instagram",
        onSelect: () => void copyValue(p.instagram!, "Instagram"),
      });
    copy.push({ label: "Nome", onSelect: () => void copyValue(p.name, "Nome") });

    const out: ContextMenuEntry[] = [];
    if (open.length > 0)
      out.push({ kind: "submenu", label: "Abrir", icon: ExternalLink, entries: open });
    out.push({ kind: "submenu", label: "Copiar", icon: Copy, entries: copy });
    if (p.contact)
      out.push({
        label: "Registrar contato hoje",
        icon: CalendarCheck,
        onSelect: () => void registerContact(p),
      });
    return out;
  }

  function manyEntries(rows: Person[]): ContextMenuEntry[] {
    return [
      {
        kind: "submenu",
        label: "Prioridade",
        icon: Star,
        entries: [
          ...CONTACT_PRIORITIES.map((pr) => ({
            label: pr,
            onSelect: () => void setPriorityMany(rows, pr),
          })),
          { kind: "separator" as const },
          { label: "Limpar", onSelect: () => void setPriorityMany(rows, null) },
        ],
      },
      {
        kind: "submenu",
        label: "Adicionar papel",
        icon: Users,
        entries: (["Contratante", "Parceiro", "Alvo", "Músico"] as ContactRelationshipType[]).map(
          (r) => ({
            label: r,
            icon: RELATIONSHIP_ICON[r],
            onSelect: () => void addRoleMany(rows, r),
          })
        ),
      },
      { label: `Exportar ${rows.length} em CSV`, onSelect: () => void exportMany(rows) },
    ];
  }

  // ── Menu de Filtros (campos em submenus) ─────────────────────────────────
  const filterMenu = useContextMenu();
  const filterAnchor = useRef<{ clientX: number; clientY: number } | null>(null);

  function persistFilters(next: Filters) {
    void persistDocSetting(ROLE_FILTER_KEY, JSON.stringify(next.roles));
    void persistDocSetting(PRIORITY_FILTER_KEY, JSON.stringify(next.priorities));
    void persistDocSetting(CITY_FILTER_KEY, JSON.stringify(next.cities));
  }

  /**
   * Aplica e REABRE o menu com as entradas recalculadas. As entradas são um
   * retrato do estado no instante do clique: sem reabrir, marcar um papel não
   * acenderia a marca até fechar e abrir de novo.
   */
  function applyFilters(next: Filters, reopen: boolean) {
    setFilters(next);
    persistFilters(next);
    if (reopen && filterAnchor.current) {
      filterMenu.open(
        { preventDefault: () => {}, ...filterAnchor.current },
        buildFilterEntries(next)
      );
    } else if (!reopen) {
      filterMenu.close();
    }
  }

  function changeGroupBy(next: PersonGroupBy) {
    setGroupBy(next);
    void persistDocSetting(GROUP_BY_KEY, next);
    filterMenu.close();
  }

  function toggle<T extends string>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  }

  function buildFilterEntries(f: Filters): ContextMenuEntry[] {
    const hint = (n: number) => (n > 0 ? `${n}` : undefined);
    return [
      {
        kind: "submenu",
        label: "Papéis",
        icon: Users,
        hint: hint(f.roles.length),
        entries: [
          ...RELATIONSHIP_TYPES.map((t) => ({
            label: t,
            icon: RELATIONSHIP_ICON[t],
            checked: f.roles.includes(t),
            closeOnSelect: false,
            onSelect: () => applyFilters({ ...f, roles: toggle(f.roles, t) }, true),
          })),
          { kind: "separator" as const },
          {
            label: "Limpar papéis",
            disabled: f.roles.length === 0,
            closeOnSelect: false,
            onSelect: () => applyFilters({ ...f, roles: [] }, true),
          },
        ],
      },
      {
        kind: "submenu",
        label: "Prioridade",
        icon: Star,
        hint: hint(f.priorities.length),
        entries: [
          ...CONTACT_PRIORITIES.map((pr) => ({
            label: pr,
            checked: f.priorities.includes(pr),
            closeOnSelect: false,
            onSelect: () => applyFilters({ ...f, priorities: toggle(f.priorities, pr) }, true),
          })),
          { kind: "separator" as const },
          {
            label: "Limpar prioridade",
            disabled: f.priorities.length === 0,
            closeOnSelect: false,
            onSelect: () => applyFilters({ ...f, priorities: [] }, true),
          },
        ],
      },
      {
        kind: "submenu",
        label: "Cidade",
        icon: MapPin,
        hint: hint(f.cities.length),
        entries:
          cities.length === 0
            ? [{ label: "Nenhuma cidade cadastrada", disabled: true, onSelect: () => {} }]
            : [
                ...cities.map((c) => ({
                  label: c,
                  checked: f.cities.includes(c),
                  closeOnSelect: false,
                  onSelect: () => applyFilters({ ...f, cities: toggle(f.cities, c) }, true),
                })),
                { kind: "separator" as const },
                {
                  label: "Limpar cidades",
                  disabled: f.cities.length === 0,
                  closeOnSelect: false,
                  onSelect: () => applyFilters({ ...f, cities: [] }, true),
                },
              ],
      },
      { kind: "separator" },
      {
        kind: "submenu",
        label: "Agrupar por",
        icon: LayoutGrid,
        hint: groupBy === "none" ? undefined : PERSON_GROUP_LABEL[groupBy],
        entries: PERSON_GROUP_BY.map((g) => ({
          label: PERSON_GROUP_LABEL[g],
          checked: groupBy === g,
          onSelect: () => changeGroupBy(g),
        })),
      },
      { kind: "separator" },
      {
        label: "Limpar filtros",
        disabled: f.roles.length + f.priorities.length + f.cities.length === 0,
        onSelect: () => applyFilters({ roles: [], priorities: [], cities: [] }, false),
      },
    ];
  }

  function openFilterMenu(e: { preventDefault: () => void; clientX: number; clientY: number }) {
    filterAnchor.current = { clientX: e.clientX, clientY: e.clientY };
    filterMenu.open(e, buildFilterEntries(filters));
  }

  return (
    <div className="space-y-4">
      <ModuleToolbar
        primaryAction={{ label: "Nova pessoa", icon: Plus, onClick: newContact }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Buscar nome, @, email, telefone…",
        }}
        leftControls={
          <div className="flex flex-wrap items-center gap-2">
            {view === "list" && <ListDensityToggle value={density} onChange={setDensity} />}
            <ViewToggle
              options={[
                { value: "cards", label: "Cards", icon: LayoutGrid },
                { value: "list", label: "Lista", icon: List },
              ]}
              value={view}
              onChange={setView}
            />
          </div>
        }
        resultCount={filtered.length}
        resultLabel="pessoas"
        filtersActiveCount={activeFilterCount}
        filtersMenu={openFilterMenu}
      />

      {loading ? (
        <SkeletonList />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title={persons.length === 0 ? "Nenhuma pessoa ainda." : "Nenhuma pessoa encontrada."}
          action={
            <Button size="sm" onClick={newContact}>
              <Plus className="h-4 w-4" /> Nova pessoa
            </Button>
          }
        />
      ) : view === "cards" ? (
        <PersonCards
          persons={filtered}
          groupBy={groupBy}
          onOpenDetail={openPerson}
          onEdit={editPerson}
          onDelete={(p) => void handleDelete(p)}
          onMakeContact={(p) => void makeContact(p)}
          onReorder={handleReorder}
          rowEntries={rowEntries}
        />
      ) : (
        <PersonTable
          persons={filtered}
          density={density}
          groupBy={groupBy}
          onOpenDetail={openPerson}
          onEdit={editPerson}
          onDelete={(p) => void handleDelete(p)}
          onDeleteMany={(rows) => void handleDeleteMany(rows)}
          onMakeContact={(p) => void makeContact(p)}
          onInlineSave={inlineSave}
          onSetRoles={setRoles}
          onReorder={handleReorder}
          rowEntries={rowEntries}
          manyEntries={manyEntries}
        />
      )}

      {filterMenu.element}

      <ContactForm
        open={contactFormOpen}
        onOpenChange={setContactFormOpen}
        contact={editingContact}
        onSaved={() => void refresh()}
      />
      <SupplierForm
        open={supplierFormOpen}
        onOpenChange={setSupplierFormOpen}
        supplier={editingSupplier}
        onSaved={() => void refresh()}
      />

      <ContactDetail
        open={contactDetailId != null}
        onOpenChange={(v) => {
          if (!v) {
            setContactDetailId(null);
            void refresh();
          }
        }}
        contactId={contactDetailId}
        onCreateGig={startGigWithContact}
      />
      <SupplierDetail
        open={supplierDetailId != null}
        onOpenChange={(v) => !v && setSupplierDetailId(null)}
        supplierId={supplierDetailId}
        onEdit={(s) => {
          setSupplierDetailId(null);
          setEditingSupplier(s);
          setSupplierFormOpen(true);
        }}
      />

      <GigForm
        open={gigFormOpen}
        onOpenChange={setGigFormOpen}
        gig={null}
        prefillPromoter={gigPromoter}
        onSaved={() => {
          setGigPromoter(null);
          toast.success("GIG criada: confira na aba GIGs");
        }}
      />
    </div>
  );
}
