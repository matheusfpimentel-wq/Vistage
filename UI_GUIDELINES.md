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
  `src/lib/urgency.ts` — `vencido` (alerta/vermelho), `proximo` (âmbar), `ok`
  (neutro), com limiar default configurável por contexto (ex.: 48h GIG/prep,
  7 dias confirmações de festa).
- Ao renderizar um prazo, use `urgencyOf(date, { doneOrResolved, horizonDays })` +
  `urgencyClass(u)` em vez de recalcular datas e escolher cores na mão.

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
- Aplica-se a: modal de festa (todas as abas), Editar GIG, Editar track, Reuniões.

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
- **Filtro avançado continua atrás do botão "Filtros"**, numa janela — não
  espalhado pela barra. O contador de filtros ativos (`filtersActiveCount`) é o
  que avisa que há filtro ligado sem precisar abrir.
- **Nada de controle solto fora do `ModuleToolbar`.** Módulo que precisa de um
  controle novo passa por `leftControls`; se não couber lá, é sinal de que ele é
  filtro e pertence à janela de Filtros.

---

## 11. Tabelas: clique, clique duplo e botão direito

As cinco tabelas de linha (GIGs, Músicas, Festas, Financeiro, Venues) usam o
MESMO contrato de interação. Tabela nova segue este, não inventa outro.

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
- **Card de leitura sai das próprias colunas.** "Exibir card" monta os campos a
  partir de `header` + `cell` da tabela (`src/lib/rowMenu.tsx`). Coluna nova
  aparece no card sozinha; visualizador escrito à mão por módulo vira dois
  lugares pra esquecer de atualizar.

---

## Varreduras ativas (fazer, não só "quando tocar")

- **A.1 — "?"**: migrar helper texts impressos para ícone "?" por módulo, em passes
  pequenos (um módulo por commit): GIGs, Produção Musical, Aulas, Conteúdo,
  Reuniões, Configurações. Manter na tela apenas mensagens de estado/segurança.
- **A.2 — urgência**: substituir cores/limiares locais pelos tokens de
  `src/lib/urgency.ts` em tarefas (desktop e mobile), prep/debrief de GIGs,
  confirmações/formalidades de festas e peças/ações de marketing.
- **A.3 — salvamento**: garantir autosave ou aviso de não-salvo nos modais listados
  em §7.
