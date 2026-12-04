import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Notice, NumField, PageHeader, Panel, Stat } from "@/components/voltara/ui";
import { calibrate, forecastMonth } from "@/lib/voltara/calc";
import { currentMonthKey, kwh, money } from "@/lib/voltara/format";
import { adjustSimulatedUsage } from "@/lib/voltara/simulation";
import { useVoltara } from "@/lib/voltara/store";

export const Route = createFileRoute("/simulador")({
  head: () => ({ meta: [
    { title: "Simulador — Voltara" },
    { name: "description", content: "Compare cenários de consumo com seus próprios aparelhos." },
  ] }),
  component: Simulator,
});

function Simulator() {
  const state = useVoltara();
  const [deviceId, setDeviceId] = useState("");
  const [usagePercent, setUsagePercent] = useState(0);
  const [tariffPercent, setTariffPercent] = useState(0);
  const [newDevice, setNewDevice] = useState(false);
  const [newWatts, setNewWatts] = useState(0);
  const [newHours, setNewHours] = useState(0);
  const available = state.appliances.filter(a => a.enabled);
  const selected = available.find(a => a.id === deviceId);
  const month = currentMonthKey();
  const residualPerDay = calibrate(state).residualPerDay;
  const baseline = forecastMonth(state, month, { residualPerDay });
  const appliances = available.map(a => a.id === selected?.id ? adjustSimulatedUsage(a, usagePercent) : a);
  if (newDevice && newWatts > 0 && newHours > 0) {
    appliances.push({
      id: "simulation-only", name: "Aparelho hipotético", icon: "plug", kind: "power",
      watts: newWatts, hoursPerDay: newHours, daysPerWeek: 7, enabled: true, uncertainty: 0.25,
    });
  }
  const hasTariff = state.settings.tariff > 0;
  const scenario = forecastMonth({
    ...state,
    settings: { ...state.settings, tariff: hasTariff ? state.settings.tariff * (1 + tariffPercent / 100) : 0 },
    appliances,
  }, month, { residualPerDay });
  const hasData = baseline.kwh > 0 || scenario.kwh > 0 || state.settings.fixedCharges > 0;
  const difference = scenario.cost - baseline.cost;
  const canCompareMoney = hasTariff && hasData;

  function reset() {
    setDeviceId(""); setUsagePercent(0); setTariffPercent(0);
    setNewDevice(false); setNewWatts(0); setNewHours(0);
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Simulador" subtitle="Compare cenários sem alterar os aparelhos ou hábitos salvos." action={
        <Button variant="outline" onClick={reset}><RotateCcw className="mr-2 size-4" /> Restaurar cenário</Button>
      } />
      <Notice>A parcela desconhecida permanece fixa para não esconder uma possível economia. Os resultados são estimativas.</Notice>
      {!hasTariff && <Notice><Link to="/configuracoes" className="underline">Informe sua tarifa</Link> para comparar valores em reais.</Notice>}
      <div className="grid gap-3 md:grid-cols-3">
        <Stat label="Previsão atual" value={canCompareMoney ? money(baseline.cost) : "—"} sub={hasData ? kwh(baseline.kwh) : "Sem dados de consumo"} />
        <Stat label="Novo cenário" value={canCompareMoney ? money(scenario.cost) : "—"} sub={hasData ? kwh(scenario.kwh) : "Sem dados de consumo"} />
        <Stat label={difference > 0 ? "Aumento estimado" : "Economia estimada"} value={canCompareMoney ? money(Math.abs(difference)) : "—"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Simular com seus aparelhos">
          <div className="space-y-4">
            {available.length ? <div className="space-y-2">
              <Label htmlFor="simulation-appliance">Aparelho ativo</Label>
              <select id="simulation-appliance" value={selected?.id ?? ""} className="h-11 w-full rounded-lg border bg-background px-3"
                onChange={e => { setDeviceId(e.target.value); setUsagePercent(0); }}>
                <option value="">Selecione um aparelho</option>
                {available.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div> : <p className="text-sm text-muted-foreground">Nenhum aparelho ativo. <Link to="/aparelhos" className="underline">Configure seus aparelhos</Link> ou teste um cenário hipotético.</p>}
            {selected && <NumField label={selected.kind === "power" ? "Variação nas horas de uso" : selected.kind === "perUse" ? "Variação na frequência de uso" : "Variação no consumo mensal"}
              value={usagePercent} min={-100} max={100} step={5} unit="%" onChange={setUsagePercent} />}
            {hasTariff && <NumField label="Variação da tarifa" value={tariffPercent} min={-50} max={100} step={5} unit="%" onChange={setTariffPercent} />}
          </div>
        </Panel>
        <Panel title="Adicionar aparelho hipotético">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="new-appliance">Incluir na simulação</Label>
            <Switch id="new-appliance" checked={newDevice} onCheckedChange={setNewDevice} />
          </div>
          {newDevice && <div className="mt-4 space-y-4">
            <NumField label="Potência do aparelho" unit="W" min={0} max={20000} step={5} value={newWatts} onChange={setNewWatts} />
            <NumField label="Horas ligadas por dia" unit="h" min={0} max={24} step={0.5} value={newHours} onChange={setNewHours} />
            <p className="text-xs text-muted-foreground">Considerado ligado todos os dias. Não é incluído no seu perfil.</p>
          </div>}
        </Panel>
      </div>
    </div>
  );
}
