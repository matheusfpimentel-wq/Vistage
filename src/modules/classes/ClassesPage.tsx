import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  FileDown,
  GraduationCap,
  Package as PackageIcon,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { SkeletonList } from "@/components/shared/Skeleton";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { toast } from "@/components/ui/toaster";
import { exportSyllabusPdf } from "./syllabusPdf";
import { StudentForm } from "./forms/StudentForm";
import { PackageForm } from "./forms/PackageForm";
import { ClassForm } from "./forms/ClassForm";
import { StudentDetail } from "./forms/StudentDetail";
import { PendingTasksBadge } from "@/modules/tasks/components/PendingTasksBadge";
import { PendingTasksProvider } from "@/modules/tasks/components/PendingTasksContext";
import {
  deleteClass,
  deletePackage,
  deleteStudent,
  getClass,
  getStudent,
  listClasses,
  listPackages,
  listStudents,
  recalcPackageUsage,
  type ClassFilters,
  type ClassWithStudent,
} from "./api";
import {
  CLASS_STATUSES,
  classStatusVariant,
  type ClassPackage,
  type ClassSession,
  type ClassStatus,
  type Student,
} from "./types";
import { EMPTY_VALUE, formatCurrency, formatDate } from "@/lib/format";
import { useNewItemShortcut } from "@/lib/shortcuts";
import { SortableHeader, useTableSort } from "@/lib/useTableSort";
import { ModuleToolbar } from "@/components/shared/ModuleToolbar";
import { useModuleView } from "@/lib/moduleView";

type StatusFilter = ClassStatus | "Todas";

