import { Suspense, useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight, ChevronUp, Loader2, PanelLeftOpen, Plus, Search, Settings, Zap } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { SidebarRail } from "./SidebarRail";
import { MobileTabBar } from "./MobileTabBar";
import { FileMenu } from "./FileMenu";
import { useDocumentStore } from "@/lib/document";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { NotificationBell } from "@/components/shared/NotificationBell";
import { Toaster } from "@/components/ui/toaster";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { WorkSessionWidget } from "@/modules/foco/WorkSessionWidget";
import { SettingsPage } from "@/modules/settings/SettingsPage";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { requestNewItemAt, triggerNewItem, triggerQuickCapture, useShortcutsConfig } from "@/lib/shortcuts";
import { useThemeStore } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useContextMenu } from "@/components/ui/context-menu";
import { toast } from "@/components/ui/toaster";
import { DEFAULT_NAV } from "@/lib/nav";
import { addLinkToDashboard } from "@/modules/dashboard/layout";

const CREATE_ITEMS = [
  { label: "Nova GIG", to: "/gigs" },
  { label: "Nova Música", to: "/musica" },
  { label: "Nova Festa", to: "/festas" },
  { label: "Nova Aula", to: "/aulas" },
  { label: "Novo Conteúdo", to: "/conteudo" },
  { label: "Nova Ideia", to: "/ideias" },
  { label: "Nova Reunião", to: "/reunioes" },
  { label: "Nova Tarefa", to: "/tarefas" },
] as const;

