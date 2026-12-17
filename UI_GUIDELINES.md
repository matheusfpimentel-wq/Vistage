# UI_GUIDELINES.md — Diretrizes de UI do Vistage

Regras adotadas nos redesenhos recentes (Festas: Ideação · Viabilidade · Marketing ·
Execução · Concretização). Servem de referência daqui pra frente. **Não** reescreva
formulários existentes só por causa delas — **aplique quando tocar um formulário**,
mais as varreduras ativas descritas em "Varreduras" abaixo.

---

## 1. Superfície minimalista

- **Mínimo obrigatório na tela.** Só o que o usuário precisa preencher/decidir.
- **Inputs de 1 linha com auto-grow** em vez de textareas gigantes vazios. Use
  `AutoGrowInput` (`src/modules/parties/components/AutoGrowInput.tsx`) como
  referência: começa com 1 linha e cresce com o conteúdo.
- **Grid de 2 colunas** para campos curtos; empilha em telas estreitas
  (`grid gap-3 sm:grid-cols-2`).
- **Adição inline** (campo + Enter/＋ que adiciona e foca o próximo), não
  modal-sobre-modal.
- **Um clique por mudança de estado**: chips de status avançam ao clicar; itens
  sugeridos criam com um toque.

## 2. Explicações só atrás de "?"

- **Nenhum helper text impresso na tela.** Toda explicação de campo ou de cálculo
  (ex.: como o break-even é computado, o que é "acordo com a casa") vive num ícone
  **"?"** discreto ao lado do rótulo, revelado em tooltip/popover.
- Use `InfoHint` (`src/components/ui/tooltip.tsx`). A tela mostra **campos**, não
  texto corrido.
- **Exceções que podem ficar na tela** (estado ≠ explicação):
  - mensagens de estado ("Rascunho salvo automaticamente", contadores, erros);
  - avisos de **segurança** (ex.: o aviso da aba Backup).

## 3. Acordeão

- Blocos de uma etapa/seção em **acordeão — um aberto por vez**.
- Bloco **fechado mostra uma linha de resumo** (ex.: "4 peças · 1 atrasada",
  "5/7 confirmados · 1 atrasado", "Vai · empata com 54 pessoas").

## 4. Stepper de linha única

- Estágios/etapas viram um **stepper horizontal de uma linha só** que **nunca
  quebra** para a 2ª linha; o nome trunca (com tooltip) em telas apertadas.
- Cada segmento tem um ponto de status; clicar expande a etapa abaixo.

## 5. Tokens de urgência (fonte única)

- Urgência de prazo vem de **tokens únicos**, não de cores locais soltas:
  `src/lib/urgency.ts` — `urgencyLevel(date, kind)` devolve `overdue`
  (`text-urgent-overdue`), `soon` (`text-urgent-soon`) ou `ok` (neutro, sem cor).
  São **3 níveis de propósito**: a pessoa age quando estourou ou está perto;
  "faltam 6 dias" x "faltam 8" é ruído, e colorir tudo mata o sinal.
- O limiar vem do `kind`, não do call site: `event` = 7 dias (algo que
  **acontece** na data — GIG, festa, aula), `deadline` = 48 h (algo que **vence**
  na data — tarefa, OKR, ação de mkt, confirmação, prazo de faixa). Escolher o
  kind errado é o erro comum: data de publicação é `event`, prazo interno é
  `deadline`.
- Ao renderizar um prazo, use `<UrgencyMark>` (`@/components/ui/urgency-mark`),
  que já traz o ícone junto — **cor nunca é o único canal** (WCAG 1.4.1) —, ou
  `urgencyTextClass`/`urgencyClass` quando só a classe serve. Nunca recalcular
  datas e escolher cor na mão.
- Item já resolvido (GIG Concluída/Cancelada, festa Realizada, aula não Agendada)
  **não sinaliza**: passa `null` / `settled` em vez de pintar o passado de vermelho.
