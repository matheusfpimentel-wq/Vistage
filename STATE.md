# STATE.md — Vistage

Briefing pra qualquer Claude (ou pessoa) retomar o projeto rapidamente.
Última atualização: Batch W (a busca e os mapas agora abrem o REGISTRO e não o módulo — `recordRoute` + receptores `?open=`/`?aula=`/`?lancamento=`/`?item=`/`?desejo=`/`?faixa=`/`?note=`; o Notion avisa antes de recriar um database sumido e guarda o link do antigo; e as varreduras A.1/A.2/A.3 do UI_GUIDELINES andaram — sem migration nova, segue em v195).
Antes: Batch V (Identidade com várias versões de logo/isótipo [v195]); Batch U (mapas da Biblioteca e Venues com as festas recorrentes [v193, v194]); Batch T (menus e Dashboard configurável); Batch S (Pessoas com o contrato das tabelas); Batch R (Notion auto-recuperando o database).

---

## 1. O que é

**MusicGest** — sistema desktop de gestão pra DJ / produtor musical /
criador de conteúdo. **Local-first**: roda em Mac/Windows, banco SQLite
guardado num HD externo escolhido pelo usuário. Tudo em PT-BR.

Usuário final: **um DJ produtor amador** que se chama Matheus. Não
desenvolvedor. Lê código vagamente. Pede mudanças de UX e features.

---

## 2. Stack

- **Desktop**: Tauri 2 (Rust + WebView)
- **Frontend**: React 18, Vite, TypeScript estrito, Tailwind, shadcn-style components
- **Banco**: SQLite via `@tauri-apps/plugin-sql`, **path escolhido pelo usuário**
  (configurável, fica no HD externo). Migrations versionadas em
  `src/lib/migrations.ts` (v1 → v18)
- **Estado**: Zustand (theme, config)
- **Charts**: Recharts (lazy-loaded só no /financeiro)
- **OAuth Google Calendar**: PKCE puro em Rust (`tiny_http` + `ureq` + `sha2`),
  ad-hoc signing pra macOS
- **Uploads**: `@tauri-apps/plugin-fs` + helper `src/lib/uploads.ts`,
  imagens exibidas via **data URL** (não `convertFileSrc` — que não
  funciona com paths arbitrários)

---

## 3. Branch / repo / CI

- **Repo**: `matheusfpimentel-wq/Vistage` (público — nunca commitar segredo)
- **CI**: `.github/workflows/build.yml` — builda macOS e Windows a cada push,
  artifacts ficam em Actions > último run > Artifacts. Retenção: 90 dias
  (eram 14, e o executável expirava antes de ser baixado).
- O código vive no `main`; o trabalho entra por branch + PR.

---

## 4. Módulos atuais

Cada módulo mora em `src/modules/<nome>/`, com `types.ts`, `api.ts`,
`forms/`, `views/`, `components/`, e `XPage.tsx` orquestrador. Rotas
lazy-loaded em `src/App.tsx`. Sidebar em `src/components/layout/Sidebar.tsx`.

