// Cálculo de OEE a partir do Access (tabelas Producao e Apontamento).
//
// A tabela Apontamento é a linha do tempo completa de cada máquina no turno,
// e cada trecho já vem classificado pelo próprio Access (coluna Categoria):
//   TU  = tempo utilizado (máquina rodando; inclui velocidade reduzida)
//   PP  = parada planejada (refeição, manutenção programada, testes)
//   IND = indisponibilidade (perda)
//   RET = regulagem / ferramental (perda)
//
// Disponibilidade = TU / (tempo apontado − PP)
// Performance     = produção real / produção ideal no TU (só quando há base:
//                   metros com velocidade padrão, ou kg com capacidade). Sem
//                   base, fica null (n/d) em vez de um 0% falso.
// Qualidade       = peças boas / (boas + refugo + retrabalho)
// OEE             = D × P × Q (null se algum fator for null)

import { CATALOGO_PRODUTOS } from "../data/catalogoProdutos";
import { CATALOGO_MAQUINAS } from "../data/catalogoMaquinas";

export const META_KPIS = {
  oeeGlobal: 70,
  disponibilidade: 85,
  performance: 75,
  qualidade: 99,
};

export const CATEGORIAS = {
  TU: { label: "Tempo utilizado", perda: false },
  PP: { label: "Parada planejada", perda: false },
  IND: { label: "Indisponibilidade", perda: true },
  RET: { label: "Regulagem / ferramental", perda: true },
};

// Setor cujas máquinas têm cadência padrão (velocidade m/min das telhas).
const SETOR_COM_CADENCIA = "TELHA";

// Códigos TU que são produção em velocidade reduzida (perda de performance).
const CODIGOS_VELOCIDADE_REDUZIDA = new Set(["TU003", "TU006", "TU007"]);
const ORIGENS_PRODUCAO_OK = new Set(["", "ACCESS_IMPORT", "ACCESS_SYNC"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BR_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const MS_DIA = 24 * 60 * 60 * 1000;

// ───────────────────────── helpers ─────────────────────────
export const normalizeISODate = (value) => {
  if (!value) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const raw = String(value).trim();
  const base = raw.includes("T") ? raw.slice(0, 10) : raw;
  if (ISO_DATE_RE.test(base)) return base;
  const br = base.match(BR_DATE_RE);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return base;
};

export const normalizeToken = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toUpperCase();

const normText = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

const normProductCode = (value) =>
  String(value || "").trim().toUpperCase().replace(/\s+/g, "").replace(/^0+(?=\d)/, "");

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return normalizeISODate(d);
};

const diffDays = (a, b) =>
  Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / MS_DIA);

export const todayISO = () => normalizeISODate(new Date());

const itemDate = (item) =>
  normalizeISODate(
    item?.data || item?.date || item?.dataProducao || item?.dataApontamento || item?.createdAt || ""
  );

const hhmmToMin = (v) => {
  if (!v || !String(v).includes(":")) return null;
  const [h, m] = String(v).split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
};

export const duracaoApontamento = (p) => {
  const direto = Number(p?.duracaoMinutos ?? p?.duracao);
  if (Number.isFinite(direto) && direto > 0) return direto;
  const ini = hhmmToMin(p?.horaInicio || p?.inicio);
  const fim = hhmmToMin(p?.horaFim || p?.fim);
  if (ini == null || fim == null) return 0;
  const d = fim - ini;
  if (d >= 0) return d;
  return ini >= 17 * 60 && fim <= 8 * 60 ? d + 1440 : -d;
};

export const horarioInvertido = (p) => {
  if (p?.horarioInvertido) return true;
  const ini = hhmmToMin(p?.horaInicio || p?.inicio);
  const fim = hhmmToMin(p?.horaFim || p?.fim);
  return ini != null && fim != null && fim < ini && !(ini >= 17 * 60 && fim <= 8 * 60);
};