- O companion mobile tem uma **cópia deliberada** em `mobile/src/lib/urgency.ts`:
  é um app Vite separado e o deploy dele só dispara em mudanças sob `mobile/**`
  (`.github/workflows/deploy-pwa.yml`), então importar o arquivo do desktop faria
  o limiar mudar sem republicar o PWA. Mexeu num limiar, **mexa nos dois**.

## 6. Fonte única de verdade

- **Dinheiro = Orçamento** (`party_budget_items`). Valores digitados em outras abas
  (patrocínio, produção, cachê, acordo com a casa) criam/atualizam itens no
  Orçamento e são exibidos **read-through** onde aparecem.
- **Capacidade** da festa mora em um lugar (Info/Viabilidade) e é lida pelo cockpit,
  break-even e mensuração.
- **Status/confirmação** vive no próprio registro (ex.: membro da Equipe), não é
  redigitado em outra etapa; a outra etapa exibe o mesmo chip.

## 7. Política de salvamento (nenhum modal perde alteração)

- Ordem de preferência:
  1. **Autosave de rascunho** (padrão do Debrief de GIGs) onde o custo for baixo;
     ou painéis que **persistem cada mudança na hora** (padrão dos painéis de etapa
     das Festas — trocar de etapa não perde nada).
  2. Senão, **aviso ao fechar/trocar** com mudanças não salvas.
- **Quem precisa:** todo diálogo que ACUMULA digitação e só persiste no botão.
  Hoje: modal de festa (todas as abas), Editar GIG, Editar track, Reuniões,
  Fechar o dia, Revisão da semana, Captura rápida, Colisão de ideias, Sessão de
  ideias, Item de orçamento, Recorrência do Financeiro, Gate da Produção
  Musical, Editar bloco do Foco e Encerrar sessão de trabalho.
- **Quem NÃO precisa, e por quê:** o que salva a cada mudança (painéis de etapa
  das Festas), o que tem rascunho automático (Debrief de GIGs, Identidade), o
  que só lê (detalhe do aluno, drill do NPS), o que só escolhe (seletor do
  setlist, iniciar sessão de trabalho, importadores) e o que é CRUD imediato
  (gerenciador de categorias). Pôr guard neles transforma a confirmação em
  clique automático — que é o mesmo defeito do §9.
- **Como medir "sujo":** compare com o que foi CARREGADO, não com vazio. O
  diálogo que abre preenchido a partir de um registro acusaria sujeira em todo
  campo que veio do banco; por isso o padrão é guardar a linha de base ao abrir
  (`baseline`) e comparar.

## 8. Migrations & dados

- **Migrations aditivas** (nunca destrutivas): `ALTER TABLE ... ADD COLUMN` e
  `CREATE TABLE IF NOT EXISTS`, idempotentes (o runner pré-filtra ADD COLUMN
  existente). Uma versão por passo, sequencial.
- Toda tabela/coluna nova viaja no backup/restore/clear/CSV — como o backup usa
  `SELECT *` e `Object.keys(row)`, colunas novas viajam sozinhas; **tabelas** novas
  precisam entrar no array `TABLES` de `src/lib/backup.ts` (pais antes de filhos).
- **Backfill preserva tudo**: ao migrar um campo antigo, mova o texto para as Notas
  (ou converta em itens/tarefas) **antes** de criar linhas novas, guardado por um
  flag `_..._migrated` + guarda de concorrência. Nada se perde.

## 9. Exclusões (desfazer vs confirmar)

- **Nunca exclusão silenciosa.** Toda exclusão de linha usa um dos dois padrões.
- **Exclusão trivial → desfazer** (`deleteWithUndo`, `src/lib/deleteWithUndo.ts`):
  quando remove só a própria linha, sem filhos nem vínculos (item de orçamento,
  lote, cortesia, ponto de venda, linha de run-of-show, item de compliance,
  peça/ação de marketing, subtarefa, membro de grupo…). Apaga na hora e mostra um
  toast "‹X› excluído · Desfazer" (~6s); o desfazer reinsere o registro idêntico.
  Racional: confirmação repetida em ação trivial vira clique automático e perde a função.