| Módulo | Rota | Estado |
|---|---|---|
| Dashboard | `/` | **(Batch H)** 4 KPIs estratégicos (receita do mês c/ tendência, GIGs do mês, pipeline criativo, alertas críticos clicáveis) + 4 cards de domínio (GIGs / Conteúdos ativos; Produção Musical e Festas como "Em breve") + linha do tempo integrada dos próximos 7 dias (GIGs+tarefas+posts no mesmo eixo) + rodapé Lei de Goodhart. **(Batch Q)** "Fechar o dia" conclui a tarefa ali mesmo em "o que ficou aberto"; a Linha do tempo da carreira inclui tarefas concluídas (data real, com fallback no vencimento); "Carreira em Números" ganhou catálogo de indicadores ligáveis/desligáveis (mesma preferência portátil do "Ver" das tabelas) e estética de pôster — capa com o número grande, números em versalete e filete, sem moldura de card |
| GIGs | `/gigs` | CRUD + visualizações (lista normal/lote/planilha e insights; o calendário virou módulo próprio no Batch Q), debrief automático com avaliação por estrelas, autosave, checklist de preparação fixo agrupado em Musical/Marketing/Logística |
| Venues | `/venues` | **(Batch Q)** CRUD, foto, detalhe com KPIs. **Aceita eventos** + tipo de parceria. Cards com **Agrupar por** (tipo/prioridade/cidade/aceita eventos), arrastar o card entre categorias (reclassifica de verdade) e ordem manual; lista virou tabela de verdade, com alça pra ordenar arrastando. Filtros por tipo, prioridade, UF, capacidade, aceita eventos e fechados |
| CRM | `/crm` | **Pessoas** (não estabelecimentos), foto, prioridade Alta/Média/Baixa, histórico de interações. Lista e cards seguem o contrato de tabela (§11 do UI_GUIDELINES): papéis/prioridade/cidade/empresa editáveis na célula, agrupar, ordem manual, filtros em menu |
| Clube de fãs | `/fas` | 3 níveis (Superfã/Fã/Possível fã), foto, view cards/lista, multi-select em fans_present do Debrief |
| Produção Musical | `/musica` | **(Batch I+J)** CRUD de projetos + tracks. Pipeline Stage-Gate (8 stages: Ideação→…→Pós-lançamento) com 4 gates decisórios; reprovar num gate → **Stand-by** (reativável, não "Cancelada"). Gate 1 mostra paleta/briefing da Identidade. Sub-bloco Criatividade (Flow Sessions + heatmap período×dia). Colaboradores N:N com CRM. `constraints` obrigatório (dica de Stokes). Views Kanban, Lista, **Roadmap** (12 meses) e **Portfolio** (analytics). **Sub-bloco Marketing** (release_strategy, presave_link, marketing_dates, lista mídia alvo N:N). **Sub-bloco Financeiro** (custos por projeto, ROI calculado). **Sub-bloco Performance** (snapshots mensais manuais, barras CSS). Auto-criação de 4 conteúdos ao entrar em Pré-lançamento + tarefa de métricas ao entrar em Lançamento (ambos com confirmação). **Converter Ideia em Track** no módulo Ideias |
| Aulas | `/aulas` | 3 abas (Aulas/Alunos/Pacotes), pacote-template com ementa, instância por aluno com saldo, auto-recalc do pacote quando aula vira "Realizada" |
| Conteúdo | `/conteudo` | CRUD + 3 visualizações (lista/calendário editorial/kanban), métricas manuais, tarefa-prazo automática |
| Insights | `/insights` | **(Batch L)** Pool unificado de aprendizados (v_insights VIEW). Feed cronológico com filtro por fonte (GIG/Track/Festa/Ideia), busca full-text com highlight, expand/colapso de conteúdo longo, KPI chips por fonte, exportar TXT |
| Festas | `/festas` | **(Batch K)** Produção de eventos próprios. CRUD de festas com status (Planejando/Confirmada/Realizada/Cancelada). Tabs: Info (título, data, venue, capacidade, preços), Lineup (DJs escalados N:N com CRM + patrocinadores), Custos (inline), Notas. Auto-gera 4 tarefas ao confirmar festa. KPIs: próximas, realizadas, receita estimada. Views cards e lista. Integrado em busca Ctrl+K e backup/CSV |
| Ideias | `/ideias` | Quick Capture (Ctrl+I) com modo Brain Dump, 3 visualizações (mural/kanban/lista), conversão pra Tarefa (60d) ou Conteúdo |
| Identidade Artística | `/identidade` | Nome, biografia, **paleta livre de cores**, redes sociais (14 opções), logo/isótipo/presskit, **versões alternativas de logo e isótipo** (rótulo, fundo de miniatura e "tornar principal"), abas Flyers (auto das GIGs) e Templates |
| Tarefas | `/tarefas` | Lista + Kanban, subtarefas, prioridade, filtros chip (Hoje/Semana/Atrasadas). **(Batch N)** Recorrência Semanal/Mensal — ao concluir, duplica tarefa com due_date deslocada. **(Batch Q)** `?new=1&data=` e `?open=<id>` |
| Calendário | `/calendario` | **(Batch Q)** Módulo próprio, fixo logo abaixo do Dashboard. Mês inteiro com GIGs, festas, aulas, reuniões, tarefas, conteúdo (publicação + 3 etapas), fechamento de OKR e lançamentos do Financeiro; chips ligam/desligam cada fonte (salvo no documento). Clique no dia abre o painel do dia; botão direito cria qualquer tipo JÁ com aquela data |
| Revisão Semanal | `/revisao` | **(Batch N→O)** KPIs da semana, checklist interativo persistido (6 itens com links), lista de foco, alertas, mini-OKRs, highlights, 5 perguntas de reflexão |
| Energia & Foco | `/foco` | **(Batch O)** WorkSessionWidget no header (iniciar/encerrar sessão, cronômetro). Heatmap energia×dia/hora. Distribuição por tipo de atividade. Highlights cumulativos (momentos marcantes) |
| OKRs | `/objetivos` | **(Batch O)** Objetivos trimestrais com key results. Auto-pull de métricas: GIGs concluídas, tracks lançadas, festas realizadas, conteúdos publicados, receita. Barra de progresso por KR e OKR |
| Financeiro | `/financeiro` | 4 abas (Dashboard com Recharts/Transações/Recorrentes/Patrimônio), categorias customizáveis, auto-receita ao marcar GIG paga, patrimônio derivado de "Equipamentos" |
| Configurações | `/configuracoes` | Path do banco, Google Calendar, **CSV por entidade + JSON completo**, atalhos customizáveis, dados de exemplo, ícone de Apple seguro |

