import { useEffect, useState } from "react";
import { AlertTriangle, Check, ExternalLink, Loader2, Pencil, RefreshCw, Unplug } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InfoHint } from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/toaster";
import { formatDate } from "@/lib/format";
import { ConnectedBadge, IntegrationActions } from "@/components/shared/IntegrationCard";
import { open as openShell } from "@tauri-apps/plugin-shell";
import { confirmDialog } from "@/components/ui/confirm";
import {
  clearNotionConfig,
  createIdeasDatabase,
  forgetPreviousDatabase,
  listPreviousDatabases,
  notionDatabasesStatus,
  getNotesNotionConfig,
  getNotionConfig,
  getNotionPageTitle,
  listNotionPages,
  notionErrorMessage,
  repointNotionParent,
  saveNotionToken,
  syncNotesNotion,
  syncNotion,
  validateNotionToken,
  type NotionPreviousDatabase,
  type NotionSyncResult,
} from "@/lib/notion";

/** Integração Notion (1 via): empurra as ideias pra um database criado lá. */
export function NotionSettings() {
  const [token, setToken] = useState("");
  const [savedToken, setSavedToken] = useState<string | null>(null);
  const [databaseId, setDatabaseId] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [pages, setPages] = useState<{ id: string; title: string }[]>([]);
  const [parentPage, setParentPage] = useState("");
  const [parentPageId, setParentPageId] = useState<string | null>(null);
  const [parentTitle, setParentTitle] = useState<string | null>(null);
  const [changingPage, setChangingPage] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  /** Motivos das falhas da última sync, agrupados: [motivo, quantas]. */
  const [failures, setFailures] = useState<[string, number][]>([]);
  // Notas (database própria, separada das ideias)
  const [notesLastSync, setNotesLastSync] = useState<string | null>(null);
  /** Databases que a auto-recuperação já descartou — onde as páginas antigas ficaram. */
  const [previous, setPrevious] = useState<NotionPreviousDatabase[]>([]);

  async function refresh() {
    const c = await getNotionConfig();
    setSavedToken(c.token);
    setDatabaseId(c.databaseId);
    setLastSync(c.lastSync);
    setParentPageId(c.parentPageId);
    const nc = await getNotesNotionConfig();
    setNotesLastSync(nc.lastSync);
    setPrevious(await listPreviousDatabases());
    if (c.token && c.parentPageId && c.databaseId) {
      void getNotionPageTitle(c.token, c.parentPageId).then(setParentTitle).catch(() => {});
    }
    if (c.token && !c.databaseId) {
      try {
        setPages(await listNotionPages(c.token));
      } catch {
        /* falha ao listar — usuário pode recarregar */
      }
    }
  }

  /** Carrega/recarrega a lista de páginas (pra escolher onde sincronizar). */
  async function loadPages() {
    if (!savedToken) return;
    try {
      setPages(await listNotionPages(savedToken));
    } catch {
      /* falha ao listar */
    }
  }
  useEffect(() => {
    void refresh();
  }, []);

  async function handleConnect() {
    if (!token.trim()) return;
    setConnecting(true);
    try {
      await validateNotionToken(token.trim());
      await saveNotionToken(token.trim());
      setToken("");
      toast.success("Notion conectado");
      await refresh();
    } catch (e) {
      toast.error(`Token inválido: ${String(e)}`);
    } finally {
      setConnecting(false);
    }
  }

  /** Um único botão sincroniza TUDO: ideias + notas (cria a base de notas se faltar). */
  async function handleSyncAll() {
    // Pergunta ANTES de recriar, não depois. Recriar conserta a sync, mas é
    // uma troca de endereço: as páginas que já estavam no Notion ficam no
    // database velho (lixeira, 30 dias) e as novas nascem vazias do que você
    // tenha escrito POR LÁ — o Vistage só empurra, nunca lê de volta.
    try {
      const st = await notionDatabasesStatus();
      const gone = [
        st.ideas === "gone" ? "Ideias" : null,
        st.notes === "gone" ? "Notas" : null,
      ].filter((x): x is string => x !== null);
      if (gone.length > 0) {
        const ok = await confirmDialog({
          title: `Recriar o database de ${gone.join(" e ")}?`,
          description:
            `O database de ${gone.join(" e ")} sumiu do Notion. Posso criar outro e mandar tudo de novo — ` +
            "o que está no Vistage volta inteiro. O que NÃO volta é o que você escreveu direto no Notion: " +
            "isso ficou no database antigo, que vai pra lixeira de lá e some em 30 dias. Guardo o link dele aqui " +
            "pra você conferir antes.",
          confirmLabel: "Recriar e sincronizar",
        });
        if (!ok) return;
      }
    } catch {
      /* não deu pra checar (rede/token): segue o fluxo normal, que já se vira */
    }
    setSyncing(true);
    try {
      const ideas = await syncNotion();
      let notes: NotionSyncResult = {
        created: 0,
        updated: 0,
        failed: 0,
        failures: [],
        recreated: false,
      };
      try {
        notes = await syncNotesNotion();
      } catch {
        /* sem notas configuradas — ok */
      }
      const created = ideas.created + notes.created;
      const updated = ideas.updated + notes.updated;
      const failed = ideas.failed + notes.failed;
      // AGRUPADO por motivo: 11 falhas costumam ser 11 vezes o mesmo problema,
      // e 11 linhas iguais escondem a resposta em vez de mostrar.
      const byReason = new Map<string, number>();
      for (const f of [...ideas.failures, ...notes.failures]) {
        byReason.set(f.reason, (byReason.get(f.reason) ?? 0) + 1);
      }
      setFailures([...byReason.entries()].sort((a, b) => b[1] - a[1]));
      // Avisa quando um database teve que ser recriado: o conserto é automático,
      // mas as páginas antigas ficaram no Notion e some o histórico de lá.
      const rebuilt = [ideas.recreated ? "Ideias" : null, notes.recreated ? "Notas" : null].filter(
        (x): x is string => x !== null
      );
      toast.success(
        `Notion sincronizado: ${created} criada(s), ${updated} atualizada(s)` +
          (failed ? `, ${failed} falha(s)` : "") +
          (rebuilt.length ? ` · database de ${rebuilt.join(" e ")} recriado` : "")
      );
      await refresh();
    } catch (e) {
      // notionErrorMessage: a frase do Notion (ou a de "conecte a integração a
      // uma página"), não "Error: Notion API 404: {json}".
      toast.error(`Erro ao sincronizar: ${notionErrorMessage(e)}`);
    } finally {
      setSyncing(false);
    }
  }

  async function handleCreateDb() {
    if (!savedToken) return;
    setCreating(true);
    try {
      // parentPage é só uma dica; o Vistage resolve/conserta a página-pai sozinho.
      await createIdeasDatabase(savedToken, parentPage || undefined);
      toast.success("Database criado no Notion");
      await refresh();
      void handleSyncAll();
    } catch (e) {
      toast.error(notionErrorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  async function handleDisconnect() {
    await clearNotionConfig();
    setPages([]);
    setParentPage("");
    toast.success("Notion desconectado");
    await refresh();
  }

  /** Troca a página do Noton: recria os databases na página escolhida e re-sincroniza. */
  async function handleMovePage() {
    if (!savedToken || !parentPage) return;
    setCreating(true);
    try {
      await repointNotionParent(savedToken, parentPage);
      toast.success("Página trocada: recriando e sincronizando no Notion");
      setChangingPage(false);
      setParentPage("");
      await refresh();
      void handleSyncAll();
    } catch (e) {
      toast.error(notionErrorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  const connected = !!savedToken;
  const ready = connected && !!databaseId;
  // Carimbo "Última sincronização": o envio mais recente entre ideias e notas.
  const lastSyncAt = [lastSync, notesLastSync]
    .filter((s): s is string => !!s)
    .sort()
    .at(-1);
  const notionPageUrl = parentPageId
    ? `https://www.notion.so/${parentPageId.replace(/-/g, "")}`
    : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          Notion
          {ready && <ConnectedBadge />}
          <InfoHint>
            Envia suas ideias e notas (1 via) para databases criados no Notion.
            Elas continuam vivendo no Vistage; o Notion vira um depósito/vitrine.
          </InfoHint>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!connected ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="notion-token" className="text-xs">
                Token de integração interna
              </Label>
              <Input
                id="notion-token"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Cole o token (secret_… ou ntn_…)"
              />
              <p className="text-[11px] text-muted-foreground">
                Crie uma integração interna em{" "}
                <button
                  type="button"
                  className="underline hover:text-foreground"
                  onClick={() =>
                    openShell("https://www.notion.so/my-integrations").catch(() => {})
                  }
                >
                  notion.so/my-integrations
                </button>{" "}
                e, no Notion, compartilhe (Connections) com ela a página onde quer
                guardar as ideias.
              </p>
            </div>
            <Button onClick={() => void handleConnect()} disabled={connecting || !token.trim()}>
              {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Conectar
            </Button>
          </>
        ) : !ready ? (
          <>
            <p className="text-sm text-muted-foreground">
              Escolha a página (compartilhada com a integração) onde o Vistage vai
              criar o database de ideias.
            </p>
            <div className="flex gap-2">
              <Select value={parentPage} onValueChange={setParentPage}>
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="Escolha uma página…" />
                </SelectTrigger>
                <SelectContent>
                  {pages.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                size="icon"
                onClick={() => void refresh()}
                aria-label="Recarregar páginas"
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
            {pages.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                Nenhuma página encontrada. No Notion, abra a página → menu “•••” →
                “Connections” → adicione sua integração; depois recarregue.
              </p>
            )}
            <div className="flex gap-2">
              <Button onClick={() => void handleCreateDb()} disabled={creating}>
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Criar database e sincronizar
              </Button>
              <Button variant="outline" onClick={() => void handleDisconnect()}>
                <Unplug className="h-4 w-4" /> Desconectar
              </Button>
            </div>
          </>
        ) : (
          <IntegrationActions
            timestampLabel={
              lastSyncAt
                ? `Última sincronização: ${new Date(lastSyncAt).toLocaleString("pt-BR")}`
                : null
            }
            onSync={() => void handleSyncAll()}
            syncing={syncing}
            syncLabel="Sincronizar"
            onDisconnect={() => void handleDisconnect()}
          >
            {/* Por que falhou. Agrupado por motivo e com contagem, porque as
                falhas costumam ser todas a mesma coisa — e o motivo é o que
                resolve, não o número. Some na próxima sync bem-sucedida. */}
            {previous.length > 0 && (
              <div className="space-y-2 rounded-md border border-warn/40 bg-warn/10 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-warn">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Database recriado
                </div>
                <p className="text-muted-foreground">
                  O que está no Vistage foi reenviado inteiro. O que você tiver escrito
                  direto no Notion ficou no database antigo — ele está na lixeira de lá e
                  some em 30 dias.
                </p>
                {previous.map((pdb) => (
                  <div key={pdb.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {pdb.which}
                      {pdb.at ? ` · ${formatDate(pdb.at.slice(0, 10))}` : ""}
                    </span>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2"
                        onClick={() => openShell(pdb.url).catch(() => {})}
                      >
                        <ExternalLink className="mr-1 h-3 w-3" />
                        Abrir o antigo
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2"
                        onClick={async () => {
                          await forgetPreviousDatabase(pdb.which);
                          await refresh();
                        }}
                      >
                        Já resolvi
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {failures.length > 0 && (
              <div className="space-y-1.5 rounded-md border border-warn/40 bg-warn/10 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-warn">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Por que falhou
                </div>
                <ul className="space-y-1">
                  {failures.map(([reason, n]) => (
                    <li key={reason} className="flex gap-2">
                      <span className="shrink-0 tabular-nums text-muted-foreground">{n}×</span>
                      <span className="break-words">{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Página declarada — pra onde ideias e notas vão; pode trocar. */}
            <div className="space-y-2 rounded-md border p-3 text-xs">
              <p className="font-medium">Página no Notion</p>
              <p className="text-muted-foreground">
                Ideias e notas vão para
                {parentTitle ? (
                  <> a página <span className="font-medium text-foreground">“{parentTitle}”</span>.</>
                ) : (
                  <> uma página no seu Notion.</>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                {notionPageUrl && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openShell(notionPageUrl).catch(() => {})}
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Abrir no Notion
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setChangingPage((v) => !v);
                    if (!changingPage) void loadPages();
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" /> Trocar página
                </Button>
              </div>
              {changingPage && (
                <div className="space-y-2 border-t pt-2">
                  <div className="flex gap-2">
                    <Select value={parentPage} onValueChange={setParentPage}>
                      <SelectTrigger className="flex-1">
                        <SelectValue placeholder="Escolha uma página…" />
                      </SelectTrigger>
                      <SelectContent>
                        {pages.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button variant="outline" size="icon" onClick={() => void loadPages()} aria-label="Recarregar páginas">
                      <RefreshCw className="h-4 w-4" />
                    </Button>
                  </div>
                  <Button size="sm" onClick={() => void handleMovePage()} disabled={creating || !parentPage}>
                    {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Mover para esta página
                  </Button>
                  <p className="text-[11px] text-muted-foreground">
                    Cria novos databases na página escolhida e re-sincroniza tudo lá. As páginas
                    antigas continuam onde estavam.
                  </p>
                </div>
              )}
            </div>
          </IntegrationActions>
        )}
      </CardContent>
    </Card>
  );
}