export const codigoApontamento = (p) =>
  String(p?.codMotivo || p?.motivoCodigo || "").trim().toUpperCase();

export const categoriaApontamento = (p) => {
  const g = String(p?.grupo || p?.categoria || "").trim().toUpperCase();
  if (CATEGORIAS[g]) return g;
  // Registros antigos sem categoria: deduz pelo prefixo do código.
  const cod = codigoApontamento(p);
  if (cod === "TU002") return "IND"; // carregamento de bobina: o Access classifica como IND
  if (cod.startsWith("TU")) return "TU";
  if (cod.startsWith("PP")) return "PP";
  if (cod.startsWith("RE")) return "RET";
  return "IND";
};

const sanitizeText = (value) => {
  const s = String(value || "");
  return s
    .replace(/Ã§/g, "ç").replace(/Ã£/g, "ã").replace(/Ã¡/g, "á").replace(/Ã©/g, "é")
    .replace(/Ã­/g, "í").replace(/Ã³/g, "ó").replace(/Ãº/g, "ú").replace(/Ã¢/g, "â")
    .replace(/Ãª/g, "ê").replace(/Ã´/g, "ô").replace(/Ãµ/g, "õ").replace(/Ã‡/g, "Ç")
    .trim();
};

export const descricaoApontamento = (p) =>
  sanitizeText(p?.descMotivo || p?.descNorm || p?.motivo || codigoApontamento(p) || "Não informado");

const machineTokens = (item) =>
  [
    item?.maquinaId, item?.maquinaid, item?.maquina, item?.maquinaNome,
    item?.maquinaExibicao, item?.nomeMaquina, item?.equipamento, item?.eqp,
  ]
    .map(normalizeToken)
    .filter(Boolean);

const INATIVAS = new Set(
  CATALOGO_MAQUINAS.filter((m) => !m.ativo).flatMap((m) =>
    [m.maquinaId, m.nomeExibicao, ...(m.aliases || [])].map(normalizeToken)
  )
);

// ───────────────────────── produtos ─────────────────────────
const PRODUTO_POR_COD = new Map(
  (Array.isArray(CATALOGO_PRODUTOS) ? CATALOGO_PRODUTOS : []).map((p) => [normProductCode(p?.cod), p])
);
const PRODUTO_POR_DESC = new Map(
  (Array.isArray(CATALOGO_PRODUTOS) ? CATALOGO_PRODUTOS : []).map((p) => [normText(p?.desc), p])
);
const produtoDoItem = (item) => {
  for (const c of [item?.cod, item?.codigo, item?.CODIGO, item?.codProduto, item?.produtoCodigo]) {
    const p = PRODUTO_POR_COD.get(normProductCode(c));
    if (p) return p;
  }
  for (const d of [item?.desc, item?.descricao, item?.DESCRICAO]) {
    const p = PRODUTO_POR_DESC.get(normText(d));
    if (p) return p;
  }
  return null;
};

const pos = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

const medirProducao = (item) => {
  const qtd = pos(item?.qtd);
  const info = produtoDoItem(item);
  const compReg = Number(item?.comp || item?.compMetros || 0);
  const comp = pos(info && info.custom ? compReg : Number(info?.comp || 0) || compReg);
  let kg = pos(item?.pesoTotal);
  if (!kg && info) kg = info.custom ? qtd * comp * pos(info.kgMetro) : qtd * pos(info.pesoUnit);
  const perdas = pos(item?.qtdRefugo) + pos(item?.qtdRetrabalho);
  return { qtd, metros: qtd * comp, kg, perdas };
};