---

## 5. Convenções importantes

### Visual
- **Tema dark por padrão** (não respeita `prefers-color-scheme`).
  Toggle no header salva escolha explícita.
- Paleta **roxa** — primary HSL 263 80% 68% (dark), 262 70% 56% (light)
- Utilitários: `bg-primary-gradient`, `text-primary-gradient`, `ring-primary-glow`
- Botão `variant="dark"` é versão mais escura do gradiente roxo
- **Cores de estado são TOKENS**, não classes de paleta: `--ok`, `--warn`,
  `--bad`, `--info`, `--star` (`src/index.css`, registrados no
  `tailwind.config.js` com `<alpha-value>`, então `bg-warn/10` funciona). Cor
  fixa de paleta em estado é regressão.
- **Barra do módulo:** a ordem é regra e está no §10 do `UI_GUIDELINES.md`.
  Tudo que não é busca / "Filtros" / ação principal fica à ESQUERDA, via o slot
  `leftControls` do `ModuleToolbar` — o componente por onde passam os 13
  módulos.
- **Menu do desktop tem 4 modos** (`SidebarLayout` em `src/lib/theme.ts`):
  `classic` (rótulos), `rail` (ícones, dock com magnificação), `bottom` (o
  mesmo dock deitado no rodapé) e `hidden` (volta pelo botão do cabeçalho).
  Salvo em `document_settings`, então viaja com o `.vistage`. Valor novo entra
  por `parseSidebarLayout`, nunca por condição escrita à mão.
- **Ícone: fonte única em `assets/icon.png`.** Desktop sai de `npx tauri icon`;
  celular, de `mobile/scripts/generate-icons.mjs`, que REDIMENSIONA essa fonte
  (não desenha). Não existe mais SVG de ícone. PWA em RGB sem alfa — o iOS
  recusa ícone com canal alfa.

### Status / labels
- GIG status (4): **Proposta · Confirmada · Concluída · Cancelada**
  (não tem "A Caminho" — foi removido)
- Promoter virou **Contratante**
- CRM: nome só (não "Nome ou estabelecimento"); 7 tipos incluindo
  "DJ parceiro" e "Outros"
- GIG: **event_name** é o campo principal (nome da festa); venue_name
  vem auto-preenchido pelo dropdown de venue cadastrado
- **"Insights"** é a nomenclatura padrão (Batch H) para o que antes era
  "Aprendizados / Experiências". O campo do banco continua
  `gigs.debrief_learnings` (sem migration destrutiva) — só o label da UI
  mudou. A view `v_insights` agrega insights de todas as fontes

### Comportamento
- Modal de Debrief abre automaticamente ao mudar status pra Concluída
- "Briefing" e "Preparação" no GigForm só aparecem se status ≠ Proposta
- Quando o usuário fecha um form com `dirty` state, pergunta antes
  (`src/lib/dirty.ts` → `useUnsavedConfirm`)