export function ClassesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  // Data vinda do calendário (?data=AAAA-MM-DD): pré-preenche o formulário
  // de criação. Fica em estado porque o parâmetro é limpo logo em seguida.
  const [newDate, setNewDate] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassWithStudent[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [packages, setPackages] = useState<ClassPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<{
    status: StatusFilter;
    studentId: number | "all";
    search: string;
  }>({ status: "Todas", studentId: "all", search: "" });

  const [classFormOpen, setClassFormOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassSession | null>(null);

  const [studentFormOpen, setStudentFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);

  const [pkgFormOpen, setPkgFormOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<ClassPackage | null>(null);

  const queryFilters: ClassFilters = useMemo(
    () => ({
      status: filters.status,
      studentId:
        filters.studentId === "all" ? undefined : (filters.studentId as number),
    }),
    [filters]
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [cls, sts, pkgs] = await Promise.all([
        listClasses(queryFilters),
        listStudents(),
        listPackages(),
      ]);
      const filtered =
        filters.search.trim().length > 0
          ? cls.filter((c) =>
              (c.student_name + " " + (c.title ?? "") + " " + (c.subject ?? ""))
                .toLowerCase()
                .includes(filters.search.toLowerCase())
            )
          : cls;
      // sort is applied in the render via sortedClasses memo
      setClasses(filtered);
      setStudents(sts);
      setPackages(pkgs);
    } finally {
      setLoading(false);
    }
  }, [queryFilters, filters.search]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    // ?new=1 (alerta "Nenhuma aula à frente") → abre form de nova aula em branco.
    if (searchParams.get("new")) {
      setNewDate(searchParams.get("data"));
      setEditingClass(null);
      setClassFormOpen(true);
      setSearchParams({}, { replace: true });
      return;
    }
    // ?aula=<id> abre a AULA; ?open=<id> abre o ALUNO. Dois parâmetros porque
    // a página hospeda as duas entidades e um "open" só seria ambíguo.
    const aulaId = searchParams.get("aula");
    if (aulaId) {
      void getClass(Number(aulaId)).then((c) => {
        if (c) {
          setEditingClass(c);
          setClassFormOpen(true);
        }
      });
      setSearchParams({}, { replace: true });
      return;
    }
    const openId = searchParams.get("open");
    if (!openId) return;
    const id = Number(openId);
    void getStudent(id).then((student) => {
      if (student) {
        setDetailId(student.id);
        setDetailOpen(true);
      }
    });
    setSearchParams({}, { replace: true });
    // Observa searchParams, não só a montagem: chegar de /aulas já aberto (busca
    // global, card de mapa) também tem que abrir o registro.
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+N na aba de aulas cria aula nova
  useNewItemShortcut(() => {
    setEditingClass(null);
    setClassFormOpen(true);
  });

  async function handleDeleteClass(c: ClassWithStudent) {
    if (!(await confirmDialog({ title: "Excluir", description: "Excluir esta aula?", confirmLabel: "Excluir", destructive: true }))) return;
    const pkgId = c.student_package_id;
    await deleteClass(c.id);
    if (pkgId) await recalcPackageUsage(pkgId);
    toast.success("Aula excluída");
    await refresh();
  }

  async function handleDeleteStudent(s: Student) {
    if (
      !(await confirmDialog({ title: "Excluir", description: `Excluir "${s.name}"? Aulas e pacotes vinculados serão removidos.`, confirmLabel: "Excluir", destructive: true }))
    )
      return;
    await deleteStudent(s.id);
    toast.success("Aluno excluído");
    await refresh();
  }

  async function handleExportSyllabus(p: ClassPackage) {
    try {
      await exportSyllabusPdf(p);
      toast.success("Ementa exportada em PDF");
    } catch {
      toast.error("Não foi possível exportar a ementa");
    }
  }

  async function handleDeletePackage(p: ClassPackage) {
    if (!(await confirmDialog({ title: "Excluir", description: `Excluir o template "${p.name}"?`, confirmLabel: "Excluir", destructive: true }))) return;
    await deletePackage(p.id);
    toast.success("Pacote excluído");
    await refresh();
  }

  const { sorted: sortedClasses, sortKey: classSortKey, sortDir: classSortDir, handleSort: toggleClassSort } = useTableSort(classes);

  // Número sequencial por aluno (ordem cronológica data+id)
  const classNumbers = useMemo(() => {
    const byStudent: Record<number, { id: number; date: string }[]> = {};
    for (const c of classes) {
      if (!byStudent[c.student_id]) byStudent[c.student_id] = [];
      byStudent[c.student_id].push({ id: c.id, date: c.date });
    }
    for (const arr of Object.values(byStudent)) {
      arr.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    }
    const nums: Record<number, number> = {};
    for (const arr of Object.values(byStudent)) {
      arr.forEach((item, idx) => { nums[item.id] = idx + 1; });
    }
    return nums;
  }, [classes]);

  const [view, setView] = useModuleView<"classes" | "students" | "packages">("classes", "classes");

  return (
    <PendingTasksProvider entityType="student">
    <div className="space-y-4">
      <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}>
        <TabsList>
          <TabsTrigger value="classes">Aulas</TabsTrigger>
          <TabsTrigger value="students">Alunos</TabsTrigger>
          <TabsTrigger value="packages">Pacotes</TabsTrigger>
        </TabsList>

        {/* ====================== AULAS ====================== */}
        <TabsContent value="classes" className="space-y-4">
          <ModuleToolbar
            primaryAction={{
              label: "Nova aula",
              icon: Plus,
              onClick: () => { setEditingClass(null); setClassFormOpen(true); },
            }}
            secondaryActions={[
              { label: "Novo aluno", icon: Plus, onClick: () => { setEditingStudent(null); setStudentFormOpen(true); } },
              { label: "Novo pacote", icon: Plus, onClick: () => { setEditingPkg(null); setPkgFormOpen(true); } },
            ]}
            search={{
              value: filters.search,
              onChange: (v) => setFilters((f) => ({ ...f, search: v })),
              placeholder: "Buscar aluno ou matéria…",
            }}
            filtersActiveCount={
              (filters.studentId !== "all" ? 1 : 0) + (filters.status !== "Todas" ? 1 : 0)
            }
            filters={
              <>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Aluno</label>
                  <Select
                    value={filters.studentId.toString()}
                    onValueChange={(v) => setFilters((f) => ({ ...f, studentId: v === "all" ? "all" : Number(v) }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos os alunos</SelectItem>
                      {students.map((s) => (
                        <SelectItem key={s.id} value={s.id.toString()}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Status</label>
                  <Select
                    value={filters.status}
                    onValueChange={(v) => setFilters((f) => ({ ...f, status: v as StatusFilter }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Todas">Todos os status</SelectItem>
                      {CLASS_STATUSES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            }
          />

          {loading ? (
            <SkeletonList />
          ) : classes.length === 0 ? (
            <EmptyState
              icon={GraduationCap}
              title={students.length === 0 ? "Nenhuma aula ainda." : "Nenhuma aula encontrada."}
              description={students.length === 0 ? "Cadastre um aluno na aba ao lado e depois agende a primeira aula." : undefined}
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="w-8 px-3 py-2 text-left text-muted-foreground">#</th>
                    <SortableHeader<ClassWithStudent> col="date" label="Data" sortKey={classSortKey} sortDir={classSortDir} onSort={toggleClassSort} className="px-3 py-2 text-left" />
                    <SortableHeader<ClassWithStudent> col="student_name" label="Aluno" sortKey={classSortKey} sortDir={classSortDir} onSort={toggleClassSort} className="px-3 py-2 text-left" />
                    <SortableHeader<ClassWithStudent> col="title" label="Título" sortKey={classSortKey} sortDir={classSortDir} onSort={toggleClassSort} className="px-3 py-2 text-left" />
                    <SortableHeader<ClassWithStudent> col="status" label="Status" sortKey={classSortKey} sortDir={classSortDir} onSort={toggleClassSort} className="px-3 py-2 text-left" />
                    <th className="px-3 py-2 text-left">Modalidade</th>
                    <SortableHeader<ClassWithStudent> col="amount" label="Valor" sortKey={classSortKey} sortDir={classSortDir} onSort={toggleClassSort} className="px-3 py-2 text-right" />
                    <th className="px-3 py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedClasses.map((c) => (
                    <tr
                      key={c.id}
                      className="cursor-pointer border-t transition-colors hover:bg-muted/40"
                      onClick={() => {
                        setEditingClass(c);
                        setClassFormOpen(true);
                      }}
                      title="Clique pra editar"
                    >
                      <td className="px-3 py-2 tabular-nums text-xs text-muted-foreground">
                        {classNumbers[c.id] ?? EMPTY_VALUE}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatDate(c.date)}
                        {c.start_time && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            · {c.start_time}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-medium">{c.student_name}</td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{c.title ?? c.subject ?? EMPTY_VALUE}</div>
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={classStatusVariant(c.status)}>
                          {c.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="outline">
                          {c.student_package_id ? "Pacote" : "Avulsa"}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(c.amount)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => {
                              setEditingClass(c);
                              setClassFormOpen(true);
                            }}
                            aria-label="Editar"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleDeleteClass(c)}
                            aria-label="Excluir"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        {/* ====================== ALUNOS ====================== */}
        <TabsContent value="students" className="space-y-4">
          <ModuleToolbar
            primaryAction={{
              label: "Novo aluno",
              icon: Plus,
              onClick: () => { setEditingStudent(null); setStudentFormOpen(true); },
            }}
          />
          {loading ? (
            <SkeletonList />
          ) : students.length === 0 ? (
            <EmptyState
              icon={GraduationCap}
              title="Nenhum aluno ainda."
              action={
                <Button size="sm" onClick={() => { setEditingStudent(null); setStudentFormOpen(true); }}>
                  <Plus className="h-4 w-4" /> Novo aluno
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Nome</th>
                    <th className="px-3 py-2 text-left">Captação</th>
                    <th className="px-3 py-2 text-left">Cidade</th>
                    <th className="px-3 py-2 text-left">Contato</th>
                    <th className="px-3 py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr
                      key={s.id}
                      className="cursor-pointer border-t transition-colors hover:bg-muted/40"
                      onClick={() => {
                        setDetailId(s.id);
                        setDetailOpen(true);
                      }}
                    >
                      <td className="px-3 py-2 font-medium">
                        <div className="flex items-center gap-2">
                          {s.name}
                          <PendingTasksBadge entityType="student" entityId={s.id} />
                        </div>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {s.acquisition ?? EMPTY_VALUE}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {s.city ?? EMPTY_VALUE}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {s.instagram ?? s.email ?? s.phone ?? EMPTY_VALUE}
                      </td>
                      <td
                        className="px-3 py-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => {
                              setEditingStudent(s);
                              setStudentFormOpen(true);
                            }}
                            aria-label="Editar"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleDeleteStudent(s)}
                            aria-label="Excluir"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        {/* ====================== PACOTES (templates) ====================== */}
        <TabsContent value="packages" className="space-y-4">
          <ModuleToolbar
            primaryAction={{
              label: "Novo pacote",
              icon: Plus,
              onClick: () => { setEditingPkg(null); setPkgFormOpen(true); },
            }}
          />

          {packages.length === 0 ? (
            <div className="rounded-md border border-dashed p-12 text-center text-sm text-muted-foreground">
              <PackageIcon className="mx-auto mb-2 h-8 w-8 opacity-50" />
              Nenhum pacote-template cadastrado.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {packages.map((p) => (
                <Card key={p.id} className={p.active === 0 ? "opacity-60" : ""}>
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between">
                      <div>
                        <CardTitle className="text-base">{p.name}</CardTitle>
                        <CardDescription>
                          {p.total_hours != null ? fmtItemLoad(p.total_hours) : EMPTY_VALUE}
                          {p.price ? ` · ${formatCurrency(p.price)}` : ""}
                        </CardDescription>
                      </div>
                      {p.active === 0 && (
                        <Badge variant="secondary">inativo</Badge>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {p.description && (
                      <p className="text-muted-foreground whitespace-pre-wrap">
                        {p.description}
                      </p>
                    )}
                    {p.syllabus_items.length > 0 && (
                      <div className="rounded-md border bg-muted/30 p-2">
                        <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Ementa
                        </div>
                        <ul className="space-y-0.5 text-xs">
                          {p.syllabus_items.map((it, i) => (
                            <li key={i} className="text-muted-foreground">
                              {it.hours != null ? `${fmtItemLoad(it.hours)} · ` : ""}
                              {it.title || "(sem título)"}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="flex justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => void handleExportSyllabus(p)}
                        aria-label="Exportar ementa em PDF"
                        title="Exportar ementa em PDF"
                      >
                        <FileDown className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          setEditingPkg(p);
                          setPkgFormOpen(true);
                        }}
                        aria-label="Editar"
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDeletePackage(p)}
                        aria-label="Excluir"
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ClassForm
        open={classFormOpen}
        onOpenChange={setClassFormOpen}
        session={editingClass}
        defaultDate={newDate}
        onSaved={refresh}
      />
      <StudentForm
        open={studentFormOpen}
        onOpenChange={setStudentFormOpen}
        student={editingStudent}
        onSaved={() => void refresh()}
      />
      <PackageForm
        open={pkgFormOpen}
        onOpenChange={setPkgFormOpen}
        pkg={editingPkg}
        onSaved={refresh}
      />
      <StudentDetail
        open={detailOpen}
        onOpenChange={setDetailOpen}
        studentId={detailId}
        onEdit={(s) => {
          setDetailOpen(false);
          setEditingStudent(s);
          setStudentFormOpen(true);
        }}
      />
    </div>
    </PendingTasksProvider>
  );
}

/** Formata a carga de um item da ementa (horas decimais) como "Xh Ymin" / "Ymin". */
function fmtItemLoad(hours: number): string {
  const totalMin = Math.round(hours * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}min`;
}