// ───────────────────────── núcleo ─────────────────────────
// Resume um conjunto de apontamentos + produção (já filtrados).
// Performance só existe onde há cadência padrão: hoje, a velocidade em m/min
// (e a capacidade diária em kg) valem para as perfiladeiras do setor Telha.
// Nos demais equipamentos ela fica "n/d" em vez de usar um padrão errado.
const resumir = (apont, prod, { velocidadeMpm, capacidadeKgMin, temCadencia = () => true }) => {
  const min = { TU: 0, PP: 0, IND: 0, RET: 0 };
  let velocidadeReduzidaMin = 0;
  let tuBase = 0;
  apont.forEach((p) => {
    const d = duracaoApontamento(p);
    const cat = categoriaApontamento(p);
    min[cat] += d;
    if (cat === "TU" && temCadencia(p)) tuBase += d;
    if (CODIGOS_VELOCIDADE_REDUZIDA.has(codigoApontamento(p))) velocidadeReduzidaMin += d;
  });
  const apontado = min.TU + min.PP + min.IND + min.RET;
  const planejado = apontado - min.PP;
  const perdasMin = min.IND + min.RET;

  let pecas = 0, metros = 0, kg = 0, refugoRetrabalho = 0;
  let metrosBase = 0, kgBase = 0;
  prod.forEach((item) => {
    const m = medirProducao(item);
    pecas += m.qtd; metros += m.metros; kg += m.kg; refugoRetrabalho += m.perdas;
    if (temCadencia(item)) { metrosBase += m.metros; kgBase += m.kg; }
  });

  const disponibilidade = planejado > 0 ? (min.TU / planejado) * 100 : null;

  let performance = null;
  let basePerformance = null;
  if (tuBase > 0 && metrosBase > 0 && velocidadeMpm > 0) {
    performance = (metrosBase / (tuBase * velocidadeMpm)) * 100;
    basePerformance = "metros";
  } else if (tuBase > 0 && kgBase > 0 && capacidadeKgMin > 0) {
    performance = (kgBase / (tuBase * capacidadeKgMin)) * 100;
    basePerformance = "kg";
  }

  const qualidade = pecas + refugoRetrabalho > 0 ? (pecas / (pecas + refugoRetrabalho)) * 100 : null;
  const oee =
    disponibilidade != null && performance != null && qualidade != null
      ? (disponibilidade / 100) * (performance / 100) * (qualidade / 100) * 100
      : null;

  return {
    oee,
    disponibilidade,
    performance,
    basePerformance,
    qualidade,
    minutos: min,
    apontadoMin: apontado,
    planejadoMin: planejado,
    operandoMin: min.TU,
    perdasMin,
    velocidadeReduzidaMin,
    pecas,
    metros,
    kg,
    refugoRetrabalho,
    registros: apont.length,
  };
};

const paretoDePerdas = (apont, limite = 8) => {
  const map = new Map();
  apont.forEach((p) => {
    const cat = categoriaApontamento(p);
    if (!CATEGORIAS[cat].perda) return;
    const cod = codigoApontamento(p) || descricaoApontamento(p);
    if (!map.has(cod)) map.set(cod, { codigo: cod, motivo: descricaoApontamento(p), categoria: cat, duracao: 0, ocorrencias: 0, registros: [] });
    const e = map.get(cod);
    e.duracao += duracaoApontamento(p);
    e.ocorrencias += 1;
    e.registros.push(p);
  });
  return Array.from(map.values()).sort((a, b) => b.duracao - a.duracao).slice(0, limite);
};

const janelaDePerdas = (apont) => {
  const dur = new Array(24).fill(0);
  const occ = new Array(24).fill(0);
  apont.forEach((p) => {
    if (!CATEGORIAS[categoriaApontamento(p)].perda) return;
    const ini = hhmmToMin(p?.horaInicio || p?.inicio);
    if (ini == null) return;
    const h = Math.floor(ini / 60) % 24;
    dur[h] += duracaoApontamento(p);
    occ[h] += 1;
  });
  const data = dur.map((d, h) => ({ slot: `${String(h).padStart(2, "0")}:00`, duracao: Math.round(d), ocorrencias: occ[h] }));
  const pico = data.reduce((m, x) => (x.duracao > m.duracao ? x : m), { slot: "--", duracao: 0, ocorrencias: 0 });
  return { data, pico };
};

