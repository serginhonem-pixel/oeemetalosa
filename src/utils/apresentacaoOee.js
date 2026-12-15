// Apresentação PPTX do OEE — mesmo cálculo e mesma linguagem visual da tela.
// Ordem: capa → visão geral (tendência) → 1 slide por equipamento (por setor)
//        → resumo por setor/equipamento → inconsistências do Access.

import { computeOeeMetrics, META_KPIS, CATEGORIAS } from "./oeeMetrics";
import { COR as CORES, nf, pct, int, horas, statusCor } from "../components/oee/formato";

const h = (c) => c.replace("#", "");
const C = Object.fromEntries(Object.entries(CORES).map(([k, v]) => [k, h(v)]));
const FONTE = "Calibri";
const W = 13.333;
const M = 0.45;
const CW = W - 2 * M;
const LOGO_RATIO = 2221 / 442;

const dataBR = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const truncar = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const corStatus = (v, meta) => h(statusCor(v, meta));

export const montarApresentacaoOee = async ({
  PptxGenJS,
  historicoProducaoReal = [],
  historicoParadas = [],
  estrutura,
  inicioISO,
  fimISO,
  filtro = {},
  velocidadeMpm,
  capacidadeDiaria,
  turnoHoras,
  atualizadoEm = "",
  logo = { azul: "/brand/metalosa-logo.png", branco: "/brand/metalosa-logo-branco.png" },
}) => {
  const calc = (f) =>
    computeOeeMetrics({
      historicoProducaoReal,
      historicoParadas,
      estrutura,
      inicioISO,
      fimISO,
      filtro: f,
      velocidadeMpm,
      capacidadeDiaria,
      turnoHoras,
    });

  const geral = calc(filtro);
  if (geral.total.apontadoMin === 0 && geral.total.pecas === 0) return null;

  const prs = new PptxGenJS();
  prs.layout = "LAYOUT_WIDE";
  prs.title = "OEE — Metalosa";
  prs.author = "Metalosa · PCP";

  const periodo = `${dataBR(geral.inicioISO)} a ${dataBR(geral.fimISO)}`;
  const maqSel = filtro.maquinaKey ? estrutura.maquinas.find((m) => m.key === filtro.maquinaKey) : null;
  const escopo = maqSel ? maqSel.nome : filtro.setor ? `Setor ${filtro.setor}` : "Todos os setores";
  const gerado = new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  let pagina = 0;

  const t = (sl, text, o) => sl.addText(text, { fontFace: FONTE, color: C.tinta, margin: 0, valign: "top", ...o });
  const caixa = (sl, x, y, w, hh, fill = "FFFFFF") =>
    sl.addShape(prs.ShapeType.rect, { x, y, w, h: hh, fill: { color: fill }, line: { color: C.linha, width: 0.75 } });
  const linhaV = (sl, x, y, hh) => sl.addShape(prs.ShapeType.line, { x, y, w: 0, h: hh, line: { color: C.linha, width: 0.75 } });

  const cabecalho = (sl, titulo, subtitulo) => {
    sl.background = { color: "F4F6F9" };
    sl.addShape(prs.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.78, fill: { color: "FFFFFF" }, line: { type: "none" } });
    sl.addShape(prs.ShapeType.line, { x: 0, y: 0.78, w: W, h: 0, line: { color: C.linha, width: 0.75 } });
    sl.addImage({ path: logo.azul, x: M, y: 0.27, w: 0.24 * LOGO_RATIO, h: 0.24 });
    linhaV(sl, M + 0.24 * LOGO_RATIO + 0.22, 0.2, 0.38);
    const xT = M + 0.24 * LOGO_RATIO + 0.44;
    t(sl, titulo, { x: xT, y: 0.14, w: 8.2, h: 0.32, fontSize: 17, bold: true });
    t(sl, subtitulo, { x: xT, y: 0.46, w: 8.2, h: 0.22, fontSize: 10, color: C.suave });
    t(sl, periodo, { x: W - M - 3.2, y: 0.26, w: 3.2, h: 0.26, fontSize: 11, color: C.texto, align: "right" });
  };
  const rodape = (sl) => {
    pagina += 1;
    t(sl, `Dados do Access${atualizadoEm ? ` atualizados em ${new Date(atualizadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : ""} · gerado em ${gerado}`, {
      x: M, y: 7.16, w: CW - 1, h: 0.2, fontSize: 8, color: C.suave,
    });
    t(sl, String(pagina), { x: W - M - 1, y: 7.16, w: 1, h: 0.2, fontSize: 8, color: C.suave, align: "right" });
  };

  const eixos = {
    catAxisLabelFontFace: FONTE,
    valAxisLabelFontFace: FONTE,
    catAxisLabelColor: C.suave,
    valAxisLabelColor: C.suave,
    catAxisLineShow: true,
    catAxisLineColor: C.linha,
    valAxisLineShow: false,
    valGridLine: { color: "E9EDF2", style: "solid", size: 0.5 },
    showLegend: false,
    dataLabelFontFace: FONTE,
  };

  // Faixa de 4 indicadores (mesma da tela): painel único com divisórias.
  const faixaIndicadores = (sl, total, anterior, y, hh = 1.35) => {
    const itens = [
      ["OEE", total.oee, anterior.oee, META_KPIS.oeeGlobal],
      ["Disponibilidade", total.disponibilidade, anterior.disponibilidade, META_KPIS.disponibilidade],
      ["Performance", total.performance, anterior.performance, META_KPIS.performance],
      ["Qualidade", total.qualidade, anterior.qualidade, META_KPIS.qualidade],
    ];
    caixa(sl, M, y, CW, hh);
    const cw = CW / 4;
    itens.forEach(([rot, v, ant, meta], i) => {
      const x = M + i * cw;
      if (i) linhaV(sl, x, y, hh);
      t(sl, rot, { x: x + 0.22, y: y + 0.14, w: cw - 1.4, h: 0.22, fontSize: 11, bold: true, color: C.texto });
      t(sl, `meta ${meta}%`, { x: x + cw - 1.3, y: y + 0.14, w: 1.1, h: 0.22, fontSize: 9.5, color: C.suave, align: "right" });
      t(sl, pct(v), { x: x + 0.22, y: y + 0.4, w: cw - 0.4, h: 0.5, fontSize: 28, bold: true, color: v == null ? C.suave : C.tinta });
      // medidor com marca da meta
      const bx = x + 0.22, bw = cw - 0.44, by = y + 0.96;
      sl.addShape(prs.ShapeType.rect, { x: bx, y: by, w: bw, h: 0.06, fill: { color: "EEF1F5" }, line: { type: "none" } });
      if (v != null) sl.addShape(prs.ShapeType.rect, { x: bx, y: by, w: Math.max(0.02, (bw * Math.min(100, v)) / 100), h: 0.06, fill: { color: corStatus(v, meta) }, line: { type: "none" } });
      sl.addShape(prs.ShapeType.rect, { x: bx + (bw * meta) / 100 - 0.01, y: by - 0.04, w: 0.02, h: 0.14, fill: { color: C.tinta }, line: { type: "none" } });
      let delta = "sem base no período anterior";
      let corD = C.suave;
      if (v != null && ant != null) {
        const d = v - ant;
        delta = Math.abs(d) < 0.05 ? "estável vs período anterior" : `${d > 0 ? "▲ +" : "▼ −"}${nf(Math.abs(d))} p.p. vs período anterior`;
        corD = Math.abs(d) < 0.05 ? C.suave : d > 0 ? C.bom : C.ruim;
      }
      t(sl, delta, { x: x + 0.22, y: y + 1.08, w: cw - 0.3, h: 0.2, fontSize: 9.5, color: corD });
    });
  };

  const graficoTendencia = (sl, semanas, x, y, w, hh) => {
    const pts = semanas.map((s) => (s.disponibilidade == null ? null : Math.round(s.disponibilidade * 10) / 10));
    if (!pts.some((v) => v != null)) {
      t(sl, "Sem apontamentos nas últimas semanas.", { x, y: y + hh / 2 - 0.2, w, h: 0.3, fontSize: 11, color: C.suave, align: "center" });
      return;
    }
    sl.addChart(prs.ChartType.line, [
      { name: "Disponibilidade", labels: semanas.map((s) => s.label), values: pts },
      { name: "Meta", labels: semanas.map((s) => s.label), values: semanas.map(() => META_KPIS.disponibilidade) },
    ], {
      ...eixos,
      x, y, w, h: hh,
      chartColors: [C.marca, "94A3B8"],
      lineSize: 2.25,
      lineDataSymbol: "circle",
      lineDataSymbolSize: 6,
      valAxisMinVal: Math.max(0, Math.floor((Math.min(...pts.filter((v) => v != null), META_KPIS.disponibilidade) - 10) / 10) * 10),
      valAxisMaxVal: 100,
      valAxisLabelFormatCode: '0"%"',
      catAxisLabelFontSize: 9,
      valAxisLabelFontSize: 9,
    });
    // legenda própria (o pptxgenjs não aceita tracejado por série)
    const ly = y + hh + 0.02;
    sl.addShape(prs.ShapeType.line, { x: x + 0.15, y: ly + 0.09, w: 0.3, h: 0, line: { color: C.marca, width: 2.25 } });
    t(sl, "Disponibilidade semanal", { x: x + 0.5, y: ly, w: 2.2, h: 0.2, fontSize: 9, color: C.texto });
    sl.addShape(prs.ShapeType.line, { x: x + 2.75, y: ly + 0.09, w: 0.3, h: 0, line: { color: "94A3B8", width: 2.25 } });
    t(sl, `Meta ${META_KPIS.disponibilidade}%`, { x: x + 3.1, y: ly, w: 1.5, h: 0.2, fontSize: 9, color: C.texto });
  };

  const composicaoTempo = (sl, total, x, y, w) => {
    const partes = ["TU", "PP", "IND", "RET"].map((k) => ({ k, min: total.minutos[k] || 0 }));
    const soma = partes.reduce((a, p) => a + p.min, 0) || 1;
    let cx = x;
    partes.forEach((p) => {
      const pw = (w * p.min) / soma;
      if (pw > 0.005) sl.addShape(prs.ShapeType.rect, { x: cx, y, w: pw, h: 0.16, fill: { color: C[p.k] }, line: { type: "none" } });
      cx += pw;
    });
    partes.forEach((p, i) => {
      const ly = y + 0.32 + i * 0.27;
      sl.addShape(prs.ShapeType.rect, { x, y: ly + 0.05, w: 0.12, h: 0.12, fill: { color: C[p.k] }, line: { type: "none" } });
      t(sl, CATEGORIAS[p.k].label, { x: x + 0.2, y: ly, w: w * 0.55, h: 0.22, fontSize: 10, color: C.texto });
      t(sl, `${horas(p.min)} · ${nf((p.min / soma) * 100, 0)}%`, { x: x + w * 0.5, y: ly, w: w * 0.5, h: 0.22, fontSize: 10, bold: true, align: "right" });
    });
  };

  const listaPerdas = (sl, pareto, totalPerdas, x, y, w, max = 5) => {
    const itens = pareto.slice(0, max);
    if (!itens.length) {
      t(sl, "Nenhuma perda apontada no período.", { x, y: y + 0.4, w, h: 0.3, fontSize: 11, color: C.suave, align: "center" });
      return;
    }
    const top = itens[0].duracao || 1;
    itens.forEach((p, i) => {
      const ly = y + i * 0.44;
      t(sl, truncar(p.motivo, 46), { x, y: ly, w: w - 1.6, h: 0.2, fontSize: 10, color: C.texto });
      t(sl, `${horas(p.duracao)} · ${totalPerdas > 0 ? nf((p.duracao / totalPerdas) * 100, 0) : 0}%`, { x: x + w - 1.6, y: ly, w: 1.6, h: 0.2, fontSize: 10, bold: true, align: "right" });
      sl.addShape(prs.ShapeType.rect, { x, y: ly + 0.24, w, h: 0.07, fill: { color: "EEF1F5" }, line: { type: "none" } });
      sl.addShape(prs.ShapeType.rect, { x, y: ly + 0.24, w: Math.max(0.03, (w * p.duracao) / top), h: 0.07, fill: { color: C[p.categoria] }, line: { type: "none" } });
    });
  };

  const tituloPainel = (sl, titulo, desc, x, y, w) => {
    t(sl, titulo, { x, y, w, h: 0.24, fontSize: 12, bold: true });
    if (desc) t(sl, desc, { x, y: y + 0.26, w, h: 0.2, fontSize: 9.5, color: C.suave });
  };

  // ═════════════ CAPA ═════════════
  {
    const sl = prs.addSlide();
    sl.background = { color: C.marca };
    sl.addImage({ path: logo.branco, x: 0.9, y: 0.9, w: 0.42 * LOGO_RATIO, h: 0.42 });
    t(sl, "Eficiência dos equipamentos (OEE)", { x: 0.9, y: 2.75, w: 11, h: 0.8, fontSize: 38, bold: true, color: "FFFFFF" });
    t(sl, `${escopo} · ${periodo}`, { x: 0.9, y: 3.6, w: 11, h: 0.45, fontSize: 18, color: "C9D4EA" });
    const tot = geral.total;
    const resumo = [
      ["Disponibilidade", pct(tot.disponibilidade)],
      ["OEE", pct(tot.oee)],
      ["Qualidade", pct(tot.qualidade)],
      ["Peças", int(tot.pecas)],
      ["Perdas", horas(tot.perdasMin)],
    ];
    resumo.forEach(([r, v], i) => {
      const x = 0.9 + i * 2.25;
      t(sl, v, { x, y: 4.75, w: 2.1, h: 0.5, fontSize: 24, bold: true, color: "FFFFFF" });
      t(sl, r, { x, y: 5.25, w: 2.1, h: 0.3, fontSize: 11, color: "C9D4EA" });
    });
    t(sl, `Fonte: Access (Producao e Apontamento) · gerado em ${gerado}`, { x: 0.9, y: 6.75, w: 11, h: 0.3, fontSize: 10, color: "9FB0D3" });
    pagina += 1;
  }

  // ═════════════ VISÃO GERAL ═════════════
  {
    const sl = prs.addSlide();
    cabecalho(sl, "Visão geral", escopo);
    faixaIndicadores(sl, geral.total, geral.anterior, 0.98);
    // tendência
    const yT = 2.5;
    caixa(sl, M, yT, 7.7, 4.5);
    const ult4 = geral.tendencia.slice(-4).map((s) => s.disponibilidade).filter((v) => v != null);
    const ant4 = geral.tendencia.slice(-8, -4).map((s) => s.disponibilidade).filter((v) => v != null);
    const m4 = ult4.length ? ult4.reduce((a, b) => a + b, 0) / ult4.length : null;
    const a4 = ant4.length ? ant4.reduce((a, b) => a + b, 0) / ant4.length : null;
    const dif = m4 != null && a4 != null ? m4 - a4 : null;
    const frase =
      dif == null
        ? "Disponibilidade por semana nas últimas 12 semanas."
        : `Últimas 4 semanas: ${pct(m4)} — ${Math.abs(dif) < 0.05 ? "estável" : `${dif > 0 ? "melhorou" : "piorou"} ${nf(Math.abs(dif))} p.p.`} em relação às 4 anteriores.`;
    tituloPainel(sl, "Estamos melhorando?", frase, M + 0.25, yT + 0.18, 7.2);
    graficoTendencia(sl, geral.tendencia, M + 0.1, yT + 0.7, 7.5, 3.45);
    // tempo + perdas
    const xR = M + 7.95;
    const wR = CW - 7.95;
    caixa(sl, xR, yT, wR, 2.3);
    tituloPainel(sl, "Para onde foi o tempo", `${horas(geral.total.apontadoMin)} apontadas`, xR + 0.25, yT + 0.18, wR - 0.5);
    composicaoTempo(sl, geral.total, xR + 0.25, yT + 0.72, wR - 0.5);
    caixa(sl, xR, yT + 2.45, wR, 2.05);
    tituloPainel(sl, "Maiores perdas", null, xR + 0.25, yT + 2.6, wR - 0.5);
    listaPerdas(sl, geral.pareto, geral.total.perdasMin, xR + 0.25, yT + 3.0, wR - 0.5, 3);
    rodape(sl);
  }

  // ═════════════ 1 SLIDE POR EQUIPAMENTO ═════════════
  const maquinasEscopo = geral.porMaquina
    .slice()
    .sort((a, b) => a.setor.localeCompare(b.setor, "pt-BR") || a.nome.localeCompare(b.nome, "pt-BR"));

  maquinasEscopo.forEach((mq) => {
    const r = calc({ maquinaKey: mq.key });
    const tot = r.total;
    const sl = prs.addSlide();
    cabecalho(sl, mq.nome, `Setor ${mq.setor}`);
    faixaIndicadores(sl, tot, r.anterior, 0.98, 1.35);

    const yC = 2.48;
    const hC = 2.5;
    // produção diária
    caixa(sl, M, yC, 7.7, hC);
    tituloPainel(sl, "Produção por dia", tot.kg > 0 ? `${int(tot.pecas)} peças · ${int(tot.kg)} kg` : `${int(tot.pecas)} peças`, M + 0.25, yC + 0.15, 7.2);
    if (r.diario.some((d) => d.pieces > 0)) {
      sl.addChart(prs.ChartType.bar, [{ name: "Peças", labels: r.diario.map((d) => d.label), values: r.diario.map((d) => d.pieces) }], {
        ...eixos,
        x: M + 0.1, y: yC + 0.62, w: 7.5, h: hC - 0.7,
        barDir: "col",
        barGapWidthPct: 45,
        chartColors: [C.marca],
        catAxisLabelFontSize: r.diario.length > 20 ? 7 : 8,
        valAxisLabelFontSize: 8,
        valAxisLabelFormatCode: "#,##0",
        showValue: r.diario.length <= 23,
        dataLabelFontSize: 7,
        dataLabelColor: C.texto,
        dataLabelFormatCode: "#,##0;;;",
        dataLabelPosition: "outEnd",
      });
    } else {
      t(sl, "Sem produção apontada no período.", { x: M, y: yC + 1.2, w: 7.7, h: 0.3, fontSize: 11, color: C.suave, align: "center" });
    }
    // perdas
    const xR = M + 7.95;
    const wR = CW - 7.95;
    caixa(sl, xR, yC, wR, hC + 2.08);
    tituloPainel(sl, "Por que parou", `${horas(tot.perdasMin)} de perda (indisponibilidade + regulagem)`, xR + 0.25, yC + 0.15, wR - 0.5);
    listaPerdas(sl, r.pareto, tot.perdasMin, xR + 0.25, yC + 0.65, wR - 0.5, 5);
    t(sl, "Para onde foi o tempo", { x: xR + 0.25, y: yC + 2.78, w: wR - 0.5, h: 0.22, fontSize: 12, bold: true });
    composicaoTempo(sl, tot, xR + 0.25, yC + 3.08, wR - 0.5);

    // horário das perdas
    const yJ = yC + hC + 0.15;
    const hJ = 7.05 - yJ;
    caixa(sl, M, yJ, 7.7, hJ);
    const pico = r.janelaPico;
    tituloPainel(sl, "Horário das perdas", pico.duracao > 0 ? `Pico às ${pico.slot}: ${horas(pico.duracao)}` : "Sem perdas com horário", M + 0.25, yJ + 0.12, 7.2);
    if (pico.duracao > 0) {
      const lbl = r.janela.map((j) => j.slot.slice(0, 2));
      sl.addChart(prs.ChartType.bar, [
        { name: "Perda", labels: lbl, values: r.janela.map((j) => (j.slot === pico.slot ? 0 : j.duracao)) },
        { name: "Pico", labels: lbl, values: r.janela.map((j) => (j.slot === pico.slot ? j.duracao : 0)) },
      ], {
        ...eixos,
        x: M + 0.1, y: yJ + 0.55, w: 7.5, h: hJ - 0.6,
        barDir: "col",
        barGrouping: "stacked",
        overlap: 100,
        barGapWidthPct: 35,
        chartColors: [C.barra, C.pico],
        catAxisLabelFontSize: 8,
        valAxisHidden: true,
        valGridLine: { style: "none" },
      });
    }
    rodape(sl);
  });

  // ═════════════ RESUMO ═════════════
  const cab = ["Setor / equipamento", "Disp.", "Perf.", "Qual.", "OEE", "Peças", "Perdas", "Maior perda"].map((x, i) => ({
    text: x,
    options: { bold: true, color: C.suave, fill: { color: "F1F4F8" }, align: i === 0 || i === 7 ? "left" : "right" },
  }));
  const celPct = (v, meta, extra = {}) => ({ text: pct(v), options: { align: "right", color: corStatus(v, meta), bold: true, ...extra } });
  const linhas = [];
  const setores = geral.porSetor.slice().sort((a, b) => (a.disponibilidade ?? 101) - (b.disponibilidade ?? 101));
  setores.forEach((s) => {
    const fill = { color: "FFFFFF" };
    linhas.push([
      { text: `${s.setor}`, options: { bold: true, fill } },
      celPct(s.disponibilidade, META_KPIS.disponibilidade, { fill }),
      celPct(s.performance, META_KPIS.performance, { fill }),
      celPct(s.qualidade, META_KPIS.qualidade, { fill }),
      celPct(s.oee, META_KPIS.oeeGlobal, { fill }),
      { text: int(s.pecas), options: { align: "right", bold: true, fill } },
      { text: horas(s.perdasMin), options: { align: "right", bold: true, fill } },
      { text: "", options: { fill } },
    ]);
    geral.porMaquina
      .filter((m) => m.setor === s.setor)
      .forEach((m) => {
        const f = { color: "FAFBFC" };
        linhas.push([
          { text: `    ${truncar(m.nome, 34)}`, options: { color: C.texto, fill: f } },
          celPct(m.disponibilidade, META_KPIS.disponibilidade, { fill: f, bold: false }),
          celPct(m.performance, META_KPIS.performance, { fill: f, bold: false }),
          celPct(m.qualidade, META_KPIS.qualidade, { fill: f, bold: false }),
          celPct(m.oee, META_KPIS.oeeGlobal, { fill: f, bold: false }),
          { text: int(m.pecas), options: { align: "right", color: C.texto, fill: f } },
          { text: horas(m.perdasMin), options: { align: "right", color: C.texto, fill: f } },
          { text: m.principalPerda ? truncar(`${m.principalPerda.motivo} · ${horas(m.principalPerda.duracao)}`, 44) : "—", options: { color: C.suave, fill: f } },
        ]);
      });
  });
  const totalLinha = [
    { text: "Total", options: { bold: true, fill: { color: "E8EDF6" } } },
    celPct(geral.total.disponibilidade, META_KPIS.disponibilidade, { fill: { color: "E8EDF6" } }),
    celPct(geral.total.performance, META_KPIS.performance, { fill: { color: "E8EDF6" } }),
    celPct(geral.total.qualidade, META_KPIS.qualidade, { fill: { color: "E8EDF6" } }),
    celPct(geral.total.oee, META_KPIS.oeeGlobal, { fill: { color: "E8EDF6" } }),
    { text: int(geral.total.pecas), options: { align: "right", bold: true, fill: { color: "E8EDF6" } } },
    { text: horas(geral.total.perdasMin), options: { align: "right", bold: true, fill: { color: "E8EDF6" } } },
    { text: "", options: { fill: { color: "E8EDF6" } } },
  ];
  const POR_PAG = 15;
  const blocos = [];
  for (let i = 0; i < linhas.length; i += POR_PAG) blocos.push(linhas.slice(i, i + POR_PAG));
  blocos.forEach((b, bi) => {
    const sl = prs.addSlide();
    cabecalho(sl, blocos.length > 1 ? `Resumo por setor e equipamento (${bi + 1}/${blocos.length})` : "Resumo por setor e equipamento", escopo);
    const rows = [cab, ...b];
    if (bi === blocos.length - 1) rows.push(totalLinha);
    sl.addTable(rows, {
      x: M, y: 1.0, w: CW,
      colW: [3.2, 0.95, 0.85, 0.85, 0.85, 1.05, 1.0, CW - 8.75],
      rowH: Math.min(0.34, 5.9 / rows.length),
      fontFace: FONTE,
      fontSize: 10,
      color: C.tinta,
      valign: "middle",
      border: { type: "solid", color: C.linha, pt: 0.5 },
      margin: [0, 0.08, 0, 0.08],
    });
    t(sl, `Ordenado pela pior disponibilidade. Disponibilidade = tempo utilizado ÷ (tempo apontado − paradas planejadas), pelas categorias do Access. Performance "n/d": equipamento sem cadência padrão cadastrada. Cores: verde na meta · laranja até 10 p.p. abaixo · vermelho mais de 10 p.p. abaixo.`, {
      x: M, y: 6.78, w: CW, h: 0.32, fontSize: 8.5, color: C.suave, italic: true,
    });
    rodape(sl);
  });

  // ═════════════ INCONSISTÊNCIAS ═════════════
  const al = geral.alertas;
  if (al.total > 0) {
    const sl = prs.addSlide();
    cabecalho(sl, "Inconsistências nos apontamentos", `${al.total} itens a corrigir no Access`);
    const grupos = [
      ["Data futura (ficou fora da conta)", al.futuros.map((a) => `${a.maquina} · ${dataBR(a.data)} · ${a.registros} registro(s)`)],
      ["Fim antes do início (horário invertido)", al.invertidos.map((a) => `${a.maquina} · ${dataBR(a.data)} · ${a.inicio} → ${a.fim}`)],
      ["Apontamentos sobrepostos", al.sobreposicoes.map((a) => `${a.maquina} · ${dataBR(a.data)} · ${a.ocorrencias}`)],
      ["Mais de 24h num dia", al.excesso.map((a) => `${a.maquina} · ${dataBR(a.data)} · ${horas(a.minutos)}`)],
      ["Produção sem apontamento de tempo", al.prodSemApont],
    ].filter(([, i]) => i.length);
    const colW = (CW - 0.3 * (Math.min(grupos.length, 3) - 1)) / Math.min(grupos.length, 3);
    grupos.forEach(([tit, itens], i) => {
      const col = i % 3;
      const lin = Math.floor(i / 3);
      const x = M + col * (colW + 0.3);
      const y = 1.0 + lin * 3.0;
      caixa(sl, x, y, colW, 2.85);
      t(sl, `${tit} · ${itens.length}`, { x: x + 0.2, y: y + 0.15, w: colW - 0.4, h: 0.24, fontSize: 11, bold: true });
      const mostrar = itens.slice(0, 10);
      t(sl, mostrar.join("\n") + (itens.length > 10 ? `\n+ ${itens.length - 10} outros` : ""), {
        x: x + 0.2, y: y + 0.48, w: colW - 0.4, h: 2.25, fontSize: 9, color: C.texto, lineSpacingMultiple: 1.1,
      });
    });
    rodape(sl);
  }

  const slug = (maqSel?.nome || filtro.setor || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { prs, fileName: `oee${slug ? `-${slug}` : ""}-${geral.inicioISO}-${geral.fimISO}.pptx` };
};
