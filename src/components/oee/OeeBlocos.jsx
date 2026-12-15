import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  LineChart,
  Line,
  Bar,
  BarChart,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
} from "recharts";
import { ArrowDownRight, ArrowUpRight, Minus, AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { META_KPIS, CATEGORIAS } from "../../utils/oeeMetrics";
import { COR, nf, pct, int, horas, statusCor } from "./formato";

export const Painel = ({ titulo, descricao, acao, children, className = "" }) => (
  <section className={`bg-white border border-slate-200 rounded-lg ${className}`}>
    {(titulo || acao) && (
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          {titulo && <h2 className="text-[15px] font-semibold text-slate-900">{titulo}</h2>}
          {descricao && <p className="text-[13px] text-slate-500 mt-0.5">{descricao}</p>}
        </div>
        {acao}
      </header>
    )}
    <div className="px-5 pb-5">{children}</div>
  </section>
);

export const Segmentado = ({ opcoes, valor, onChange, rotulo }) => (
  <div role="radiogroup" aria-label={rotulo} className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-[13px]">
    {opcoes.map((o) => {
      const ativo = o.valor === valor;
      return (
        <button
          key={o.valor}
          type="button"
          role="radio"
          aria-checked={ativo}
          onClick={() => onChange(o.valor)}
          className={`px-3 py-1 rounded-[5px] font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0C2D69] ${
            ativo ? "bg-[#0C2D69] text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          {o.rotulo}
        </button>
      );
    })}
  </div>
);

// ── indicadores ─────────────────────────────────────────────
const Delta = ({ atual, anterior }) => {
  if (atual == null || anterior == null) {
    return <span className="text-[13px] text-slate-500">sem base no período anterior</span>;
  }
  const d = atual - anterior;
  const igual = Math.abs(d) < 0.05;
  const Icone = igual ? Minus : d > 0 ? ArrowUpRight : ArrowDownRight;
  const cor = igual ? COR.suave : d > 0 ? COR.bom : COR.ruim;
  return (
    <span className="inline-flex items-center gap-1 text-[13px] font-medium" style={{ color: cor }}>
      <Icone size={15} strokeWidth={2.25} aria-hidden />
      {igual ? "estável" : `${d > 0 ? "+" : "−"}${nf(Math.abs(d))} p.p.`}
      <span className="font-normal text-slate-500">vs período anterior</span>
    </span>
  );
};

const Medidor = ({ valor, meta }) => {
  const v = Math.max(0, Math.min(100, Number(valor) || 0));
  return (
    <div className="relative h-1.5 rounded-full bg-slate-100 mt-3" aria-hidden>
      {valor != null && (
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${v}%`, background: statusCor(valor, meta) }} />
      )}
      <div className="absolute -top-1 -bottom-1 w-[2px] bg-slate-900" style={{ left: `calc(${meta}% - 1px)` }} title={`Meta ${meta}%`} />
    </div>
  );
};

export const FaixaIndicadores = ({ total, anterior, notaPerformance }) => {
  const itens = [
    { chave: "oee", rotulo: "OEE", meta: META_KPIS.oeeGlobal, valor: total.oee, ant: anterior.oee, nota: total.oee == null ? "depende da performance" : "D × P × Q" },
    { chave: "disponibilidade", rotulo: "Disponibilidade", meta: META_KPIS.disponibilidade, valor: total.disponibilidade, ant: anterior.disponibilidade, nota: `${horas(total.operandoMin)} rodando de ${horas(total.planejadoMin)} planejadas` },
    { chave: "performance", rotulo: "Performance", meta: META_KPIS.performance, valor: total.performance, ant: anterior.performance, nota: notaPerformance },
    { chave: "qualidade", rotulo: "Qualidade", meta: META_KPIS.qualidade, valor: total.qualidade, ant: anterior.qualidade, nota: total.refugoRetrabalho > 0 ? `${int(total.refugoRetrabalho)} peças de refugo/retrabalho` : "sem refugo ou retrabalho" },
  ];
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden">
      {itens.map((i) => (
        <div key={i.chave} className="bg-white px-5 py-4 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-slate-700">{i.rotulo}</h3>
            <span className="text-[12px] text-slate-500 tabular-nums">meta {i.meta}%</span>
          </div>
          <p className="mt-1 text-[34px] leading-none font-semibold tracking-tight tabular-nums" style={{ color: i.valor == null ? COR.suave : COR.tinta }}>
            {pct(i.valor)}
          </p>
          <Medidor valor={i.valor} meta={i.meta} />
          <div className="mt-3 flex flex-col gap-0.5">
            <Delta atual={i.valor} anterior={i.ant} />
            <span className="text-[12px] text-slate-500 truncate" title={i.nota}>{i.nota}</span>
          </div>
        </div>
      ))}
    </div>
  );
};

