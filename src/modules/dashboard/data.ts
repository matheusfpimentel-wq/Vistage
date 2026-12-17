import { listGigs } from "@/modules/gigs/api";
import type { Gig } from "@/modules/gigs/types";
import { listTasks, listUpcoming } from "@/modules/tasks/api";
import type { Task } from "@/modules/tasks/types";
import { listContent } from "@/modules/content/api";
import type { Content } from "@/modules/content/types";
import { loadFinanceInsights, type FinanceInsights } from "@/modules/finance/api";
import { listTracks } from "@/modules/music/api";
import type { TrackWithProject } from "@/modules/music/types";
import { listParties } from "@/modules/parties/api";
import type { PartyDeserialized } from "@/modules/parties/types";
import { listClasses } from "@/modules/classes/api";
import type { ClassSession } from "@/modules/classes/types";
import { listIdeas } from "@/modules/ideas/api";
import type { Idea } from "@/modules/ideas/types";

/**
 * Os dados da visão geral do Dashboard, num lugar só.
 *
 * Saíram da página quando o arranjo virou configurável: os cards novos
 * (próximas tarefas, compromissos, resumo de ideias, contagem regressiva) são
 * componentes próprios e precisavam do mesmo pacote de dados, sem puxar a
 * página inteira junto — importar `DashboardPage` de dentro de um card seria
 * um ciclo.
 */
export type DashData = {
  gigs: Gig[];
  fin: FinanceInsights;
  content: Content[];
  /** Tarefas com vencimento nos próximos 7 dias (lista curta da semana). */
  weekTasks: Task[];
  /** Todas as tarefas — o card de tarefa específica e o "em execução" precisam. */
  tasks: Task[];
  tracks: TrackWithProject[];
  parties: PartyDeserialized[];
  classes: ClassSession[];
  ideas: Idea[];
};

export async function loadDashData(): Promise<DashData> {
  const [gigs, fin, content, weekTasks, tasks, tracks, parties, classes, ideas] =
    await Promise.all([
      listGigs(),
      loadFinanceInsights(),
      listContent(),
      listUpcoming(50),
      listTasks(),
      listTracks(),
      listParties(),
      listClasses(),
      listIdeas(),
    ]);
  return { gigs, fin, content, weekTasks, tasks, tracks, parties, classes, ideas };
}