- Mod key (Ctrl/Cmd) + **K** busca global, **N** novo item, **I**
  captura rápida de ideia. **Customizáveis** em /configuracoes
- Auto-vínculo: GIG marcada "Pago integralmente" cria receita na
  categoria DJ automaticamente (idempotente via gig_id)

### Arquivos / uploads
- Helper `src/lib/uploads.ts`: `pickFile`, `saveAttachment`, `openAttachment`,
  `deleteAttachment`
- **Imagens via `useImageUrl(path)` hook** que retorna data URL.
  `assetUrl()` está deprecated e retorna null — não use
- Subpastas por categoria: `uploads/gigs/flyers/`, `uploads/identity/logo/`,
  etc

### Backup
- **JSON completo** (`src/lib/backup.ts`): export/import de TUDO,
  transação atômica
- **CSV por entidade** (`src/lib/csv.ts`): 12 tabelas individualmente,
  com modo append (preserva ids, ignora dups) ou replace
- Anexos físicos (`uploads/`) NÃO entram no JSON — copiar a pasta
  manualmente

---

## 6. Schema do banco — migrations rodadas

| # | O que faz |
|---|---|
| v1 | Schema inicial: contacts, gigs, gig_debrief_drafts, tasks, subtasks, finance_*, equipment, app_settings, gcal_auth |
| v2 | Seed das 20 categorias financeiras padrão |
| v3 | Gigs ganham main_goal, prep_state, main_goal_task_id |
| v4 | Venues, fans, fan_interactions; gigs.venue_id |
| v5 | content, ideas |
| v6 | students, class_packages, student_packages, classes |
| v7 | event_name, fans_present, photo_path em várias tabelas, syllabus em class_packages, tabelas artist_identity e artist_templates |
| v8 | Palette JSON em artist_identity |
| v9 | View `v_insights` — pool unificada de insights (gigs.debrief_learnings + ideas.body; tracks/festas entram nos batches I/L). Não-destrutiva: `DROP VIEW IF EXISTS` + `CREATE VIEW` |
| v10 | Produção Musical: `music_projects`, `tracks`, `track_collaborators`, `track_flow_sessions`, `music_project_costs`, `track_performance_snapshots`; `ALTER finance_transactions ADD track_id`; recria `v_insights` incluindo a fonte `track` (creative_block_notes). Obs: a coluna de anexos da track chama-se `reference_files` (não `references`, palavra reservada no SQLite) — a propriedade TS é `references`, mapeada na api |
| v11 | `track_media_targets` — N:N tracks × contacts para lista de mídia alvo (role: Imprensa/Curador/Influencer) |
| v12 | Festas: `parties`, `party_costs`; recria `v_insights` adicionando fonte `party` (notes) |
| v13 | `gig_tracks` — set list N:N entre gigs e tracks |
| v14 | `ALTER TABLE tasks ADD COLUMN recurrence TEXT DEFAULT NULL` |
| v15 | `work_sessions` — rastreamento de energia e foco por sessão |
| v16 | `highlights` — momentos marcantes cumulativos |
| v17 | `okrs` — OKRs trimestrais com key_results JSON |
| v18 | `decisions` — decision log estruturado |
| … | **A tabela acima parou de ser mantida na v18.** O schema está muito à frente — a fonte de verdade é o array `MIGRATIONS` em `src/lib/migrations.ts` (cada entrada tem `description`) e a tabela `_migrations` do banco aberto. Não reconstrua este histórico a mão: ele duplicaria o que já está versionado no código. |
| v187 | `work_sessions.is_retroactive` — sessão de foco lançada à mão depois do fato |
| v188 | `equipment.resale_value` + `equipment.resale_updated_at` — valor de revenda estimado e quando foi estimado |
| v189 | `equipment_wishlist` — Desejos: o que se quer comprar, com `equipment_id` do item gerado |
| v190 | `venues.accepts_events` + `venues.partnership_type` + `venues.sort_order` — aceita eventos de terceiros, descrição da parceria e posição manual nos cards/lista |
| v191 | `tasks.completed_at` — data LOCAL em que a tarefa foi concluída (`date('now','localtime')`); nullable, quem não tem cai no `due_date` |
| v192 | `contacts.sort_order` + `suppliers.sort_order` — posição manual na aba Pessoas (as duas tabelas porque a lista une contatos e fornecedores puros) |