// ── tendência ───────────────────────────────────────────────
const METRICAS_TENDENCIA = [
  { valor: "disponibilidade", rotulo: "Disponibilidade", meta: META_KPIS.disponibilidade, unidade: "%" },
  { valor: "oee", rotulo: "OEE", meta: META_KPIS.oeeGlobal, unidade: "%" },
  { valor: "qualidade", rotulo: "Qualidade", meta: META_KPIS.qualidade, unidade: "%" },
  { valor: "perdasMin", rotulo: "Perdas (h)", meta: null, unidade: "h" },
];

const media = (arr) => {
  const v = arr.filter((x) => x != null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export const Tendencia = ({ semanas }) => {
  const [metrica, setMetrica] = useState("disponibilidade");
  const def = METRICAS_TENDENCIA.find((m) => m.valor === metrica);
  const dados = semanas.map((s) => ({ ...s, y: metrica === "perdasMin" ? (s.perdasMin ? s.perdasMin / 60 : null) : s[metrica] }));
  const ult4 = media(dados.slice(-4).map((d) => d.y));
  const ant4 = media(dados.slice(-8, -4).map((d) => d.y));
  const dif = ult4 != null && ant4 != null ? ult4 - ant4 : null;
  const melhorou = dif == null ? null : metrica === "perdasMin" ? dif < 0 : dif > 0;
  const periodo = dados.filter((d) => d.noPeriodo);
  const temDado = dados.some((d) => d.y != null);

  const resumo =
    dif == null ? (
      "Sem semanas suficientes para comparar."
    ) : (
      <>
        Últimas 4 semanas:{" "}
        <strong className="text-slate-900 tabular-nums">
          {def.unidade === "%" ? pct(ult4) : `${nf(ult4)} h/sem.`}
        </strong>{" "}
        <span style={{ color: Math.abs(dif) < 0.05 ? COR.suave : melhorou ? COR.bom : COR.ruim }} className="font-medium">
          {Math.abs(dif) < 0.05 ? "estável" : `${melhorou ? "melhorou" : "piorou"} ${nf(Math.abs(dif))} ${def.unidade === "%" ? "p.p." : "h"}`}
        </span>{" "}
        em relação às 4 anteriores.
      </>
    );

  return (
    <Painel
      titulo="Estamos melhorando?"
      descricao={resumo}
      acao={<Segmentado rotulo="Indicador da tendência" opcoes={METRICAS_TENDENCIA} valor={metrica} onChange={setMetrica} />}
    >
      <div className="h-64">
        {!temDado ? (
          <div className="h-full grid place-items-center text-sm text-slate-500">Sem apontamentos nas últimas semanas.</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={dados} margin={{ top: 12, right: 12, left: -8, bottom: 0 }}>
              <CartesianGrid stroke={COR.linha} vertical={false} />
              {periodo.length > 0 && (
                <ReferenceArea x1={periodo[0].label} x2={periodo[periodo.length - 1].label} fill={COR.marcaClaro} fillOpacity={0.7} ifOverflow="extendDomain" />
              )}
              <XAxis dataKey="label" tick={{ fontSize: 12, fill: COR.suave }} tickLine={false} axisLine={{ stroke: COR.linha }} />
              <YAxis
                tick={{ fontSize: 12, fill: COR.suave }}
                tickLine={false}
                axisLine={false}
                width={44}
                domain={def.unidade === "%" ? [(min) => Math.max(0, Math.floor((min - 10) / 10) * 10), 100] : [0, "auto"]}
                tickFormatter={(v) => (def.unidade === "%" ? `${v}%` : `${v}h`)}
              />
              {def.meta != null && (
                <ReferenceLine y={def.meta} stroke={COR.tinta} strokeDasharray="4 4" label={{ value: `meta ${def.meta}%`, position: "insideTopRight", fontSize: 11, fill: COR.texto }} />
              )}
              <Tooltip
                cursor={{ stroke: COR.suave, strokeDasharray: "3 3" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload;
                  return (
                    <div className="bg-white border border-slate-200 rounded-md shadow-[0_4px_16px_rgba(15,23,42,0.12)] px-3 py-2 text-[12px]">
                      <div className="text-slate-500">Semana de {p.inicio.split("-").reverse().join("/")}</div>
                      <div className="text-slate-900 font-semibold tabular-nums">
                        {def.rotulo}: {def.unidade === "%" ? pct(p.y) : `${nf(p.y)} h`}
                      </div>
                      <div className="text-slate-500 tabular-nums">{int(p.pecas)} peças</div>
                    </div>
                  );
                }}
              />
              <Line type="monotone" dataKey="y" stroke={COR.marca} strokeWidth={2.5} dot={{ r: 3, fill: COR.marca, strokeWidth: 0 }} activeDot={{ r: 5 }} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
      <p className="mt-2 text-[12px] text-slate-500">Área sombreada: semanas do período selecionado.</p>
    </Painel>
  );
};

// ── ranking por setor / equipamento ─────────────────────────
const CelulaPct = ({ v, meta }) => (
  <td className="px-3 py-2 text-right tabular-nums font-medium" style={{ color: statusCor(v, meta) }}>
    {pct(v)}
  </td>
);

const BarraDisp = ({ v }) => (
  <td className="px-3 py-2">
    <div className="flex items-center gap-2 justify-end">
      <div className="relative w-24 h-1.5 bg-slate-100 rounded-full hidden md:block" aria-hidden>
        {v != null && <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, v)}%`, background: statusCor(v, META_KPIS.disponibilidade) }} />}
        <div className="absolute -top-0.5 -bottom-0.5 w-px bg-slate-900" style={{ left: `${META_KPIS.disponibilidade}%` }} />
      </div>
      <span className="tabular-nums font-semibold w-14 text-right" style={{ color: statusCor(v, META_KPIS.disponibilidade) }}>{pct(v)}</span>
    </div>
  </td>
);

export const RankingSetores = ({ porSetor, porMaquina, selecionada, onSelecionar }) => {
  const [fechados, setFechados] = useState(() => new Set());
  const grupos = useMemo(
    () =>
      porSetor.map((s) => ({
        ...s,
        maquinas: porMaquina.filter((m) => m.setor === s.setor),
      })).sort((a, b) => (a.disponibilidade ?? 101) - (b.disponibilidade ?? 101)),
    [porSetor, porMaquina]
  );
  const alternar = (setor) =>
    setFechados((prev) => {
      const n = new Set(prev);
      if (n.has(setor)) n.delete(setor); else n.add(setor);
      return n;
    });

  return (
    <Painel titulo="Onde está a perda" descricao="Setores e equipamentos ordenados pela pior disponibilidade. Clique num equipamento para filtrar a tela.">
      <div className="overflow-x-auto -mx-5">
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="text-left text-[12px] text-slate-500 border-y border-slate-200 bg-slate-50">
              <th className="px-5 py-2 font-medium">Setor / equipamento</th>
              <th className="px-3 py-2 font-medium text-right">Disponibilidade</th>
              <th className="px-3 py-2 font-medium text-right">Perf.</th>
              <th className="px-3 py-2 font-medium text-right">Qual.</th>
              <th className="px-3 py-2 font-medium text-right">OEE</th>
              <th className="px-3 py-2 font-medium text-right">Peças</th>
              <th className="px-3 py-2 font-medium text-right">Perdas</th>
              <th className="px-3 py-2 pr-5 font-medium">Maior perda</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const aberto = !fechados.has(g.setor);
              return (
                <React.Fragment key={g.setor}>
                  <tr className="border-b border-slate-200 bg-white">
                    <td className="px-5 py-2.5">
                      <button
                        type="button"
                        onClick={() => alternar(g.setor)}
                        aria-expanded={aberto}
                        className="inline-flex items-center gap-1.5 font-semibold text-slate-900 hover:text-[#0C2D69] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0C2D69] rounded"
                      >
                        {aberto ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
                        {g.setor}
                        <span className="font-normal text-slate-500">· {g.maquinas.length}</span>
                      </button>
                    </td>
                    <BarraDisp v={g.disponibilidade} />
                    <CelulaPct v={g.performance} meta={META_KPIS.performance} />
                    <CelulaPct v={g.qualidade} meta={META_KPIS.qualidade} />
                    <CelulaPct v={g.oee} meta={META_KPIS.oeeGlobal} />
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-slate-900">{int(g.pecas)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-slate-900">{horas(g.perdasMin)}</td>
                    <td className="px-3 py-2 pr-5" />
                  </tr>
                  {aberto &&
                    g.maquinas.map((m) => {
                      const sel = selecionada === m.key;
                      return (
                        <tr
                          key={m.key}
                          onClick={() => onSelecionar(sel ? "" : m.key, m.setor)}
                          className={`border-b border-slate-100 cursor-pointer transition-colors duration-150 ${sel ? "bg-[#E8EDF6]" : "hover:bg-slate-50"}`}
                        >
                          <td className="pl-11 pr-3 py-2 text-slate-800">
                            <button type="button" className="text-left hover:underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0C2D69] rounded" aria-pressed={sel}>
                              {m.nome}
                            </button>
                          </td>
                          <BarraDisp v={m.disponibilidade} />
                          <CelulaPct v={m.performance} meta={META_KPIS.performance} />
                          <CelulaPct v={m.qualidade} meta={META_KPIS.qualidade} />
                          <CelulaPct v={m.oee} meta={META_KPIS.oeeGlobal} />
                          <td className="px-3 py-2 text-right tabular-nums text-slate-700">{int(m.pecas)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-700">{horas(m.perdasMin)}</td>
                          <td className="px-3 py-2 pr-5 text-slate-600 max-w-[16rem] truncate" title={m.principalPerda?.motivo}>
                            {m.principalPerda ? `${m.principalPerda.motivo} · ${horas(m.principalPerda.duracao)}` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </Painel>
  );
};

// ── tempo e motivos ─────────────────────────────────────────
export const ComposicaoTempo = ({ total }) => {
  const partes = ["TU", "PP", "IND", "RET"].map((k) => ({ k, min: total.minutos[k] || 0 }));
  const soma = partes.reduce((a, p) => a + p.min, 0) || 1;
  return (
    <div>
      <div className="flex h-3 rounded-full overflow-hidden bg-slate-100" role="img" aria-label="Composição do tempo apontado">
        {partes.map((p) => (p.min > 0 ? <div key={p.k} style={{ width: `${(p.min / soma) * 100}%`, background: COR[p.k] }} /> : null))}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-[13px]">
        {partes.map((p) => (
          <div key={p.k} className="flex items-center justify-between gap-3">
            <dt className="flex items-center gap-2 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: COR[p.k] }} aria-hidden />
              {CATEGORIAS[p.k].label}
            </dt>
            <dd className="tabular-nums text-slate-900 font-medium">
              {horas(p.min)} <span className="text-slate-500 font-normal">· {nf((p.min / soma) * 100, 0)}%</span>
            </dd>
          </div>
        ))}
      </dl>
      {total.velocidadeReduzidaMin > 0 && (
        <p className="mt-3 text-[12px] text-slate-500">
          Dentro do tempo utilizado, {horas(total.velocidadeReduzidaMin)} foram em velocidade reduzida.
        </p>
      )}
    </div>
  );
};

export const MotivosPerda = ({ pareto, totalPerdas, onAbrir }) => {
  const max = pareto[0]?.duracao || 1;
  if (!pareto.length) return <p className="text-sm text-slate-500 py-6 text-center">Nenhuma perda apontada no período.</p>;
  return (
    <ol className="flex flex-col gap-1">
      {pareto.map((p) => (
        <li key={p.codigo}>
          <button
            type="button"
            onClick={() => onAbrir(p)}
            className="w-full text-left rounded-md px-2 py-1.5 -mx-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0C2D69] transition-colors duration-150"
          >
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="text-slate-800 truncate">{p.motivo}</span>
              <span className="tabular-nums text-slate-900 font-medium shrink-0">
                {horas(p.duracao)}
                <span className="text-slate-500 font-normal"> · {totalPerdas > 0 ? nf((p.duracao / totalPerdas) * 100, 0) : 0}%</span>
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-slate-100">
              <div className="h-full rounded-full" style={{ width: `${(p.duracao / max) * 100}%`, background: COR[p.categoria] }} />
            </div>
          </button>
        </li>
      ))}
    </ol>
  );
};

// ── produção diária e janela por hora ───────────────────────
export const ProducaoDiaria = ({ diario, modo, diaSelecionado, onDia }) => {
  const chave = modo === "pieces" ? "pieces" : "weightKg";
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={diario} margin={{ top: 16, right: 8, left: -4, bottom: 0 }}>
          <CartesianGrid stroke={COR.linha} vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: COR.suave }} tickLine={false} axisLine={{ stroke: COR.linha }} interval="preserveStartEnd" minTickGap={8} />
          <YAxis yAxisId="q" tick={{ fontSize: 11, fill: COR.suave }} tickLine={false} axisLine={false} width={52} tickFormatter={(v) => int(v)} />
          <YAxis yAxisId="d" orientation="right" domain={[0, 100]} tick={{ fontSize: 11, fill: COR.suave }} tickLine={false} axisLine={false} width={38} tickFormatter={(v) => `${v}%`} />
          <Tooltip
            cursor={{ fill: "rgba(12,45,105,0.06)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload;
              return (
                <div className="bg-white border border-slate-200 rounded-md shadow-[0_4px_16px_rgba(15,23,42,0.12)] px-3 py-2 text-[12px] tabular-nums">
                  <div className="text-slate-500">{p.date.split("-").reverse().join("/")}</div>
                  <div className="text-slate-900 font-semibold">{int(p.pieces)} peças · {int(p.weightKg)} kg</div>
                  <div className="text-slate-600">Disponibilidade {pct(p.disponibilidade)} · perdas {horas(p.perdasMin)}</div>
                </div>
              );
            }}
          />
          <Bar yAxisId="q" dataKey={chave} radius={[3, 3, 0, 0]} onClick={(d) => onDia(d?.payload || d)} className="cursor-pointer">
            {diario.map((d) => (
              <Cell key={d.date} fill={COR.marca} fillOpacity={diaSelecionado && d.date !== diaSelecionado ? 0.3 : 0.9} />
            ))}
          </Bar>
          <Line yAxisId="d" type="monotone" dataKey="disponibilidade" stroke={COR.atencao} strokeWidth={2} dot={false} connectNulls />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
};

export const JanelaHoraria = ({ janela, pico }) => {
  if (!janela.some((j) => j.duracao > 0)) {
    return <p className="text-sm text-slate-500 py-6 text-center">Nenhuma perda com horário no período.</p>;
  }
  return (
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={janela} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
          <CartesianGrid stroke={COR.linha} vertical={false} />
          <XAxis dataKey="slot" tick={{ fontSize: 11, fill: COR.suave }} tickLine={false} axisLine={{ stroke: COR.linha }} tickFormatter={(s) => s.slice(0, 2)} interval={1} />
          <YAxis tick={{ fontSize: 11, fill: COR.suave }} tickLine={false} axisLine={false} width={44} tickFormatter={(v) => (v >= 60 ? `${Math.round(v / 60)}h` : `${v}m`)} />
          <Tooltip
            cursor={{ fill: "rgba(12,45,105,0.06)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload;
              return (
                <div className="bg-white border border-slate-200 rounded-md shadow-[0_4px_16px_rgba(15,23,42,0.12)] px-3 py-2 text-[12px] tabular-nums">
                  <div className="text-slate-500">Início entre {p.slot} e {p.slot.slice(0, 2)}:59</div>
                  <div className="text-slate-900 font-semibold">{horas(p.duracao)} de perda · {p.ocorrencias} apontamento(s)</div>
                </div>
              );
            }}
          />
          <Bar dataKey="duracao" radius={[3, 3, 0, 0]}>
            {janela.map((j) => (
              <Cell key={j.slot} fill={j.slot === pico.slot ? COR.pico : COR.barra} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

// ── alertas de dado ─────────────────────────────────────────
export const AlertasDados = ({ alertas }) => {
  const [aberto, setAberto] = useState(false);
  if (!alertas?.total) return null;
  const grupos = [
    { titulo: "Apontamentos com data futura (fora da conta)", itens: alertas.futuros.map((a) => `${a.maquina} · ${a.data.split("-").reverse().join("/")} · ${a.registros} registro(s)`) },
    { titulo: "Horário de fim antes do início (digitado invertido)", itens: alertas.invertidos.map((a) => `${a.maquina} · ${a.data.split("-").reverse().join("/")} · ${a.inicio} → ${a.fim}`) },
    { titulo: "Apontamentos sobrepostos no mesmo dia", itens: alertas.sobreposicoes.map((a) => `${a.maquina} · ${a.data.split("-").reverse().join("/")} · ${a.ocorrencias} sobreposição(ões)`) },
    { titulo: "Mais de 24h apontadas num dia", itens: alertas.excesso.map((a) => `${a.maquina} · ${a.data.split("-").reverse().join("/")} · ${horas(a.minutos)}`) },
    { titulo: "Produção sem nenhum apontamento de tempo", itens: alertas.prodSemApont },
  ].filter((g) => g.itens.length);

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/70">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className="w-full flex items-center gap-2 px-4 py-2.5 text-left text-[13px] text-amber-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700 rounded-lg"
      >
        <AlertTriangle size={16} className="shrink-0 text-amber-700" aria-hidden />
        <span>
          <strong className="font-semibold">{alertas.total} inconsistências</strong> nos apontamentos do Access neste filtro. Corrigir no Access melhora a precisão.
        </span>
        <span className="ml-auto inline-flex items-center gap-1 font-medium text-amber-800">
          {aberto ? "Ocultar" : "Ver quais"}
          {aberto ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
        </span>
      </button>
      {aberto && (
        <div className="px-4 pb-4 grid gap-4 md:grid-cols-2">
          {grupos.map((g) => (
            <div key={g.titulo}>
              <h4 className="text-[12px] font-semibold text-amber-900">{g.titulo}</h4>
              <ul className="mt-1 text-[12px] text-amber-950/80 space-y-0.5 max-h-40 overflow-y-auto tabular-nums">
                {g.itens.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