const inicioSemana = (iso) => {
  const d = new Date(`${iso}T00:00:00`);
  const dow = (d.getDay() + 6) % 7; // segunda = 0
  d.setDate(d.getDate() - dow);
  return normalizeISODate(d);
};

// ───────────────────────── API ─────────────────────────
/**
 * Monta a lista de máquinas e setores a partir dos dados (+ catálogo).
 * Setor de cada máquina = o mais frequente nos apontamentos/produção.
 */
export const montarEstrutura = ({ historicoProducaoReal = [], historicoParadas = [], maquinasExtras = [] }) => {
  const porToken = new Map(); // token -> { id, nome, tokens:Set, setores: Map }
  const registrar = (item) => {
    const tks = machineTokens(item);
    if (!tks.length || tks.some((t) => INATIVAS.has(t))) return;
    const key = tks[0];
    if (!porToken.has(key)) {
      porToken.set(key, {
        id: String(item.maquinaId || item.maquina || "").trim(),
        nome: String(item.maquinaNome || item.maquina || item.maquinaId || "").trim(),
        tokens: new Set(),
        setores: new Map(),
      });
    }
    const e = porToken.get(key);
    tks.forEach((t) => e.tokens.add(t));
    const setor = String(item.setor || "").trim();
    if (setor) e.setores.set(setor, (e.setores.get(setor) || 0) + 1);
  };
  historicoParadas.forEach(registrar);
  historicoProducaoReal.forEach(registrar);

  // nome de exibição do catálogo quando existir
  const catalogo = [...CATALOGO_MAQUINAS, ...maquinasExtras];
  const nomeCatalogo = new Map();
  catalogo.forEach((m) => {
    [m.maquinaId, m.nomeExibicao, ...(m.aliases || [])].map(normalizeToken).filter(Boolean)
      .forEach((t) => { if (!nomeCatalogo.has(t)) nomeCatalogo.set(t, m.nomeExibicao || m.nome); });
  });

  const maquinas = Array.from(porToken.entries()).map(([key, e]) => {
    const setor = Array.from(e.setores.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "Sem setor";
    const nome = Array.from(e.tokens).map((t) => nomeCatalogo.get(t)).find(Boolean) || e.nome || e.id;
    return { key, id: e.id || key, nome, setor, tokens: Array.from(e.tokens) };
  }).sort((a, b) => a.setor.localeCompare(b.setor, "pt-BR") || a.nome.localeCompare(b.nome, "pt-BR"));

  const setores = Array.from(new Set(maquinas.map((m) => m.setor))).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const porTk = new Map();
  maquinas.forEach((m) => m.tokens.forEach((t) => { if (!porTk.has(t)) porTk.set(t, m); }));
  const cache = new WeakMap();
  const maquinaDoItem = (item) => {
    if (item && typeof item === "object" && cache.has(item)) return cache.get(item);
    const m = machineTokens(item).map((t) => porTk.get(t)).find(Boolean) || null;
    if (item && typeof item === "object") cache.set(item, m);
    return m;
  };
  return { maquinas, setores, maquinaDoItem };
};

/**
 * Calcula todos os indicadores da tela para o período e filtro.
 * filtro: { setor?: string, maquinaKey?: string }
 */
export const computeOeeMetrics = ({
  historicoProducaoReal = [],
  historicoParadas = [],
  estrutura,
  inicioISO,
  fimISO,
  filtro = {},
  velocidadeMpm = 25,
  capacidadeDiaria = 0,
  turnoHoras = 8.8,
  semanasTendencia = 12,
}) => {
  let ini = normalizeISODate(inicioISO);
  let fim = normalizeISODate(fimISO);
  if (ini > fim) [ini, fim] = [fim, ini];
  const hoje = todayISO();
  const turnoMin = (Number(turnoHoras) || 0) * 60;
  const opts = {
    velocidadeMpm: Number(velocidadeMpm) || 0,
    capacidadeKgMin: turnoMin > 0 ? (Number(capacidadeDiaria) || 0) / turnoMin : 0,
  };

  const est = estrutura || montarEstrutura({ historicoProducaoReal, historicoParadas });
  opts.temCadencia = (item) => normalizeToken(est.maquinaDoItem(item)?.setor) === SETOR_COM_CADENCIA;
  const noEscopo = (item) => {
    const m = est.maquinaDoItem(item);
    if (!m) return false;
    if (filtro.maquinaKey && m.key !== filtro.maquinaKey) return false;
    if (filtro.setor && m.setor !== filtro.setor) return false;
    return true;
  };

  // Tudo do escopo (todas as datas) — base para período, anterior e tendência.
  const apontEscopo = [];
  const prodEscopo = [];
  const futuros = [];
  historicoParadas.forEach((p) => {
    const iso = itemDate(p);
    if (!ISO_DATE_RE.test(iso) || !noEscopo(p)) return;
    if (iso > hoje) { futuros.push(p); return; }
    apontEscopo.push({ p, iso, m: est.maquinaDoItem(p) });
  });
  historicoProducaoReal.forEach((item) => {
    const iso = itemDate(item);
    if (!ISO_DATE_RE.test(iso) || !noEscopo(item)) return;
    if (!ORIGENS_PRODUCAO_OK.has(String(item.origem || "").toUpperCase())) return;
    if (iso > hoje) { futuros.push(item); return; }
    prodEscopo.push({ p: item, iso, m: est.maquinaDoItem(item) });
  });

  const entre = (a, b) => (x) => x.iso >= a && x.iso <= b;
  const apontPer = apontEscopo.filter(entre(ini, fim));
  const prodPer = prodEscopo.filter(entre(ini, fim));
  const sem = (arr) => arr.map((x) => x.p);

  const total = resumir(sem(apontPer), sem(prodPer), opts);

  // período anterior de mesmo tamanho
  const span = diffDays(ini, fim) + 1;
  const antFim = addDays(ini, -1);
  const antIni = addDays(antFim, -(span - 1));
  const anterior = resumir(
    sem(apontEscopo.filter(entre(antIni, antFim))),
    sem(prodEscopo.filter(entre(antIni, antFim))),
    opts
  );

  // por máquina / por setor
  const agrupar = (chave) => {
    const g = new Map();
    const add = (lista, campo) => lista.forEach((x) => {
      const k = chave(x.m);
      if (!g.has(k)) g.set(k, { apont: [], prod: [], m: x.m });
      g.get(k)[campo].push(x.p);
    });
    add(apontPer, "apont");
    add(prodPer, "prod");
    return g;
  };
  const porMaquina = Array.from(agrupar((m) => m.key).values())
    .map((g) => ({
      key: g.m.key,
      nome: g.m.nome,
      setor: g.m.setor,
      ...resumir(g.apont, g.prod, opts),
      principalPerda: paretoDePerdas(g.apont, 1)[0] || null,
      dias: new Set([...g.apont, ...g.prod].map(itemDate)).size,
    }))
    .sort((a, b) => (a.disponibilidade ?? 101) - (b.disponibilidade ?? 101));
  const porSetor = Array.from(agrupar((m) => m.setor).values())
    .map((g) => ({ setor: g.m.setor, ...resumir(g.apont, g.prod, opts), maquinas: new Set(g.apont.concat(g.prod).map((p) => est.maquinaDoItem(p)?.key)).size }))
    .sort((a, b) => a.setor.localeCompare(b.setor, "pt-BR"));

  // diário
  const diario = [];
  for (let d = ini; d <= fim; d = addDays(d, 1)) {
    const r = resumir(sem(apontPer.filter((x) => x.iso === d)), sem(prodPer.filter((x) => x.iso === d)), opts);
    diario.push({
      date: d,
      label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
      pieces: r.pecas,
      weightKg: Math.round(r.kg * 10) / 10,
      disponibilidade: r.disponibilidade,
      perdasMin: r.perdasMin,
      apontadoMin: r.apontadoMin,
    });
  }

  // tendência semanal (últimas N semanas até o fim do período)
  const semanaFim = inicioSemana(fim);
  const tendencia = [];
  for (let i = semanasTendencia - 1; i >= 0; i--) {
    const s = addDays(semanaFim, -7 * i);
    const e = addDays(s, 6);
    const r = resumir(sem(apontEscopo.filter(entre(s, e))), sem(prodEscopo.filter(entre(s, e))), opts);
    tendencia.push({
      inicio: s,
      fim: e,
      label: `${s.slice(8, 10)}/${s.slice(5, 7)}`,
      disponibilidade: r.disponibilidade,
      performance: r.performance,
      qualidade: r.qualidade,
      oee: r.oee,
      pecas: r.pecas,
      perdasMin: r.perdasMin,
      noPeriodo: e >= ini && s <= fim,
    });
  }

  // qualidade do dado
  const sobreposicoes = [];
  const excesso = [];
  const porMaqDia = new Map();
  apontPer.forEach((x) => {
    const k = `${x.m.key}|${x.iso}`;
    if (!porMaqDia.has(k)) porMaqDia.set(k, []);
    porMaqDia.get(k).push(x);
  });
  porMaqDia.forEach((lista, k) => {
    const [, iso] = k.split("|");
    const tot = lista.reduce((a, x) => a + duracaoApontamento(x.p), 0);
    if (tot > 1440) excesso.push({ maquina: lista[0].m.nome, data: iso, minutos: tot });
    const ord = lista
      .map((x) => ({ ini: hhmmToMin(x.p.horaInicio || x.p.inicio), dur: duracaoApontamento(x.p), x }))
      .filter((o) => o.ini != null)
      .sort((a, b) => a.ini - b.ini);
    let fimAnterior = -1;
    let n = 0;
    ord.forEach((o) => {
      if (o.ini < fimAnterior) n += 1;
      fimAnterior = Math.max(fimAnterior, o.ini + o.dur);
    });
    if (n) sobreposicoes.push({ maquina: lista[0].m.nome, data: iso, ocorrencias: n });
  });
  const invertidos = apontPer
    .filter((x) => horarioInvertido(x.p))
    .map((x) => ({ maquina: x.m.nome, data: x.iso, inicio: x.p.horaInicio || x.p.inicio, fim: x.p.horaFim || x.p.fim }));
  const maqComApont = new Set(apontPer.map((x) => x.m.key));
  const prodSemApont = Array.from(new Set(prodPer.filter((x) => !maqComApont.has(x.m.key)).map((x) => x.m.nome)));
  const futurosResumo = Array.from(
    futuros.reduce((m, p) => {
      const k = `${est.maquinaDoItem(p)?.nome || "?"}|${itemDate(p)}`;
      m.set(k, (m.get(k) || 0) + 1);
      return m;
    }, new Map())
  ).map(([k, n]) => ({ maquina: k.split("|")[0], data: k.split("|")[1], registros: n }));

  const { data: janela, pico } = janelaDePerdas(sem(apontPer));

  return {
    inicioISO: ini,
    fimISO: fim,
    anteriorInicioISO: antIni,
    anteriorFimISO: antFim,
    total,
    anterior,
    porMaquina,
    porSetor,
    diario,
    tendencia,
    pareto: paretoDePerdas(sem(apontPer), 8),
    janela,
    janelaPico: pico,
    alertas: {
      futuros: futurosResumo,
      invertidos,
      sobreposicoes,
      excesso,
      prodSemApont,
      total: futurosResumo.length + invertidos.length + sobreposicoes.length + excesso.length + prodSemApont.length,
    },
  };
};