Migrations são idempotentes; nada de DESTRUTIVO. Cada migration roda
1x via tabela `_migrations`.

**Zona crítica tem teste** (`npm test`): migração sobre fixture do schema
anterior, round-trip do backup pra banco novo, e o vínculo
Patrimônio ↔ Financeiro. Detalhe de como rodar e do que cobre: `CLAUDE.md`.

---

## 7. Tauri / build / distribuição

### Capabilities (`src-tauri/capabilities/default.json`)
- core, window, dialog (open/save), shell (open)
- fs: read-file, read-text-file, write-file, write-text-file,
  copy-file, mkdir, exists, remove — todos com **scope `**`** (qualquer caminho)
- sql: default, load, execute, select, close

### macOS signing
- `bundle.macOS.signingIdentity: "-"` em `tauri.conf.json` →
  **ad-hoc signing** (suficiente pra contornar "está danificado",
  mas não notarizado — aparece "Apple não pôde verificar")
- Workaround pro usuário: Configurações > Privacidade > "Abrir mesmo assim",
  ou `sudo xattr -rd com.apple.quarantine /Applications/MusicGest.app`

### Workflow
- Node 24 forçado via env var `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24=true`
  (silencia warning de deprecação)
- Builda `macos-latest` e `windows-latest`, artifacts retidos 14 dias

---

## 8. Convenções de código

- **Sem comentários óbvios.** Comentário só pra explicar WHY não-óbvio
- **PT-BR** em strings de UI e comentários longos. Nomes em inglês
- TypeScript estrito (`strict: true`, `noUnusedLocals: true`)
- Tailwind sem classes mágicas; usar `cn()` pra combinar
- shadcn-style: components em `src/components/ui/`. Não usar shadcn CLI;
  edita à mão
- Migrations: NUNCA reordene o array. Sempre adicione no final
- Forms grandes usam `function set<K extends keyof FormState>(key, value)`
  helper + `useUnsavedConfirm(dirty)` pra interceptar close

---

## 9. Limitações / pendências conhecidas

- **Macros e Apple Silicon não notarizado** → aviso "não pôde verificar"
  (custaria $99/ano + processo de notarização Apple)
- **Sync periódico do Google Calendar** é manual (botão), não em background
- **Resolução de conflito do GCal** é "última modificação ganha" pelo
  `updated_at` — não tem diff side-by-side
- **CSV import** assume header bate com colunas do banco (a UI sugere
  exportar primeiro pra ver formato). Validação é só "coluna existe na
  tabela"
- **Patrimônio não aparece no espelho do celular** (`mobileSync.ts`) — é só
  desktop, de propósito; nada a aplicar no Supabase pelas tabelas de Patrimônio
- **O espelhamento Financeiro ↔ Patrimônio compara o NOME da categoria**
  (`category_name === "Equipamentos"`) e essa categoria **não é protegida**:
  renomeá-la quebra o vínculo automático em silêncio
- **O Notion é via de mão única** (`syncNotion`/`syncNotesNotion` só empurram;
  não existe pull em lugar nenhum). Se o database some do Notion, o Vistage
  recria e reenvia tudo — nada do Vistage se perde. O que se perde é o que foi
  digitado SÓ no Notion e os links das páginas antigas. Desde o Batch W ele
  avisa antes de recriar e guarda o id/link do database antigo (as chaves
  `*_previous` / `*_previous_at` em `app_settings`) pra você abrir a lixeira do
  Notion dentro dos 30 dias

---

## 10. Como continuar — para o próximo Claude

1. **Clone** `matheusfpimentel-wq/vistage` (o `main` é a referência; cada lote vai numa branch `claude/...` com PR em draft)
2. **Lê este STATE.md** e o `README.md`
3. **Olha os últimos commits**: `git log --oneline -20` — mensagens
   detalhadas explicam cada batch
4. Pra **rodar local** (precisa Rust + Node 18+):
   ```bash
   npm install
   npm run tauri:dev
   ```
5. Pra **validar** mudanças antes de pushar:
   ```bash
   npx tsc --noEmit
   npx vite build
   cargo check --manifest-path src-tauri/Cargo.toml
   ```
6. Pra **buildar** os instaladores: empurra na branch e o CI faz.
   Artifacts em Actions.