export function AppLayout() {
  const location = useLocation();

  // Botão direito em qualquer vão da página: oferece fixar um link pra ela no
  // Dashboard. Só no VÃO — tabela, linha, card e menu já chamaram
  // preventDefault antes de o evento subir até aqui, então `defaultPrevented`
  // é o que separa "cliquei em algo" de "cliquei na página".
  const pageMenu = useContextMenu();
  function openPageMenu(e: React.MouseEvent) {
    if (e.defaultPrevented) return;
    const path = location.pathname;
    if (path === "/") return; // o próprio Dashboard tem o menu dele
    const item = DEFAULT_NAV.find((i) => i.to === path);
    if (!item) return; // rota interna sem entrada de menu (detalhe, wizard…)
    pageMenu.open(e, [
      {
        label: "Adicionar link na página inicial",
        icon: Plus,
        onSelect: () => {
          const r = addLinkToDashboard(item.to, item.label);
          toast.success(
            r === "added"
              ? `"${item.label}" fixado no Dashboard`
              : `"${item.label}" já estava no Dashboard`
          );
        },
      },
    ]);
  }
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const createRef = useRef<HTMLDivElement>(null);
  // Atalho de busca personalizável — reflete a tecla escolhida em Configurações
  // (antes ficava fixo em "Ctrl K" mesmo após o usuário trocar).
  const shortcuts = useShortcutsConfig();
  const sidebarLayout = useThemeStore((s) => s.sidebarLayout);
  const setSidebarLayout = useThemeStore((s) => s.setSidebarLayout);
  const sidebarRestore = useThemeStore((s) => s.sidebarRestore);
  const restoreSidebar = useThemeStore((s) => s.restoreSidebar);
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);

  // Fecha o drawer mobile sempre que a rota muda.
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  // Ctrl/Cmd+S salva o documento .vistage atual (estilo Office).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void useDocumentStore.getState().save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Fecha dropdown "+" ao clicar fora
  useEffect(() => {
    if (!createOpen) return;
    function onOutside(e: MouseEvent) {
      if (createRef.current && !createRef.current.contains(e.target as Node)) {
        setCreateOpen(false);
      }
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [createOpen]);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      {/* Menu lateral — só no desktop, e só nos modos de coluna. z-30 +
          overflow visível: ao magnificar, os tiles do rail sobrepõem a área do
          módulo. Nos modos "bottom" e "hidden" esta coluna não existe; o
          celular não é afetado (tem a MobileTabBar e o drawer). */}
      {(sidebarLayout === "classic" || sidebarLayout === "rail") && (
        <div className="relative z-30 hidden md:block">
          {sidebarLayout === "rail" ? (
            <SidebarRail />
          ) : (
            <Sidebar onCollapse={() => setSidebarLayout("hidden")} />
          )}
        </div>
      )}

      {/* Drawer mobile — overlay + sidebar deslizante */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden
          />
          <div className="absolute left-0 top-0 h-full">
            <Sidebar onNavigate={() => setMobileNavOpen(false)} />
          </div>
        </div>
      )}

      <div className="relative flex flex-1 flex-col overflow-hidden">
        <header className="relative z-20 flex h-16 items-center justify-between border-b px-4 sm:px-6">
          {/* LEFT */}
          <div className="flex items-center gap-2">
            {/* Hamburguer — só no mobile */}
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground md:hidden"
              aria-label="Abrir menu"
            >
              <PanelLeftOpen className="h-5 w-5" />
            </button>
            {/* Captura rápida — botão flutuante no header (mobile). */}
            <button
              type="button"
              onClick={() => triggerQuickCapture()}
              className="flex h-11 w-11 items-center justify-center rounded-md text-primary transition hover:bg-accent md:hidden"
              aria-label="Captura rápida"
              title="Captura rápida"
            >
              <Zap className="h-5 w-5" />
            </button>
            {/* FileMenu */}
            <div className="hidden md:block">
              <FileMenu />
            </div>
          </div>

          {/* RIGHT */}
          <div className="flex items-center gap-2">
            {/* "+" criar — logo antes da sessão */}
            <div className="relative" ref={createRef}>
              <button
                type="button"
                onClick={() => setCreateOpen((o) => !o)}
                className="flex items-center gap-1 rounded-md border bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
                aria-label="Criar novo"
                aria-expanded={createOpen}
              >
                <Plus className="h-3.5 w-3.5" />
                <ChevronDown className={cn("h-3 w-3 transition-transform", createOpen && "rotate-180")} />
              </button>
              {createOpen && (
                <div className="absolute right-0 top-full z-50 mt-1 w-44 rounded-md border bg-popover shadow-md">
                  {CREATE_ITEMS.map(({ label, to }) => (
                    <button
                      key={to}
                      type="button"
                      className="flex w-full items-center px-3 py-2 text-sm text-popover-foreground transition hover:bg-accent hover:text-accent-foreground"
                      onClick={() => {
                        setCreateOpen(false);
                        if (location.pathname === to) {
                          triggerNewItem();
                        } else {
                          requestNewItemAt(to);
                          void navigate(to);
                        }
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <WorkSessionWidget />
            {/* Search */}
            <button
              type="button"
              onClick={() => {
                const ev = new KeyboardEvent("keydown", {
                  key: shortcuts.search,
                  ctrlKey: !isMac,
                  metaKey: isMac,
                  bubbles: true,
                });
                window.dispatchEvent(ev);
              }}
              className="hidden sm:inline-flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground transition hover:bg-accent"
              aria-label="Abrir busca global"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Buscar…</span>
              <kbd className="ml-2 rounded border bg-background px-1.5 py-0.5 text-[10px]">
                {isMac ? "⌘" : "Ctrl"} {shortcuts.search.toUpperCase()}
              </kbd>
            </button>
            {/* Notificações */}
            <NotificationBell />
            {/* Settings button */}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex h-8 w-8 items-center justify-center rounded-md transition hover:bg-accent"
              aria-label="Configurações"
              title="Configurações"
            >
              <Settings className="h-4 w-4" />
            </button>
            <ThemeToggle />
          </div>
        </header>
        {/* pb-20 no mobile reserva espaço para a barra inferior fixa. No modo
            dock, o mesmo no desktop: o dock FLUTUA sobre o conteúdo, então sem
            essa reserva o último item da página ficaria permanentemente
            embaixo dele, sem jeito de alcançar. */}
        <main
          onContextMenu={openPageMenu}
          className={cn(
            "flex-1 overflow-auto p-3 pb-20 sm:p-6",
            sidebarLayout === "bottom" ? "md:pb-28" : "md:pb-6"
          )}
        >
          <ErrorBoundary resetKey={location.pathname}>
            {/* Suspense AQUI dentro (e não em volta de todo o app): ao abrir um
                módulo pela 1ª vez na sessão, só a área de conteúdo mostra o
                spinner — a sidebar e o cabeçalho continuam montados, sem o
                "pisca a janela em branco" de quando o boundary englobava tudo. */}
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
        {/* Dock no rodapé — o mesmo rail, deitado, FLUTUANDO sobre o conteúdo
            (absolute, não mais um irmão que empurra o <main>). O preço é o
            conteúdo embaixo dele, pago pelo `md:pb-28` acima.
            SEM faixa: nada de fundo, borda ou desfoque aqui. Cada tile já tem o
            próprio vidro, e a faixa por trás virava uma barra clara atravessando
            a tela inteira — o que se queria era só os botões no rodapé.
            `pointer-events-none` na moldura porque ela cobre a largura toda: com
            fundo nenhum, uma faixa invisível ainda roubaria o clique do que está
            embaixo. Quem recebe clique é o tile (`pointer-events-auto` no
            SidebarRail). */}
        {sidebarLayout === "bottom" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 hidden md:block">
            <SidebarRail orientation="horizontal" />
          </div>
        )}
        <MobileTabBar />

        {/* Menu oculto: o único caminho de volta. Fica NA BORDA DE ONDE O MENU
            VAI ABRIR — embaixo se o seu modo é o dock, à esquerda se é coluna —
            e a seta aponta pro sentido da abertura, pra o botão dizer sozinho o
            que vai acontecer. Reabre no SEU modo, não no clássico. */}
        {sidebarLayout === "hidden" && (
          <button
            type="button"
            onClick={restoreSidebar}
            className={cn(
              "absolute z-40 hidden h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-background/70 text-muted-foreground shadow-md backdrop-blur-md transition hover:scale-110 hover:text-foreground md:flex",
              sidebarRestore === "bottom"
                ? "bottom-3 left-1/2 -translate-x-1/2"
                : "left-3 top-1/2 -translate-y-1/2"
            )}
            aria-label="Mostrar menu"
            title="Mostrar menu"
          >
            {sidebarRestore === "bottom" ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
        )}
      </div>
      {pageMenu.element}
      <Toaster />

      {/* Settings modal overlay */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Configurações</DialogTitle>
          </DialogHeader>
          <SettingsPage />
        </DialogContent>
      </Dialog>
    </div>
  );
}
