import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { toast } from "@/components/ui/toaster";
import { useUnsavedConfirm } from "@/lib/dirty";
import { onEnterSave } from "@/lib/formEnter";
import { createPartySeries, updatePartySeries } from "@/modules/parties/api";
import {
  SERIES_FREQUENCIES,
  SERIES_STATUSES,
  type PartySeries,
} from "@/modules/parties/types";
import type { Venue } from "../types";

// Cadastro da MARCA recorrente (Caliente, Súbete…). A entidade é a mesma
// `party_series` que a aba Festas já usa pras edições — aqui é o lugar de
// descrever a festa em si: onde acontece, de quanto em quanto tempo, quanto
// costuma levar de gente, e o DNA (conceito, posicionamento, público, tom).

const NONE = "__none__";

type Form = {
  name: string;
  status: string;
  frequency: string;
  home_venue_id: string;
  typical_capacity: string;
  typical_ticket: string;
  typical_start: string;
  instagram: string;
  conceito: string;
  posicionamento: string;
  publico_alvo: string;
  identidade_visual: string;
  tom_mensagem: string;
  notes: string;
};

function emptyForm(): Form {
  return {
    name: "", status: "Ativa", frequency: "", home_venue_id: NONE,
    typical_capacity: "", typical_ticket: "", typical_start: "", instagram: "",
    conceito: "", posicionamento: "", publico_alvo: "", identidade_visual: "",
    tom_mensagem: "", notes: "",
  };
}

function fromSeries(s: PartySeries): Form {
  return {
    name: s.name ?? "",
    status: s.status || "Ativa",
    frequency: s.frequency ?? "",
    home_venue_id: s.home_venue_id != null ? String(s.home_venue_id) : NONE,
    typical_capacity: s.typical_capacity != null ? String(s.typical_capacity) : "",
    typical_ticket: s.typical_ticket != null ? String(s.typical_ticket) : "",
    typical_start: s.typical_start ?? "",
    instagram: s.instagram ?? "",
    conceito: s.conceito ?? "",
    posicionamento: s.posicionamento ?? "",
    publico_alvo: s.publico_alvo ?? "",
    identidade_visual: s.identidade_visual ?? "",
    tom_mensagem: s.tom_mensagem ?? "",
    notes: s.notes ?? "",
  };
}

/** Número ou null — campo vazio é "não sei", não zero. */
function num(v: string): number | null {
  const n = Number(v.replace(",", "."));
  return v.trim() === "" || Number.isNaN(n) ? null : n;
}

export function SeriesForm({
  open,
  series,
  venues,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  series: PartySeries | null;
  venues: Venue[];
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<Form>(emptyForm);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const guard = useUnsavedConfirm(dirty);

  useEffect(() => {
    if (!open) return;
    setForm(series ? fromSeries(series) : emptyForm());
    setDirty(false);
  }, [open, series]);

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  }

  async function handleSave() {
    if (!form.name.trim()) {
      toast.error("A festa precisa de um nome.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        slug: null,
        conceito: form.conceito.trim() || null,
        posicionamento: form.posicionamento.trim() || null,
        publico_alvo: form.publico_alvo.trim() || null,
        identidade_visual: form.identidade_visual.trim() || null,
        tom_mensagem: form.tom_mensagem.trim() || null,
        home_venue_id: form.home_venue_id === NONE ? null : Number(form.home_venue_id),
        frequency: form.frequency || null,
        typical_capacity: num(form.typical_capacity),
        typical_ticket: num(form.typical_ticket),
        typical_start: form.typical_start.trim() || null,
        instagram: form.instagram.trim() || null,
        status: form.status,
        notes: form.notes.trim() || null,
      };
      if (series) await updatePartySeries({ id: series.id, ...payload });
      else await createPartySeries(payload);
      setDirty(false);
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(`Não consegui salvar: ${String(e)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => guard(v, () => onOpenChange(v))}>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-2xl"
        onKeyDown={onEnterSave(() => void handleSave())}
      >
        <DialogHeader>
          <DialogTitle>{series ? form.name || "Festa recorrente" : "Nova festa recorrente"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Nome</Label>
              <Input
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="Ex.: Caliente"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Situação</Label>
              <Select value={form.status} onValueChange={(v) => set("status", v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SERIES_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Periodicidade</Label>
              <Select
                value={form.frequency || NONE}
                onValueChange={(v) => set("frequency", v === NONE ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Não definida" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Não definida</SelectItem>
                  {SERIES_FREQUENCIES.map((f) => (
                    <SelectItem key={f} value={f}>
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label>Casa habitual</Label>
              <Select value={form.home_venue_id} onValueChange={(v) => set("home_venue_id", v)}>
                <SelectTrigger>
                  <SelectValue placeholder="Sem casa fixa" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem casa fixa</SelectItem>
                  {venues.map((v) => (
                    <SelectItem key={v.id} value={String(v.id)}>
                      {v.name}
                      {v.city ? ` · ${v.city}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Público típico</Label>
              <Input
                type="number"
                value={form.typical_capacity}
                onChange={(e) => set("typical_capacity", e.target.value)}
                placeholder="Ex.: 300"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Ticket típico (R$)</Label>
              <Input
                value={form.typical_ticket}
                onChange={(e) => set("typical_ticket", e.target.value)}
                placeholder="Ex.: 40"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Abertura</Label>
              <Input
                type="time"
                value={form.typical_start}
                onChange={(e) => set("typical_start", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Instagram</Label>
              <Input
                value={form.instagram}
                onChange={(e) => set("instagram", e.target.value)}
                placeholder="@caliente"
              />
            </div>
          </div>

          <div className="space-y-3 border-t pt-3">
            <p className="text-xs font-medium text-muted-foreground">
              O DNA da marca — o que não muda de edição pra edição
            </p>
            <div className="space-y-1.5">
              <Label>Conceito</Label>
              <AutoGrowTextarea
                value={form.conceito}
                onChange={(v) => set("conceito", v)}
                placeholder="O que essa festa é, em uma frase"
                rows={2}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Posicionamento</Label>
                <AutoGrowTextarea
                  value={form.posicionamento}
                  onChange={(v) => set("posicionamento", v)}
                  rows={2}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Público-alvo</Label>
                <AutoGrowTextarea
                  value={form.publico_alvo}
                  onChange={(v) => set("publico_alvo", v)}
                  rows={2}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Identidade visual</Label>
                <AutoGrowTextarea
                  value={form.identidade_visual}
                  onChange={(v) => set("identidade_visual", v)}
                  rows={2}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Tom da mensagem</Label>
                <AutoGrowTextarea
                  value={form.tom_mensagem}
                  onChange={(v) => set("tom_mensagem", v)}
                  rows={2}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Observações</Label>
              <AutoGrowTextarea value={form.notes} onChange={(v) => set("notes", v)} rows={2} />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => guard(false, () => onOpenChange(false))}>
            Cancelar
          </Button>
          <Button onClick={() => void handleSave()} disabled={saving}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