7. **Sempre commita e pusha** após cada feature — o usuário não
   tem como avaliar código local; trabalha em cima do CI

### Padrão de batches

Cada vez que o usuário manda uma lista de 5-10 mudanças, eu chamo de
"Batch X" e:
- Faço todas em um commit grande com corpo descritivo
- Pusho na branch
- Resumo as mudanças no chat com checklist ✅
- Aviso quando tem migration nova (v9, v10...)
- Aviso quando precisa de rebuild do CI

### O que evitar

- Não use `window.prompt` / `window.alert` — Tauri 2 webview
  bloqueia/sobrepõe. Use Dialog do Radix
- Não use `convertFileSrc` — usa `useImageUrl` hook
- Não regenere `package-lock.json` desnecessariamente
- Não adicione `console.log` em código production
- Não mude o schema sem migration nova
- Não force light mode default — usuário pediu dark

---

## 11. Arquivos-chave de referência

```
src/
├── App.tsx                    # roteador + atalhos globais + Suspense
├── lib/
│   ├── db.ts                  # SQLite load + migrations
│   ├── migrations.ts          # SCHEMA — v1 a v10
│   ├── config.ts              # caminho do banco no HD
│   ├── theme.ts               # dark default
│   ├── uploads.ts             # pickFile, saveAttachment, useImageUrl
│   ├── dirty.ts               # useUnsavedConfirm
│   ├── shortcuts.ts           # atalhos customizáveis
│   ├── backup.ts              # JSON full backup
│   ├── csv.ts                 # CSV per-entity
│   ├── search.ts              # global search
│   ├── seed.ts                # dados de exemplo
│   ├── gcal.ts                # Google Calendar wrapper
│   └── format.ts              # PT-BR date/currency
├── modules/
│   ├── gigs/{types,api,prep,displayName}.ts
│   ├── gigs/forms/{GigForm,DebriefForm}.tsx
│   ├── gigs/components/{PrepChecklist,FansPresentPicker,...}.tsx
│   ├── gigs/views/{ListView,BulkListView,SpreadsheetView,InsightsView}.tsx
│   ├── venues/forms/{VenueForm,QuickVenueForm,VenueDetail}.tsx
│   ├── crm/forms/{ContactForm,QuickContactForm,ContactDetail}.tsx
│   ├── crm/types.ts           # ratingToPriority/priorityToRating
│   ├── fans/...
│   ├── classes/...
│   ├── music/{stages,gates,types,api}.ts          # Stage-Gate
│   ├── music/{MusicPage}.tsx + forms/{TrackForm,ProjectForm,GateDialog}
│   ├── music/components/{StageBadge,FlowSessionPanel} + views/{KanbanView,ListView}
│   ├── content/...
│   ├── ideas/forms/{IdeaForm,QuickCapture}.tsx
│   ├── identity/{types,api,IdentityPage}.ts
│   ├── tasks/...
│   ├── finance/...
│   ├── dashboard/DashboardPage.tsx
│   └── settings/{SettingsPage,CsvImportExport,GoogleCalendarSettings,ShortcutSettings}.tsx
├── components/
│   ├── ui/                    # primitivos (Button, Card, Dialog, ...)
│   ├── shared/{CommandPalette,ThemeToggle,AttachmentField}.tsx
│   └── layout/{Sidebar,AppLayout}.tsx
└── pages/Setup.tsx            # primeira execução: escolher HD
```

```
src-tauri/
├── tauri.conf.json            # config app + bundle + ad-hoc signing
├── capabilities/default.json  # permissões fs/sql/shell/dialog
├── Cargo.toml                 # tiny_http, ureq, sha2, base64, rand
└── src/
    ├── main.rs
    ├── lib.rs                 # registra plugins + handlers gcal
    ├── gcal.rs                # OAuth PKCE + Calendar API
    └── oauth_success.html
```

---

## 12. Tom / personalidade do usuário

- Direto. Manda lista de 5-10 itens por vez
- Honestidade > polidez. Reconhece quando algo não tá legal
- Curte explicações curtas, exemplos concretos
- Quando algo não funciona, pode mandar print do erro
- Não programa, mas entende fluxo lógico bem
- Linguagem PT-BR informal