- **Exclusão em cascata → confirmação** (`confirmDialog`, `src/components/ui/confirm.tsx`):
  quando remove ou desvincula dependentes (festa com orçamento/ingressos/equipe; GIG
  com debrief/lançamentos; grupo de fãs → membros; custo de projeto → lançamentos;
  etapa → desvincula tarefas). O diálogo **diz o que vai junto** ("apaga também os
  lançamentos financeiros").
- **Como classificar:** siga a função de API. Se ela faz DELETEs/unlinks adicionais
  em tabelas dependentes — ou se um restore com id novo quebraria vínculos —, é
  cascata → confirmação. Senão, trivial → desfazer.

---

## 10. Barra do módulo (o que fica à esquerda)

A ordem do topo de módulo é regra, não gosto, e mora num lugar só:
`ModuleToolbar` (`src/components/shared/ModuleToolbar.tsx`), por onde passam os
13 módulos.

```
[leftControls][secondaryActions]  [busca] [Filtros]        [ação principal]
 └─ encostado no menu lateral                               └─ ml-auto
```

- **Tudo que não é a busca, o botão "Filtros" ou a ação principal ("+ Nova…")
  fica à ESQUERDA**, colado no menu lateral: alternância de visão, densidade de
  lista, filtros rápidos em ícone, ações secundárias. Entra pelo slot
  `leftControls`; ação secundária entra por `secondaryActions` e é posicionada
  sozinha.
- **A busca não estica.** Largura limitada no desktop (`sm:w-72`), crescendo só
  em tela estreita. Com `flex-1` ela empurrava "Filtros" e os controles pro meio
  da tela, e como cada módulo tem um placeholder de tamanho diferente, o topo
  saía desalinhado de módulo pra módulo.
- **Filtro avançado continua atrás do botão "Filtros"** — não espalhado pela
  barra. O contador de filtros ativos (`filtersActiveCount`) é o que avisa que
  há filtro ligado sem precisar abrir.
  - **Valores enumeráveis → MENU, não janela.** Quando todo filtro do módulo é
    escolher de uma lista que o próprio app conhece (papéis, prioridade, as
    cidades que existem), "Filtros" abre um menu com **um submenu por campo**,
    via `filtersMenu` (`ModuleToolbar`) + `useContextMenu`. Marcar fica a um
    clique, o menu não fecha entre as marcas (`closeOnSelect: false`) e o
    "Agrupar por" mora no mesmo lugar. Janela só quando o filtro pede digitação
    ou intervalo (datas, faixas de valor) — abrir, marcar e fechar um diálogo
    pra escolher um papel são três gestos pra um.
  - **Entradas do menu são um retrato do estado.** Elas são passadas pro
    `open()`, não recalculadas: marcar uma opção **reabre** o menu nas mesmas
    coordenadas com as entradas remontadas a partir do próximo estado (ver
    `applyFilters` em `PessoasPage.tsx`). Sem isso a marca só acenderia depois
    de fechar e abrir de novo.
  - **Filtro rápido em ícone não duplica o menu.** As mesmas opções em duas
    superfícies (faixa de ícones no topo + menu) é uma pra esquecer de
    sincronizar; quem tem menu de filtros tira a faixa.
- **Nada de controle solto fora do `ModuleToolbar`.** Módulo que precisa de um
  controle novo passa por `leftControls`; se não couber lá, é sinal de que ele é
  filtro e pertence à janela de Filtros.

---

## 11. Tabelas: clique, clique duplo e botão direito

As seis tabelas de linha (GIGs, Músicas, Festas, Financeiro, Venues, Pessoas)
usam o MESMO contrato de interação. Tabela nova segue este, não inventa outro.

```
clique simples   → sem seleção ativa: não faz nada (NÃO abre o formulário)
                   com seleção ativa: troca a seleção por esta linha
clique duplo     → edita a célula ali mesmo; célula só-leitura abre o formulário
shift + clique   → estende a seleção da âncora até esta linha
ctrl/⌘ + clique  → liga/desliga esta linha na seleção
botão direito    → na LINHA: Selecionar · Editar · Exibir card · Excluir
                   na linha SELECIONADA (várias): Limpar seleção · Excluir N
                   no CABEÇALHO: Ver (quais colunas) · Ocultar · Redefinir larguras
Enter/Espaço     → abre o formulário na linha focada (teclado)
Esc              → limpa a seleção
```

- **O clique simples não abre mais o formulário.** Ele brigava com o clique
  duplo: o formulário abria antes do segundo clique chegar, e edição inline
  ficava impossível. Use `interactiveRowProps(fn, "double")`
  (`src/lib/interactiveRow.ts`) — ele troca o clique pelo duplo e **mantém o
  teclado**, que é o que deixa a linha operável sem mouse (WCAG 2.1.1).
- **Nunca o menu nativo do WebView.** Todo `onContextMenu` passa por
  `useContextMenu` (`src/components/ui/context-menu.tsx`), que chama
  `preventDefault`. Sem isso aparecem "Salvar como", "Compartilhar" e
  "Inspecionar" — opções do navegador embutido, sem relação com o Vistage.
- **Coluna de lista vira dropdown, não campo de texto.** Enum editado como
  texto livre aceita um status que não existe. `InlineEditor` com
  `kind: "select"` (`src/lib/inlineEdit.tsx`) e a lista sai num pop-up, não
  dentro da célula: seis opções empilhadas na célula esticariam a linha e
  empurrariam a tabela a cada edição.
- **A multi-seleção começa pelo botão direito.** `useRowSelection`
  (`src/lib/rowSelection.tsx`) + `SelectionBar`. O "Selecionar" do menu é a
  porta de entrada porque o clique simples é inerte enquanto não há seleção —
  assim o modo nunca liga sozinho em quem só queria clicar na linha. Daí em
  diante shift estende e ctrl/⌘ alterna. A âncora do shift é a última linha
  tocada, e o intervalo segue a ordem **em que a tabela está** (ordenada e
  filtrada), não a do banco: é o que o usuário vê.
- **Seleção não é preferência.** Nada de `document_settings`: ela morre ao
  trocar de tela, e linha que sumiu do filtro sai da seleção sozinha, senão a
  barra contaria mais do que a tela mostra.
- **Exclusão em lote confirma UMA vez** (§9), com a contagem na pergunta e o
  aviso sobre vínculos quando houver — N diálogos seguidos seriam pior que
  nenhum.
- **Coluna derivada ou FK é só-leitura inline.** Contratante (FK pra contato),
  Projeto, médias e somas não ganham editor: escrevê-los por texto livre seria
  frágil ou mentiria sobre a origem do número. A edição deles fica no
  formulário.
- **Quem grava é a PÁGINA, não a tabela.** O `save` do editor chama a API do
  módulo (`updateGig`, `moveTrackToStage`, `updateTransaction`), que é onde
  moram os efeitos colaterais — transição de status, histórico de stage,
  espelhamento no Financeiro. UPDATE cru pela tabela pula tudo isso.
- **Campo multi-valor edita numa lista marcável.** Papéis de uma pessoa não são
  texto nem dropdown de escolha única: `InlineEditor` com `kind: "multi"`
  (`src/lib/inlineEdit.tsx`) abre a lista com caixas e **não fecha a cada
  marca** — é um gesto por papel, não um ciclo de abrir e fechar. A gravação sai
  com a lista inteira, nunca com "adiciona X"/"remove Y".
- **Ordem manual é uma alça, e só na lista corrida.** A coluna `grip` carrega os
  listeners do dnd-kit (a linha inteira arrastável brigaria com o clique duplo e
  com o menu) e o arrasto só vale com a tabela **sem ordenação por coluna e sem
  agrupamento** — ordenada por "Nome", a posição manual não apareceria e a alça
  seria um gesto morto. Quando está desligada, a tabela **diz o porquê** embaixo
  em vez de só desabilitar. A posição vira `sort_order` no banco, gravada pela
  página; linha nunca posicionada fica com 0 e cai no desempate de sempre.
- **Agrupar é da visão, não do filtro.** `groupBy` sai do mesmo menu de Filtros,
  persiste em `vistage.cols.groupBy.<módulo>`, e desenha cabeçalhos **dentro do
  mesmo `<tbody>`** (duas tabelas lado a lado perderiam as colunas alinhadas) com
  contagem e colapso. Agrupar por um campo multi-valor repete a linha em cada
  grupo, de propósito. A visão de cards usa **a mesma função de agrupar**: trocar
  de visão não pode trocar o recorte.
- **Card de leitura sai das próprias colunas.** "Exibir card" monta os campos a
  partir de `header` + `cell` da tabela (`src/lib/rowMenu.tsx`). Coluna nova
  aparece no card sozinha; visualizador escrito à mão por módulo vira dois
  lugares pra esquecer de atualizar.

---

## 12. Dashboard: arranjo é dado, não JSX

A visão geral é uma GRADE configurável (`src/modules/dashboard/layout.ts` +
`DashboardGrid.tsx`), não uma pilha escrita à mão. Quem mexe no Dashboard mexe
no dado.

```
botão direito no VÃO  → Editar dashboard · Adicionar card · Colunas · Formato
botão direito num CARD → Configurar · Largura · Altura · Remover
modo edição            → alça pra arrastar, etiqueta com tipo e tamanho
botão direito em QUALQUER página → "Adicionar link na página inicial"
```

- **Grade de 6 colunas por padrão**, com `span` (largura) e `h` (altura) por
  card. As linhas crescem sozinhas (`grid-auto-rows`): card novo não precisa de
  "adicionar linha", e card removido no meio não deixa buraco — os de baixo
  sobem, porque o `span` vai sem linha de início.
- **Editar é um MODO**, atrás do botão direito. Fora dele a tela é só leitura e
  o clique vai pros links dos cards. Arrastar sempre ligado transformaria
  qualquer clique torto numa reorganização do painel.
- **Persistência portátil**: `vistage.cols.dashboard.layout` em
  `document_settings` — chave/valor, então **nenhuma migration**. O arranjo
  viaja no `.vistage` junto com as colunas das tabelas.
- **Card de módulo oculto não entra.** `KIND_MODULE` liga o tipo ao módulo e o
  Perfil continua mandando no Dashboard.
- **Tipo desconhecido é descartado em silêncio** ao ler o layout salvo: abrir um
  `.vistage` feito numa versão mais nova tem que custar um card, não a tela
  inteira em branco.
- **Quem desenha o card é a página, quem decide onde ele fica é a grade**
  (`renderBuiltIn`). Importar a página de dentro de um card seria um ciclo; por
  isso os dados comuns moram em `dashboard/data.ts`.
- **O formato do card é global, não do Dashboard** (`src/lib/cardShape.ts`): o
  componente `Card` é que troca entre `rounded-lg` e o contorno de ponta
  (`PointedPanel`). Era a única forma de testar o formato novo nos ~40 cards que
  já existem sem duplicar componente.
- **"Adicionar link na página inicial" nasce no `AppLayout`**, com uma regra só:
  `if (e.defaultPrevented) return`. Tabela, linha, card e menu já chamaram
  `preventDefault` antes de o evento subir, então isso separa "cliquei em algo"
  de "cliquei na página" sem lista de exceções pra manter.

---

## 13. Mapas da Biblioteca: o automático e os seus

A aba "Mapa" da Biblioteca é uma LISTA, igual à de notas. O primeiro item é o
**mapa das notas** — ele se monta sozinho a partir dos `[[wikilinks]]`, não tem
tabela e não se edita a não ser puxando ligações. Abaixo dele vêm os **mapas
montados à mão**, cada um um documento próprio (`knowledge_maps`).

- **Uma lista só, não duas abas.** "Mapa" é uma coisa só pra quem usa; separar
  obrigaria a lembrar em qual aba aquele mapa estava.
- **O card é polimórfico** (`kind` + `entity_id`, sem FK), como `task_links` e
  `document_links`: entidade de qualquer módulo, nota, ou texto livre. A lista de
  tipos vem de `src/lib/entityLinks.ts` — ponto único; quem acrescentar um tipo
  lá ganha o card de graça.
- **O rótulo é cacheado de propósito.** Apagar a GIG não pode esvaziar o mapa
  pela metade: o card continua com o nome que tinha. Para o caso oposto (a
  entidade foi RENOMEADA), existe "Atualizar nomes", explícito e manual.
- **Botão direito é o verbo.** No vão adiciona card, no card edita/pinta/remove,
  no conector troca tipo, rótulo e cor. Sem modo de edição: um mapa só existe pra
  ser mexido.
- **A linha para na BORDA do card**, não num raio fixo. Com raio fixo a ponta da
  seta cai dentro do retângulo e some atrás dele — os cards são desenhados depois
  das linhas. O rótulo do conector só aparece quando sobra traço pra ele (>64px),
  senão a pastilha tapa justamente o tipo do traço que ela deveria explicar.
- **O alvo de clique do conector é uma faixa transparente de 14px** sobre o traço
  de 2px. Acertar 2px com o mouse é sofrimento.
- **Duplicar reescreve os ids.** "Salvar como um novo" copia cards e conectores;
  sem remapear origem/destino a cópia sairia ligada aos nós do original.

---

## 14. Marca × edição: a festa recorrente mora em dois lugares

`party_series` é a MARCA durável (Caliente, Súbete); `parties` são as EDIÇÕES.
A mesma entidade aparece em dois módulos, e isso é de propósito:

- **Venues → aba Festas**: onde a marca se CADASTRA e se descreve — casa
  habitual, periodicidade, público e ticket típicos, abertura, situação, mais o
  DNA (conceito, posicionamento, público-alvo, identidade, tom).
- **Festas**: onde cada EDIÇÃO acontece — orçamento, runsheet, ingressos, P&L.

Quem duplicar cadastro de marca em Festas quebra a fonte única.

- **Importar junta, não renumera.** Festas avulsas de mesmo nome viram edições
  de uma marca só, numeradas por data, mas `COALESCE(edition_number, …)` mantém
  o número que a pessoa já tinha posto à mão.
- **`home_venue_id` é `ON DELETE SET NULL`**: a casa fecha, a marca fica.
- **Arquivar ≠ excluir.** A marca sai da lista e as edições seguem em Festas com
  tudo que têm — por isso `archived_at`, não `DELETE`.
- **Lista fixa de colunas (`SERIES_COLS`) é zona de defeito**: esquecer uma
  coluna nova ali faz o update ignorar o campo em silêncio, que foi exatamente o
  defeito do `updateSupplier`. Coluna nova em `party_series` → linha nova ali.

---

## 15. Marca: uma principal, várias versões

Logotipo e isótipo não são UM arquivo — são horizontal, empilhado, monocromático
branco, monocromático preto, reduzido. Como isso mora no Vistage:

- **A principal continua sozinha** em `logo_path` / `isotype_path`. É ela que o
  resto do app lê (o companion mobile puxa o isótipo em `mobileSync`), e é por
  isso que ela **não** virou lista: fonte única (§6). As outras moram em
  `artist_identity.mark_versions` (JSON `[{ mark, path, label, bg }]`).
- **Promover troca de lugar, não apaga.** "Tornar principal" manda a antiga de
  volta pra tira como versão. Substituir em silêncio o arquivo que estava em uso
  seria perda silenciosa.
- **Fundo é dado da versão, não do tema.** Uma marca monocromática branca some
  em card claro, e clarear o tema não resolve: quem é claro é o arquivo. Por
  isso cada versão guarda `bg` (auto / claro / escuro / xadrez), com **xadrez de
  padrão** — é como todo editor mostra transparência e lê igual nos dois temas.
- **Excluir versão confirma** (§9): apaga o arquivo do disco, desfazer não
  traria os bytes de volta.
- **Bytes viajam ou não existem.** `mark_versions` é coluna de objetos com
  caminho: sem a entrada em `FILE_PATH_JSON_OBJECT_COLS` (`src/lib/backup.ts`),
  o `.vistage` levaria o caminho e deixaria o arquivo pra trás — mesma armadilha
  que já pegou a galeria e as fontes.

---

## 16. Link pro registro, não pro módulo

Busca global, paleta de comandos e cards de mapa levam ao **registro**. Quem
monta a URL é `recordRoute` (`src/lib/entityLinks.ts`); quem a consome é a
página. Montar a mão em outro lugar duplica a regra e apodrece.

| Tipo | Rota | Quem recebe |
|---|---|---|
| gig · party · contact · track · venue · meeting · content · task · student · fan · idea | `/<módulo>?open=<id>` | a página do módulo |
| supplier | `/pessoas?supplier=<id>` | `PessoasPage` |
| class | `/aulas?aula=<id>` | `ClassesPage` |
| transaction | `/financeiro?lancamento=<id>` | `FinancePage` |
| equipment | `/financeiro?tab=equipment&item=<id>` | `EquipmentView` |
| equipment_wish | `/financeiro?tab=equipment&sub=wishlist&desejo=<id>` | `EquipmentView` troca a sub-aba, `WishlistView` abre |
| library_track | `/biblioteca?tab=musicas&faixa=<id>` | `Musicas` (rola até a linha e destaca) |
| note | `/biblioteca?tab=conhecimento&note=<id>` | `Conhecimento` |

- **`?open=` é a entidade principal da página.** Quem divide a página com outra
  entidade ganha nome próprio (`?aula=`, `?lancamento=`, `?item=`). Em /aulas o
  `open` é o ALUNO, não a aula; em /financeiro o registro principal é o
  lançamento.
- **O receptor observa `searchParams`, não só a montagem.** Com `[]`, chegar
  pelo link já estando na página não abre nada.
- **Nunca procure só na lista da tela.** Conteúdo, Ideias, Aulas e Financeiro
  carregam FILTRADOS (status, mês, categoria): sem busca por id, o link vira
  navegação muda justamente quando o registro está fora do filtro — e o sintoma
  é "a busca não funciona", não "o filtro escondeu".
- **Sem tela de detalhe, abrir é mostrar.** A Biblioteca de músicas é tabela
  virtualizada: o link rola até a linha, destaca por uns segundos e, se o
  filtro de texto esconder a faixa, limpa o filtro.
- **Consuma o parâmetro** (`setSearchParams` com `replace`) pra o F5 não
  reabrir o formulário. A exceção é quem só troca de aba e deixa o parâmetro
  pro componente de dentro, como `?desejo=`.

---

## Varreduras ativas (fazer, não só "quando tocar")

- **A.1 — "?"**: migrar helper texts impressos para ícone "?" por módulo, em passes
  pequenos (um módulo por commit). Manter na tela apenas mensagens de
  **estado** (vazio, "salve primeiro", contadores, erros) e **segurança** — essas
  não são explicação e não vão pro "?".
  - Feitos: **Aulas, Conteúdo, Reuniões** (o que sobrou nesses três é estado).
    Produção Musical já estava limpa (o que o grep acusa lá é tudo vazio).
  - Faltam, do maior pro menor: Configurações, Fã-clube, Festas, Dashboard, GIGs,
    Objetivos, Venues, Biblioteca, Financeiro, Foco, Ideias, e um resto de 1–2
    linhas em Pessoas, Produtividade, Revisão, Calendário, Carreira, CRM,
    Identidade, Insights.
  - Pra medir o que falta num módulo, procure parágrafo de prosa:
    `grep -rnE '<p[^>]*text-muted-foreground[^>]*>' src/modules/<mod> --include=*.tsx`
    e triagem manual (vazio/estado fica, explicação vai pro "?").
- **A.2 — urgência**: ✅ concluída. Desktop já consome `urgencyLevel` em tarefas,
  GIGs, festas (confirmações/checklists) e marketing; o mobile passou a consumir
  `mobile/src/lib/urgency.ts` com os mesmos limiares (antes pintava evento a ≤2
  dias contra 7 do desktop — a mesma GIG daqui a 5 dias era âmbar no PC e neutra
  no celular). Regras em §5; o que sobrou de vermelho/âmbar no `src` é categoria
  (linha do tempo, Foco) ou estado (badge de não-salvo), não prazo.
- **A.3 — salvamento**: garantir autosave ou aviso de não-salvo nos modais listados
  em §7.
