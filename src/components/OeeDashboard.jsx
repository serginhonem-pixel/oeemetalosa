import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  CalendarDays,
  Clock,
  TrendingUp,
  AlertOctagon,
  AlertCircle,
  BarChart3,
  Filter,
  Flame,
  X,
  FileDown,
  ClipboardCheck,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Cell,
  LabelList,
} from "recharts";

import { CATALOGO_PRODUTOS } from "../data/catalogoProdutos";
import { CATALOGO_MAQUINAS } from "../data/catalogoMaquinas";
import { DICIONARIO_PARADAS } from "../data/dicionarioParadas";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DEFAULT_VELOCIDADE_M_POR_MIN = 25;
const META_KPIS = {
  oeeGlobal: 70,
  disponibilidade: 85,
  performance: 75,
  qualidade: 99,
};
const ORIGENS_PERMITIDAS_OEE = new Set([
  "",
  "ACCESS_IMPORT",
  "ACCESS_SYNC",
]);
// paradas só são válidas se vieram do CSV (ACCESS_IMPORT) ou do sync (ACCESS_SYNC)
const ORIGENS_PARADAS_CSV = new Set(["ACCESS_IMPORT", "ACCESS_SYNC"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BR_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

const normalizeISODateInput = (value) => {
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

const parseISODate = (value) => {
  const iso = normalizeISODateInput(value);
  if (!ISO_DATE_RE.test(iso)) return null;
  const dt = new Date(`${iso}T00:00:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
};

const getItemDateISO = (item) => {
  if (!item || typeof item !== "object") return "";
  const candidates = [
    item.data,
    item.date,
    item.dataProducao,
    item.dataApontamento,
    item.createdAt,
  ];
  for (const value of candidates) {
    const iso = normalizeISODateInput(value);
    if (ISO_DATE_RE.test(iso)) return iso;
  }
  return "";
};

const normalizeMachineToken = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toUpperCase();

const normalizeProductCode = (value) =>
  String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();

const normalizeTextToken = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

// ---------- HELPERS ----------

const formatDateBR = (iso) => {
  if (!iso) return "-";
  const normalized = normalizeISODateInput(iso);
  if (!ISO_DATE_RE.test(normalized)) return String(iso);
  const [y, m, d] = normalized.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
};

const clampPercent = (v) => {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, v));
};

const clampNonNegative = (value) => {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, value);
};

const formatDelta = (value) => {
  if (!Number.isFinite(value)) return "--";
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(1)} p.p.`;
};

const formatTrend = (value) => {
  if (!Number.isFinite(value)) return "sem base anterior";
  if (Math.abs(value) < 0.1) return "estável vs período anterior";
  return value > 0
    ? `subiu ${value.toFixed(1)} p.p. vs período anterior`
    : `caiu ${Math.abs(value).toFixed(1)} p.p. vs período anterior`;
};

const sanitizeMojibakeText = (value) => {
  const s = String(value || "");
  const fixed = s
    .replace(/\uFFFD/g, "")
    .replace(/Ã¡/g, "á")
    .replace(/Ã /g, "à")
    .replace(/Ã¢/g, "â")
    .replace(/Ã£/g, "ã")
    .replace(/Ã©/g, "é")
    .replace(/Ãª/g, "ê")
    .replace(/Ã­/g, "í")
    .replace(/Ã³/g, "ó")
    .replace(/Ã´/g, "ô")
    .replace(/Ãµ/g, "õ")
    .replace(/Ãº/g, "ú")
    .replace(/Ã§/g, "ç")
    .replace(/Ã/g, "Á")
    .replace(/Ã€/g, "À")
    .replace(/Ã‚/g, "Â")
    .replace(/Ãƒ/g, "Ã")
    .replace(/Ã‰/g, "É")
    .replace(/ÃŠ/g, "Ê")
    .replace(/Ã/g, "Í")
    .replace(/Ã“/g, "Ó")
    .replace(/Ã”/g, "Ô")
    .replace(/Ã•/g, "Õ")
    .replace(/Ãš/g, "Ú")
    .replace(/Ã‡/g, "Ç");

  return fixed.replace(/\s+/g, " ").trim();
};

const getMotivoGroupKey = (parada) => {
  const code = String(
    parada?.motivoCodigo || parada?.codMotivo || parada?.motivoNorm || parada?.motivo || ""
  )
    .trim()
    .toUpperCase();

  if (code) return `COD:${code}`;

  const rawDesc = sanitizeMojibakeText(
    parada?.descMotivo || parada?.descNorm || "Motivo não informado"
  );
  const normalizedDesc = normalizeTextToken(rawDesc).replace(/[^A-Z0-9]/g, "");
  return `TXT:${normalizedDesc || "MOTIVONAOINFORMADO"}`;
};

const todayISO = () => new Date().toISOString().split("T")[0];

// ---------- CARDS ----------
// Cor do anel é sempre semântica (status vs. meta), nunca decorativa por
// métrica: verde = na meta, âmbar = perto, vermelho = abaixo. Sem meta,
// usa o indigo institucional como neutro.
const statusColorForValue = (value, target) => {
  if (!Number.isFinite(target)) return { ring: "#4f46e5", text: "text-indigo-700", chip: "bg-indigo-50 text-indigo-700 border-indigo-200" };
  const delta = value - target;
  if (delta >= 0) return { ring: "#059669", text: "text-emerald-700", chip: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (delta >= -5) return { ring: "#d97706", text: "text-amber-700", chip: "bg-amber-50 text-amber-700 border-amber-200" };
  return { ring: "#dc2626", text: "text-red-700", chip: "bg-red-50 text-red-700 border-red-200" };
};

const GaugeCard = ({ label, value, helper, target, trend }) => {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const safe = clampPercent(value);
  const offset = circumference - (safe / 100) * circumference;
  const status = statusColorForValue(safe, target);

  return (
    <div className="bg-white border border-slate-200 rounded-2xl px-5 py-4 flex items-center gap-4 shadow-[0_1px_3px_rgba(15,23,42,0.08)]">
      <div className="relative w-24 h-24 flex items-center justify-center shrink-0">
        <svg width="100%" height="100%" viewBox="0 0 100 100" className="-rotate-90">
          <circle cx="50" cy="50" r={radius} stroke="#e2e8f0" strokeWidth="8" fill="transparent" />
          <circle
            cx="50"
            cy="50"
            r={radius}
            stroke={status.ring}
            strokeWidth="8"
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            className="transition-all duration-700 ease-out"
          />
        </svg>
        <div className="absolute flex flex-col items-center">
          <span className="text-xl font-bold text-slate-900 tabular-nums">
            {safe.toFixed(1)}%
          </span>
        </div>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[11px] text-slate-500 uppercase tracking-[0.14em] font-semibold mb-1.5">
          {label}
        </p>
        {Number.isFinite(target) ? (
          <p className={`text-xs font-semibold ${status.text}`}>
            Meta {target.toFixed(0)}% · {formatDelta(safe - target)}
          </p>
        ) : null}
        {trend ? (
          <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{trend}</p>
        ) : null}
        {helper && (
          <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{helper}</p>
        )}
      </div>
    </div>
  );
};

const StatCard = ({ icon: Icon, label, value, helper }) => (
  <div className="bg-white border border-slate-200 rounded-2xl px-5 py-4 flex items-center gap-4 shadow-[0_1px_3px_rgba(15,23,42,0.08)]">
    <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-100">
      <Icon size={18} className="text-indigo-600" />
    </div>
    <div className="min-w-0">
      <p className="text-[11px] text-slate-500 uppercase tracking-[0.14em] font-semibold">
        {label}
      </p>
      <p className="text-xl font-bold text-slate-900 leading-tight tabular-nums">{value}</p>
      {helper && (
        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
          {helper}
        </p>
      )}
    </div>
  </div>
);

// ---------- DASHBOARD ----------
// Cálculo completo dos indicadores da tela (mesma conta para a tela e para a apresentação).
// Recebe filtros explícitos para poder ser rodado por máquina.
const computeOeeMetrics = ({
  rangeStart,
  rangeEnd,
  dataInicioInd,
  dataFimInd,
  historicoProducaoReal,
  historicoParadas,
  capacidadeDiaria,
  turnoHoras,
  velocidadeMpm,
  maquinaId,
  maquinasDisponiveis,
}) => {
  let startISO = normalizeISODateInput(
    rangeStart || dataInicioInd || todayISO()
  );
  let endISO = normalizeISODateInput(rangeEnd || dataFimInd || todayISO());

  if (ISO_DATE_RE.test(startISO) && ISO_DATE_RE.test(endISO) && startISO > endISO) {
    const tmp = startISO;
    startISO = endISO;
    endISO = tmp;
  }

  const startDate = parseISODate(startISO);
  const endDate = parseISODate(endISO);
  if (!startDate || !endDate) {
    return {
      diasNoPeriodo: 0,
      oeeGlobal: 0,
      disponibilidade: 0,
      performance: 0,
      qualidade: 0,
      tempoTotalTurnoMin: 0,
      tempoParadoMin: 0,
      tempoRodandoMin: 0,
      producaoTotalPcs: 0,
      producaoTotalKg: 0,
      producaoTotalRefugoRetrabalho: 0,
      dailyProductionData: [],
      paretoParadasData: [],
      previousSnapshot: null,
      principalParada: null,
      coberturaParetoTop2: 0,
      ganhoPotencialKg: 0,
      janelaCriticaData: [],
      janelaCriticaPrincipal: { slot: "--", duracao: 0, ocorrencias: 0 },
    };
  }

  const maquinaSelecionadaObj = maquinaId
    ? maquinasDisponiveis.find(
        (m) =>
          m.id === maquinaId ||
          m.maquinaId === maquinaId ||
          m.id === maquinaId ||
          m.nomeExibicao === maquinaId
      )
    : null;
  const nomeSelecionado = maquinaSelecionadaObj?.nomeExibicao || "";
  // Máquinas retiradas de uso (ex.: Conformadora de Telhas) não devem
  // entrar em nenhum total do OEE, mesmo com "Todas as Máquinas" selecionado.
  const maquinasInativasKeysOee = new Set(
    CATALOGO_MAQUINAS.filter((m) => !m.ativo).map((m) =>
      normalizeMachineToken(String(m.maquinaId || m.nomeExibicao || ""))
    )
  );
  const turnoMin = (Number(turnoHoras) || 0) * 60;
  const capacidadeKgDia = Number(capacidadeDiaria) || 0;
  const capacidadeKgMin = turnoMin > 0 ? capacidadeKgDia / turnoMin : 0;
  const produtoByCode = new Map(
    (Array.isArray(CATALOGO_PRODUTOS) ? CATALOGO_PRODUTOS : []).map((p) => [
      normalizeProductCode(p?.cod),
      p,
    ])
  );
  const produtoByDesc = new Map(
    (Array.isArray(CATALOGO_PRODUTOS) ? CATALOGO_PRODUTOS : []).map((p) => [
      normalizeTextToken(p?.desc),
      p,
    ])
  );
  const getProdutoInfo = (cod) => produtoByCode.get(normalizeProductCode(cod));
  const getProdutoFromItem = (item) => {
    const codeCandidates = [
      item?.cod,
      item?.codigo,
      item?.CODIGO,
      item?.codProduto,
      item?.produtoCodigo,
    ];
    for (const code of codeCandidates) {
      const foundByCode = getProdutoInfo(code);
      if (foundByCode) return foundByCode;
    }
    const descCandidates = [item?.desc, item?.descricao, item?.DESCRICAO];
    for (const desc of descCandidates) {
      const foundByDesc = produtoByDesc.get(normalizeTextToken(desc));
      if (foundByDesc) return foundByDesc;
    }
    return null;
  };
  const calcPerformancePercent = (metros, kg, tempoMin) => {
    const idealMetros = tempoMin * velocidadeMpm;
    if (idealMetros > 0 && metros > 0) {
      return (metros / idealMetros) * 100;
    }
    const idealKg = tempoMin * capacidadeKgMin;
    if (idealKg > 0 && kg > 0) {
      return (kg / idealKg) * 100;
    }
    return 0;
  };

  // --- FUNÃ‡ÃƒO DE FILTRO CENTRALIZADA (CORRIGIDA) ---
  const filterData = (
    item,
    rangeStartFilter = startISO,
    rangeEndFilter = endISO,
    options = {}
  ) => {
      const { ignoreOriginExclusion = false } = options;
      // 1. Filtro de Data
      const itemISO = getItemDateISO(item);
      if (!itemISO) return false;
      const dataOk =
        ISO_DATE_RE.test(itemISO) && itemISO >= rangeStartFilter && itemISO <= rangeEndFilter;
      
      // 2. Filtro de MÃ¡quina (aceita id ou nome)
      const machineCandidates = [
        item.maquinaId,
        item.maquinaid,
        item.maquina,
        item.maquinaNome,
        item.maquinaExibicao,
        item.nomeMaquina,
        item.equipamento,
        item.eqp,
      ];
      const machineTokens = machineCandidates
        .map((value) => normalizeMachineToken(value))
        .filter(Boolean);
      const tokenSelecionado = normalizeMachineToken(maquinaId);
      const tokenNomeSelecionado = normalizeMachineToken(nomeSelecionado);
      const selectedTokens = [tokenSelecionado, tokenNomeSelecionado].filter(Boolean);

      const maquinaAtivaOk = !machineTokens.some((tk) => maquinasInativasKeysOee.has(tk));

      const maquinaOk =
        maquinaAtivaOk &&
        (!maquinaId ||
          selectedTokens.some((tkSel) => machineTokens.some((tkReg) => tkReg === tkSel)));

      const isProducao =
        "cod" in item || "qtd" in item || "pesoTotal" in item || "pesoPorPeca" in item;
      const origem = String(item.origem || "").toUpperCase();
      const origemOk =
        ignoreOriginExclusion ||
        !isProducao ||
        ORIGENS_PERMITIDAS_OEE.has(origem);

      return dataOk && maquinaOk && origemOk;
  };

  const prodFiltradaPrincipal = Array.isArray(historicoProducaoReal)
    ? historicoProducaoReal.filter(filterData)
    : [];
  const prodFiltradaComOrigens = Array.isArray(historicoProducaoReal)
    ? historicoProducaoReal.filter((item) =>
        filterData(item, startISO, endISO, { ignoreOriginExclusion: true })
      )
    : [];
  const prodFiltrada =
    prodFiltradaPrincipal.length > 0 ? prodFiltradaPrincipal : prodFiltradaComOrigens;

  const prodDiasSet = new Set(
    prodFiltrada
      .map((item) => getItemDateISO(item))
      .filter((iso) => ISO_DATE_RE.test(iso))
  );

  const diasContados = new Set();
  if (endDate >= startDate) {
    for (
      let dt = new Date(startDate);
      dt <= endDate;
      dt = new Date(dt.getTime() + MS_PER_DAY)
    ) {
      const iso = dt.toISOString().split("T")[0];
      const day = dt.getDay();
      const isWeekend = day === 0 || day === 6;
      if (!isWeekend || prodDiasSet.has(iso)) {
        diasContados.add(iso);
      }
    }
  }

  const paradasFiltradas = Array.isArray(historicoParadas)
    ? historicoParadas.filter(filterData)
    : [];

  // --- CÃLCULO DE PARADAS ---
  // Filtra apenas perdas reais (exclui TU001 que é produção)
  const isPerdaReal = (p) => {
    const codMotivo = String(p.codMotivo || p.motivoCodigo || "")
      .trim()
      .toUpperCase();
    return codMotivo !== "TU001";
  };
  const perdasDeDisponibilidade = paradasFiltradas.filter(isPerdaReal);

  const getDuracaoMin = (p) => {
    const parseMinutes = (value) => {
      if (value == null) return 0;
      if (typeof value === "number" && Number.isFinite(value)) return value;
      const raw = String(value).trim().replace(",", ".");
      const num = Number(raw);
      if (Number.isFinite(num)) return num;
      const match = raw.match(/-?\d+(\.\d+)?/);
      return match ? Number(match[0]) : 0;
    };

    const direto = parseMinutes(p.duracao) || parseMinutes(p.duracaoMinutos);
    if (direto) return direto;

    const paraMin = (hhmm) => {
      if (!hhmm || typeof hhmm !== "string" || !hhmm.includes(":")) return 0;
      const [h, m] = hhmm.split(":").map((v) => Number(v));
      return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
    };

    const inicio = p.horaInicio || p.inicio;
    const fim = p.horaFim || p.fim;
    const diff = paraMin(fim) - paraMin(inicio);
    return diff > 0 ? diff : 0;
  };

  const perdasBase = perdasDeDisponibilidade.length
    ? perdasDeDisponibilidade
    : (Array.isArray(historicoParadas)
        ? historicoParadas.filter((item) =>
            filterData(item, startISO, endISO, { ignoreOriginExclusion: true })
          )
        : []
      ).filter(isPerdaReal);

  const summarizePeriod = (snapshotStartISO, snapshotEndISO) => {
    const snapshotStart = parseISODate(snapshotStartISO);
    const snapshotEnd = parseISODate(snapshotEndISO);
    if (!snapshotStart || !snapshotEnd) return null;

    const prodPrincipal = Array.isArray(historicoProducaoReal)
      ? historicoProducaoReal.filter((item) =>
          filterData(item, snapshotStartISO, snapshotEndISO)
        )
      : [];
    const prodComOrigens = Array.isArray(historicoProducaoReal)
      ? historicoProducaoReal.filter((item) =>
          filterData(item, snapshotStartISO, snapshotEndISO, {
            ignoreOriginExclusion: true,
          })
        )
      : [];
    const prod = prodPrincipal.length > 0 ? prodPrincipal : prodComOrigens;

    const prodDays = new Set(
      prod
        .map((item) => getItemDateISO(item))
        .filter((iso) => ISO_DATE_RE.test(iso))
    );

    const diasContadosSnapshot = new Set();
    if (snapshotEnd >= snapshotStart) {
      for (
        let dt = new Date(snapshotStart);
        dt <= snapshotEnd;
        dt = new Date(dt.getTime() + MS_PER_DAY)
      ) {
        const iso = dt.toISOString().split("T")[0];
        const day = dt.getDay();
        const isWeekend = day === 0 || day === 6;
        if (!isWeekend || prodDays.has(iso)) {
          diasContadosSnapshot.add(iso);
        }
      }
    }

    const paradas = Array.isArray(historicoParadas)
      ? historicoParadas.filter((item) =>
          filterData(item, snapshotStartISO, snapshotEndISO)
        )
      : [];

    const perdas = paradas.filter((p) => {
      const codMotivo = String(p.codMotivo || p.motivoCodigo || "").toUpperCase();
      return codMotivo !== "TU001";
    });

    const paradasPorDiaSnapshot = new Map();
    perdas.forEach((p) => {
      const iso = getItemDateISO(p);
      if (!ISO_DATE_RE.test(iso)) return;
      paradasPorDiaSnapshot.set(
        iso,
        (paradasPorDiaSnapshot.get(iso) || 0) + getDuracaoMin(p)
      );
    });

    const diasNoPeriodoSnapshot = new Set([
      ...prodDays,
      ...paradasPorDiaSnapshot.keys(),
    ]).size;
    const tempoTotalTurnoSnapshot = diasNoPeriodoSnapshot * turnoMin;
    const tempoParadoSnapshot = perdas.reduce(
      (acc, p) => acc + getDuracaoMin(p),
      0
    );
    const tempoRodandoSnapshot = Math.max(
      0,
      tempoTotalTurnoSnapshot - tempoParadoSnapshot
    );
    const disponibilidadeSnapshot =
      tempoTotalTurnoSnapshot > 0
        ? (tempoRodandoSnapshot / tempoTotalTurnoSnapshot) * 100
        : 0;

    let producaoTotalMetrosSnapshot = 0;
    let producaoTotalKgSnapshot = 0;
    let producaoBoasSnapshot = 0;
    let producaoRefugoRetrabalhoSnapshot = 0;
    prod.forEach((item) => {
      const qtd = clampNonNegative(Number(item.qtd) || 0);
      const prodInfo = getProdutoFromItem(item);
      const compRegistro = Number(item.comp || item.compMetros || 0);
      const compCatalogo = Number(prodInfo?.comp || 0);
      const comp =
        clampNonNegative(
          prodInfo && prodInfo.custom ? compRegistro : compCatalogo || compRegistro
        );
      producaoTotalMetrosSnapshot += qtd * comp;

      let peso = clampNonNegative(Number(item.pesoTotal) || 0);
      if (!peso && prodInfo) {
        if (prodInfo.custom) {
          const kgMetro = clampNonNegative(Number(prodInfo.kgMetro || 0));
          peso = qtd * comp * kgMetro;
        } else {
          peso = qtd * clampNonNegative(Number(prodInfo.pesoUnit || 0));
        }
      }
      producaoTotalKgSnapshot += peso;

      producaoBoasSnapshot += qtd;
      producaoRefugoRetrabalhoSnapshot +=
        clampNonNegative(Number(item.qtdRefugo) || 0) +
        clampNonNegative(Number(item.qtdRetrabalho) || 0);
    });

    const performanceSnapshot = calcPerformancePercent(
      producaoTotalMetrosSnapshot,
      producaoTotalKgSnapshot,
      tempoRodandoSnapshot
    );
    const producaoTotalPecasSnapshot =
      producaoBoasSnapshot + producaoRefugoRetrabalhoSnapshot;
    const qualidadeSnapshot =
      producaoTotalPecasSnapshot > 0
        ? (producaoBoasSnapshot / producaoTotalPecasSnapshot) * 100
        : 100;
    const oeeSnapshot =
      (disponibilidadeSnapshot / 100) *
      (performanceSnapshot / 100) *
      (qualidadeSnapshot / 100) *
      100;

    return {
      oeeGlobal: oeeSnapshot,
      disponibilidade: disponibilidadeSnapshot,
      performance: performanceSnapshot,
      qualidade: qualidadeSnapshot,
      producaoTotalKg: producaoTotalKgSnapshot,
    };
  };

  const paradasPorDia = new Map();
  perdasBase.forEach((p) => {
    const iso = getItemDateISO(p);
    if (!ISO_DATE_RE.test(iso)) return;
    paradasPorDia.set(iso, (paradasPorDia.get(iso) || 0) + getDuracaoMin(p));
  });

  const diasNoPeriodo = new Set([...prodDiasSet, ...paradasPorDia.keys()]).size;
  const tempoTotalTurnoMin = diasNoPeriodo * (Number(turnoHoras) || 0) * 60;

  const tempoParadoMin = perdasBase.reduce(
    (acc, p) => acc + getDuracaoMin(p),
    0
  );

  const tempoRodandoMin = Math.max(0, tempoTotalTurnoMin - tempoParadoMin);
  const disponibilidade =
    tempoTotalTurnoMin > 0
      ? (tempoRodandoMin / tempoTotalTurnoMin) * 100
      : 0;

  const janelaDuracaoMap = new Map();
  const janelaOcorrenciasMap = new Map();
  perdasBase.forEach((p) => {
    const cod = String(p.codMotivo || p.motivoCodigo || "").trim().toUpperCase();
    if (cod === "PP006") return;
    const ini = p.horaInicio || p.inicio || p.inicioNorm;
    const rawHour = String(ini || "").split(":")[0];
    const hour = Number(rawHour);
    if (!Number.isFinite(hour) || hour < 0 || hour > 23) return;
    const slot = `${String(hour).padStart(2, "0")}:00`;
    const dur = getDuracaoMin(p);
    janelaDuracaoMap.set(slot, (janelaDuracaoMap.get(slot) || 0) + dur);
    janelaOcorrenciasMap.set(slot, (janelaOcorrenciasMap.get(slot) || 0) + 1);
  });

  const janelaCriticaData = Array.from({ length: 24 }, (_, hour) => {
    const slot = `${String(hour).padStart(2, "0")}:00`;
    return {
      slot,
      duracao: Number((janelaDuracaoMap.get(slot) || 0).toFixed(1)),
      ocorrencias: janelaOcorrenciasMap.get(slot) || 0,
    };
  });
  const janelaCriticaPrincipal = janelaCriticaData.reduce(
    (max, item) => (item.duracao > max.duracao ? item : max),
    { slot: "--", duracao: 0, ocorrencias: 0 }
  );
          
  // --- CÃLCULO DE PRODUÃ‡ÃƒO ---
  let producaoTotalPcs = 0;
  let producaoTotalKg = 0;
  let producaoTotalMetros = 0;
  let producaoTotalRefugoRetrabalho = 0;
  const dailyMap = {};

  if (endDate >= startDate) {
    for (
      let dt = new Date(startDate);
      dt <= endDate;
      dt = new Date(dt.getTime() + MS_PER_DAY)
    ) {
      const iso = dt.toISOString().split("T")[0];
      dailyMap[iso] = {
        date: iso,
        pieces: 0,
        weightKg: 0,
        meters: 0,
        refugoRetrabalho: 0,
        paradasMin: paradasPorDia.get(iso) || 0,
        counted: diasContados.has(iso),
        turnoMin,
      };
    }
  }

  prodFiltrada.forEach((item) => {
    const iso = getItemDateISO(item);
    const qtd = clampNonNegative(Number(item.qtd) || 0);
    const prodInfo = getProdutoFromItem(item);
    const compRegistro = Number(item.comp || item.compMetros || 0);
    const compCatalogo = Number(prodInfo?.comp || 0);
    const comp =
      clampNonNegative(
        prodInfo && prodInfo.custom ? compRegistro : compCatalogo || compRegistro
      );

    producaoTotalPcs += qtd;
    producaoTotalMetros += qtd * comp;

    // Usa peso jÃ¡ salvo no registro; se nÃ£o houver, calcula a partir do catÃ¡logo
    let peso = clampNonNegative(Number(item.pesoTotal) || 0);
    if (!peso) {
      if (prodInfo) {
        if (prodInfo.custom) {
          const kgMetro = clampNonNegative(Number(prodInfo.kgMetro || 0));
          peso = qtd * comp * kgMetro;
        } else {
          peso = qtd * clampNonNegative(Number(prodInfo.pesoUnit || 0));
        }
      }
    }

    producaoTotalKg += peso;

    const refugoRetrabalho =
      clampNonNegative(Number(item.qtdRefugo) || 0) +
      clampNonNegative(Number(item.qtdRetrabalho) || 0);
    producaoTotalRefugoRetrabalho += refugoRetrabalho;

    if (dailyMap[iso]) {
      dailyMap[iso].pieces += qtd;
      dailyMap[iso].weightKg += peso;
      dailyMap[iso].meters += qtd * comp;
      dailyMap[iso].refugoRetrabalho += refugoRetrabalho;
    }
  });

  const dailyProductionData = Object.values(dailyMap)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({
      ...d,
      label: formatDateBR(d.date).slice(0, 5),
      disponibilidadeDia:
        d.counted && d.turnoMin > 0
          ? ((Math.max(0, d.turnoMin - d.paradasMin) / d.turnoMin) * 100)
          : 0,
      performanceDia:
        d.counted && Math.max(0, d.turnoMin - d.paradasMin) > 0
          ? (d.meters / (Math.max(0, d.turnoMin - d.paradasMin) * velocidadeMpm)) * 100
          : 0,
      qualidadeDia:
        d.pieces + d.refugoRetrabalho > 0
          ? (d.pieces / (d.pieces + d.refugoRetrabalho)) * 100
          : 100,
      weightKg: Number(d.weightKg.toFixed(1)),
    }));

  // --- PARETO (TOP 5) ---
  const motivosMap = {};
  const motivosLabelMap = {};
  const perdasParaPareto = perdasBase;

  const motivosRegistrosMap = {};
  perdasParaPareto.forEach((p) => {
    const key = getMotivoGroupKey(p);
    const label = sanitizeMojibakeText(
      p.descMotivo || p.descNorm || p.motivoCodigo || p.codMotivo || "Motivo não informado"
    );
    const dur = getDuracaoMin(p);
    motivosMap[key] = (motivosMap[key] || 0) + dur;
    if (!motivosLabelMap[key] || label.length > motivosLabelMap[key].length) {
      motivosLabelMap[key] = label;
    }
    if (!motivosRegistrosMap[key]) motivosRegistrosMap[key] = [];
    motivosRegistrosMap[key].push(p);
  });

  const paretoParadasData = Object.entries(motivosMap)
    .map(([key, duracao]) => ({
      motivo: motivosLabelMap[key] || "Motivo não informado",
      duracao,
      registros: motivosRegistrosMap[key] || [],
    }))
    .sort((a, b) => b.duracao - a.duracao)
    .slice(0, 5);

  // OEE
  const diasPerformance = new Set([...prodDiasSet, ...paradasPorDia.keys()]);
  const tempoTotalTurnoMinPerf = diasPerformance.size * turnoMin;
  const tempoParadoMinPerf = Array.from(diasPerformance).reduce(
    (acc, iso) => acc + (paradasPorDia.get(iso) || 0),
    0
  );
  const tempoRodandoMinPerf = Math.max(0, tempoTotalTurnoMinPerf - tempoParadoMinPerf);
  const performance = calcPerformancePercent(
    producaoTotalMetros,
    producaoTotalKg,
    tempoRodandoMinPerf
  );
  const producaoTotalPecasComPerdas = producaoTotalPcs + producaoTotalRefugoRetrabalho;
  const qualidade =
    producaoTotalPecasComPerdas > 0
      ? (producaoTotalPcs / producaoTotalPecasComPerdas) * 100
      : 100;
  const oeeGlobal =
    (disponibilidade / 100) * (performance / 100) * (qualidade / 100) * 100;

  const diasSpan = Math.max(
    1,
    Math.floor((endDate.getTime() - startDate.getTime()) / MS_PER_DAY) + 1
  );
  const prevEndDate = new Date(startDate.getTime() - MS_PER_DAY);
  const prevStartDate = new Date(prevEndDate.getTime() - (diasSpan - 1) * MS_PER_DAY);
  const prevStartISO = normalizeISODateInput(prevStartDate);
  const prevEndISO = normalizeISODateInput(prevEndDate);
  const previousSnapshot = summarizePeriod(prevStartISO, prevEndISO);

  const totalParetoMin = paretoParadasData.reduce(
    (acc, item) => acc + Number(item.duracao || 0),
    0
  );
  const principalParada = paretoParadasData.length ? paretoParadasData[0] : null;
  const coberturaParetoTop2 =
    totalParetoMin > 0
      ? ((Number(paretoParadasData[0]?.duracao || 0) +
          Number(paretoParadasData[1]?.duracao || 0)) /
          totalParetoMin) *
        100
      : 0;
  const ganhoPotencialKg =
    performance > 0
      ? Math.max(0, ((40 / performance) - 1) * producaoTotalKg)
      : 0;

  return {
    diasNoPeriodo,
    oeeGlobal,
    disponibilidade,
    performance,
    qualidade,
    producaoTotalRefugoRetrabalho,
    tempoTotalTurnoMin,
    tempoParadoMin,
    tempoRodandoMin,
    producaoTotalPcs,
    producaoTotalKg,
    dailyProductionData,
    paretoParadasData,
    previousSnapshot,
    principalParada,
    coberturaParetoTop2,
    ganhoPotencialKg,
    janelaCriticaData,
    janelaCriticaPrincipal,
  };
};

// --- GERAÇÃO DE APRESENTAÇÃO PPTX ---
// Capa → 1 slide por máquina (espelho da tela filtrada) → resumo comparativo.
// Se houver máquina selecionada no filtro, gera só a dela.
const montarApresentacaoOee = async ({
  PptxGenJS,
  rangeStart,
  rangeEnd,
  dataInicioInd,
  dataFimInd,
  historicoProducaoReal,
  historicoParadas,
  capacidadeDiaria,
  turnoHoras,
  velocidadeMpm,
  maquinaId,
  maquinasDisponiveis,
}) => {
  const prs = new PptxGenJS();
  prs.layout = "LAYOUT_WIDE"; // 13.33 × 7.5 in
  prs.title = "Relatório OEE por máquina";
  prs.author = "OEE Analytics";

  let startISO = normalizeISODateInput(rangeStart || dataInicioInd || todayISO());
  let endISO = normalizeISODateInput(rangeEnd || dataFimInd || todayISO());
  if (startISO > endISO) [startISO, endISO] = [endISO, startISO];
  const periodoLabel = `${formatDateBR(startISO)} a ${formatDateBR(endISO)}`;
  const geradoEm = new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

  const FONT = "Calibri";
  const PAL = {
    bg: "F8FAFC", ink: "0F172A", muted: "64748B", faint: "E2E8F0", line: "CBD5E1",
    card: "FFFFFF", accent: "4F46E5", accentLt: "EEF2FF",
    good: "059669", goodLt: "D1FAE5", warn: "D97706", warnLt: "FEF3C7",
    bad: "DC2626", badLt: "FEE2E2", prod: "22C55E", slate: "334155", peak: "F59E0B",
  };
  const W = 13.33;
  const M = 0.35; // margem lateral
  const CW = W - M * 2;

  const nf0 = (v) => Math.round(Number(v) || 0).toLocaleString("pt-BR");
  const pct = (v) => `${(Number(v) || 0).toFixed(1)}%`;
  const pp = (v) => `${v > 0 ? "+" : ""}${(Number(v) || 0).toFixed(1)} p.p.`;
  const truncate = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
  const statusColor = (value, target) => {
    const d = (Number(value) || 0) - target;
    if (d >= 0) return PAL.good;
    if (d >= -10) return PAL.warn;
    return PAL.bad;
  };
  const txt = (slide, text, opts) =>
    slide.addText(text, { fontFace: FONT, color: PAL.ink, margin: 0, ...opts });
  const card = (slide, x, y, w, h, fill = PAL.card) =>
    slide.addShape(prs.ShapeType.rect, { x, y, w, h, fill: { color: fill }, line: { color: PAL.faint, width: 0.75 } });

  const addHeader = (slide, titulo, subtitulo) => {
    slide.background = { color: PAL.bg };
    slide.addShape(prs.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.62, fill: { color: PAL.ink }, line: { type: "none" } });
    slide.addShape(prs.ShapeType.rect, { x: 0, y: 0, w: 0.09, h: 0.62, fill: { color: PAL.accent }, line: { type: "none" } });
    txt(slide, titulo, { x: M, y: 0, w: 8.6, h: 0.62, fontSize: 18, bold: true, color: "FFFFFF", valign: "middle" });
    txt(slide, subtitulo, { x: 8.6, y: 0, w: W - 8.6 - M, h: 0.62, fontSize: 11, color: "CBD5E1", align: "right", valign: "middle" });
  };
  const addFooter = (slide, n) => {
    txt(slide, `Dashboard OEE  ·  ${periodoLabel}  ·  gerado em ${geradoEm}`, {
      x: M, y: 7.18, w: CW - 1, h: 0.22, fontSize: 8, color: PAL.muted,
    });
    txt(slide, String(n), { x: W - M - 1, y: 7.18, w: 1, h: 0.22, fontSize: 8, color: PAL.muted, align: "right" });
  };

  const metricasDe = (maqId) =>
    computeOeeMetrics({
      rangeStart: startISO,
      rangeEnd: endISO,
      dataInicioInd,
      dataFimInd,
      historicoProducaoReal,
      historicoParadas,
      capacidadeDiaria,
      turnoHoras,
      velocidadeMpm,
      maquinaId: maqId,
      maquinasDisponiveis,
    });

  // máquinas no escopo (selecionada, ou todas com produção/parada no período)
  const candidatas = maquinaId
    ? maquinasDisponiveis.filter((m) => m.id === maquinaId || m.nomeExibicao === maquinaId)
    : maquinasDisponiveis;
  const maquinas = candidatas
    .map((m) => ({ ...m, met: metricasDe(m.id) }))
    .filter((m) => maquinaId || m.met.producaoTotalPcs > 0 || m.met.tempoParadoMin > 0);

  if (!maquinas.length) return null;

  // Consolidado: soma as máquinas (cada uma com seu próprio turno). A conta
  // "todas as máquinas" da tela usa um turno só para todas, o que distorce o total.
  const consolidar = () => {
    const todas = metricasDe(""); // só para o pareto geral de motivos
    const soma = (k) => maquinas.reduce((acc, m) => acc + (Number(m.met[k]) || 0), 0);
    const turno = soma("tempoTotalTurnoMin");
    const parado = soma("tempoParadoMin");
    const rodando = maquinas.reduce((acc, m) => acc + Math.max(0, m.met.tempoTotalTurnoMin - m.met.tempoParadoMin), 0);
    const pecas = soma("producaoTotalPcs");
    const perdas = soma("producaoTotalRefugoRetrabalho");
    const disponibilidade = turno > 0 ? (Math.max(0, turno - parado) / turno) * 100 : 0;
    const performance = rodando > 0
      ? maquinas.reduce((acc, m) => acc + m.met.performance * Math.max(0, m.met.tempoTotalTurnoMin - m.met.tempoParadoMin), 0) / rodando
      : 0;
    const qualidade = pecas + perdas > 0 ? (pecas / (pecas + perdas)) * 100 : 100;
    return {
      oeeGlobal: (disponibilidade / 100) * (performance / 100) * (qualidade / 100) * 100,
      disponibilidade,
      performance,
      qualidade,
      tempoTotalTurnoMin: turno,
      tempoParadoMin: parado,
      producaoTotalPcs: pecas,
      producaoTotalKg: soma("producaoTotalKg"),
      paretoParadasData: todas.paretoParadasData,
    };
  };
  const geral = maquinaId ? maquinas[0].met : consolidar();
  let pagina = 0;

  // ═════════════════════════ CAPA ═════════════════════════
  {
    const sl = prs.addSlide();
    pagina += 1;
    sl.background = { color: PAL.ink };
    sl.addShape(prs.ShapeType.rect, { x: 0, y: 0, w: 0.16, h: 7.5, fill: { color: PAL.accent }, line: { type: "none" } });
    txt(sl, "RELATÓRIO DE PERFORMANCE", { x: 0.9, y: 2.0, w: 11, h: 0.4, fontSize: 14, bold: true, color: "A5B4FC", charSpacing: 3 });
    txt(sl, maquinaId ? maquinas[0].nomeExibicao : "OEE por máquina", { x: 0.9, y: 2.45, w: 11.5, h: 1.1, fontSize: 44, bold: true, color: "FFFFFF" });
    txt(sl, periodoLabel, { x: 0.9, y: 3.6, w: 11, h: 0.5, fontSize: 20, color: "CBD5E1" });
    const resumoCapa = maquinaId
      ? `OEE ${pct(geral.oeeGlobal)}  ·  Disponibilidade ${pct(geral.disponibilidade)}  ·  ${nf0(geral.producaoTotalPcs)} peças`
      : `${maquinas.length} máquinas  ·  OEE geral ${pct(geral.oeeGlobal)}  ·  Disponibilidade ${pct(geral.disponibilidade)}  ·  ${nf0(geral.producaoTotalPcs)} peças`;
    txt(sl, resumoCapa, { x: 0.9, y: 4.5, w: 11.5, h: 0.4, fontSize: 14, color: "94A3B8" });
    txt(sl, `Gerado em ${geradoEm}`, { x: 0.9, y: 6.8, w: 6, h: 0.3, fontSize: 10, color: "64748B" });
  }

  // ═══════════════════ SLIDE POR MÁQUINA ═══════════════════
  const slideMaquina = (nome, met) => {
    const sl = prs.addSlide();
    pagina += 1;
    addHeader(sl, truncate(nome, 48), periodoLabel);
    const prev = met.previousSnapshot || {};

    // 1) Gauges: OEE · Disponibilidade · Performance · Qualidade
    const gauges = [
      { label: "OEE", value: met.oeeGlobal, meta: META_KPIS.oeeGlobal, prev: prev.oeeGlobal },
      { label: "Disponibilidade", value: met.disponibilidade, meta: META_KPIS.disponibilidade, prev: prev.disponibilidade },
      { label: "Performance", value: met.performance, meta: META_KPIS.performance, prev: prev.performance },
      { label: "Qualidade", value: met.qualidade, meta: META_KPIS.qualidade, prev: prev.qualidade },
    ];
    const gW = (CW - 0.2 * 3) / 4;
    gauges.forEach((g, i) => {
      const x = M + i * (gW + 0.2);
      const y = 0.8;
      const h = 1.25;
      const cor = statusColor(g.value, g.meta);
      card(sl, x, y, gW, h);
      sl.addShape(prs.ShapeType.rect, { x, y, w: 0.06, h, fill: { color: cor }, line: { type: "none" } });
      txt(sl, g.label.toUpperCase(), { x: x + 0.22, y: y + 0.12, w: gW - 0.4, h: 0.22, fontSize: 9, bold: true, color: PAL.muted, charSpacing: 1.5 });
      txt(sl, pct(g.value), { x: x + 0.22, y: y + 0.36, w: gW - 0.4, h: 0.5, fontSize: 28, bold: true, color: cor });
      const delta = Number.isFinite(Number(g.prev)) ? (Number(g.value) || 0) - Number(g.prev) : null;
      const linha2 = `Meta ${g.meta}%  ·  ${pp((Number(g.value) || 0) - g.meta)}` +
        (delta == null ? "" : `   |   vs anterior ${pp(delta)}`);
      txt(sl, linha2, { x: x + 0.22, y: y + 0.9, w: gW - 0.3, h: 0.24, fontSize: 9, color: PAL.muted });
    });

    // 2) Indicadores de apoio
    const pecasDias = met.diasNoPeriodo > 0 ? met.producaoTotalPcs / met.diasNoPeriodo : 0;
    const jan = met.janelaCriticaPrincipal || { slot: "--", duracao: 0, ocorrencias: 0 };
    const stats = [
      { label: "Produção", value: `${nf0(met.producaoTotalPcs)} un.`, sub: `${nf0(met.producaoTotalKg)} kg  ·  ${nf0(pecasDias)} un./dia` },
      { label: "Tempo parado", value: `${nf0(met.tempoParadoMin)} min`, sub: met.tempoTotalTurnoMin > 0 ? `${pct((met.tempoParadoMin / met.tempoTotalTurnoMin) * 100)} do turno` : "—" },
      { label: "Tempo de turno", value: `${nf0(met.tempoTotalTurnoMin)} min`, sub: `${met.diasNoPeriodo} dia(s) com registro` },
      { label: "Janela crítica", value: jan.duracao > 0 ? jan.slot : "—", sub: jan.duracao > 0 ? `${nf0(jan.duracao)} min em ${jan.ocorrencias} parada(s)` : "sem paradas" },
    ];
    stats.forEach((s, i) => {
      const x = M + i * (gW + 0.2);
      const y = 2.17;
      card(sl, x, y, gW, 0.78);
      txt(sl, s.label.toUpperCase(), { x: x + 0.22, y: y + 0.08, w: gW - 0.4, h: 0.2, fontSize: 8, bold: true, color: PAL.muted, charSpacing: 1.2 });
      txt(sl, s.value, { x: x + 0.22, y: y + 0.27, w: gW - 0.4, h: 0.3, fontSize: 17, bold: true });
      txt(sl, s.sub, { x: x + 0.22, y: y + 0.56, w: gW - 0.3, h: 0.18, fontSize: 8.5, color: PAL.muted });
    });

    const chartBase = {
      fontFace: FONT,
      catAxisLabelFontFace: FONT,
      valAxisLabelFontFace: FONT,
      catAxisLabelColor: PAL.muted,
      valAxisLabelColor: PAL.muted,
      catAxisLineShow: true,
      catAxisLineColor: PAL.line,
      valAxisLineShow: false,
      valGridLine: { color: "EEF2F6", style: "solid", size: 0.5 },
      showLegend: false,
      dataLabelFontFace: FONT,
    };

    // 3) Produção diária
    const yCharts = 3.08;
    const hCharts = 2.3;
    const wProd = 7.55;
    card(sl, M, yCharts, wProd, hCharts);
    txt(sl, "Produção diária (peças)", { x: M + 0.2, y: yCharts + 0.1, w: 5, h: 0.26, fontSize: 11, bold: true });
    const daily = met.dailyProductionData || [];
    if (daily.some((d) => d.pieces > 0)) {
      sl.addChart(prs.ChartType.bar, [{ name: "Peças", labels: daily.map((d) => d.label), values: daily.map((d) => d.pieces) }], {
        ...chartBase,
        x: M + 0.1, y: yCharts + 0.38, w: wProd - 0.2, h: hCharts - 0.45,
        barDir: "col",
        barGapWidthPct: 40,
        chartColors: [PAL.prod],
        catAxisLabelFontSize: daily.length > 20 ? 7 : 8,
        valAxisLabelFontSize: 8,
        valAxisLabelFormatCode: "#,##0",
        showValue: daily.length <= 23,
        dataLabelFontSize: 7,
        dataLabelColor: PAL.slate,
        dataLabelFormatCode: "#,##0;;;",
        dataLabelPosition: "outEnd",
      });
    } else {
      txt(sl, "Sem produção apontada no período.", { x: M + 0.2, y: yCharts + 1.0, w: wProd - 0.4, h: 0.4, fontSize: 11, color: PAL.muted, align: "center" });
    }

    // 4) Top 5 motivos de parada
    const xPar = M + wProd + 0.2;
    const wPar = CW - wProd - 0.2;
    card(sl, xPar, yCharts, wPar, hCharts);
    const pareto = met.paretoParadasData || [];
    const totPar = met.tempoParadoMin || 0;
    txt(sl, "Top 5 motivos de parada", { x: xPar + 0.2, y: yCharts + 0.1, w: wPar - 0.4, h: 0.26, fontSize: 11, bold: true });
    if (pareto.length) {
      sl.addChart(prs.ChartType.bar, [{
        name: "Minutos",
        labels: pareto.map((p) => truncate(p.motivo, 30)),
        values: pareto.map((p) => Math.round(p.duracao)),
      }], {
        ...chartBase,
        x: xPar + 0.05, y: yCharts + 0.38, w: wPar - 0.15, h: hCharts - 0.45,
        barDir: "bar",
        barGapWidthPct: 45,
        chartColors: [PAL.bad],
        catAxisOrientation: "maxMin",
        catAxisLabelFontSize: 8,
        valAxisHidden: true,
        valGridLine: { style: "none" },
        showValue: true,
        dataLabelFontSize: 8,
        dataLabelColor: PAL.ink,
        dataLabelFormatCode: '#,##0" min"',
        dataLabelPosition: "outEnd",
      });
    } else {
      txt(sl, "Sem paradas registradas no período.", { x: xPar + 0.2, y: yCharts + 1.0, w: wPar - 0.4, h: 0.4, fontSize: 11, color: PAL.muted, align: "center" });
    }

    // 5) Janela crítica por horário
    const yJan = yCharts + hCharts + 0.14;
    const hJan = 7.08 - yJan;
    card(sl, M, yJan, CW, hJan);
    txt(sl, "Janela crítica por horário (min parados por hora de início)", { x: M + 0.2, y: yJan + 0.08, w: 8, h: 0.24, fontSize: 11, bold: true });
    const janData = met.janelaCriticaData || [];
    if (janData.some((j) => j.duracao > 0)) {
      const picoIdx = janData.reduce((best, j, i) => (j.duracao > janData[best].duracao ? i : best), 0);
      txt(sl, `Pico: ${janData[picoIdx].slot} (${nf0(janData[picoIdx].duracao)} min)`, {
        x: M + CW - 3.2, y: yJan + 0.08, w: 3.0, h: 0.24, fontSize: 9.5, color: PAL.warn, bold: true, align: "right",
      });
      sl.addChart(prs.ChartType.bar, [
        { name: "Parado", labels: janData.map((j) => j.slot.slice(0, 2) + "h"), values: janData.map((j, i) => (i === picoIdx ? 0 : Math.round(j.duracao))) },
        { name: "Pico", labels: janData.map((j) => j.slot.slice(0, 2) + "h"), values: janData.map((j, i) => (i === picoIdx ? Math.round(j.duracao) : 0)) },
      ], {
        ...chartBase,
        x: M + 0.1, y: yJan + 0.32, w: CW - 0.2, h: hJan - 0.36,
        barDir: "col",
        barGrouping: "stacked",
        overlap: 100,
        barGapWidthPct: 35,
        chartColors: [PAL.slate, PAL.peak],
        catAxisLabelFontSize: 8,
        valAxisLabelFontSize: 7,
        valAxisLabelFormatCode: "#,##0",
        showValue: true,
        dataLabelFontSize: 7,
        dataLabelColor: "FFFFFF",
        dataLabelFormatCode: "#,##0;;;",
      });
    } else {
      txt(sl, "Sem paradas com horário de início no período.", { x: M + 0.2, y: yJan + 0.6, w: CW - 0.4, h: 0.4, fontSize: 11, color: PAL.muted, align: "center" });
    }

    // leitura rápida (canto do card de motivos)
    if (pareto.length && totPar > 0) {
      const p0 = pareto[0];
      txt(sl, `${pct((p0.duracao / totPar) * 100)} do parado`, {
        x: xPar + wPar - 1.9, y: yCharts + 0.11, w: 1.7, h: 0.24, fontSize: 9, color: PAL.bad, bold: true, align: "right",
      });
    }

    addFooter(sl, pagina);
  };

  maquinas.forEach((m) => slideMaquina(m.nomeExibicao, m.met));

  // ═══════════════════════ RESUMO ═══════════════════════
  if (maquinas.length > 1) {
    const linhas = [...maquinas].sort((a, b) => b.met.oeeGlobal - a.met.oeeGlobal || b.met.disponibilidade - a.met.disponibilidade);

    // destaques
    const porDisp = [...maquinas].sort((a, b) => a.met.disponibilidade - b.met.disponibilidade);
    const porParado = [...maquinas].sort((a, b) => b.met.tempoParadoMin - a.met.tempoParadoMin);
    const porProd = [...maquinas].sort((a, b) => b.met.producaoTotalPcs - a.met.producaoTotalPcs);
    const motivoGeral = geral.paretoParadasData?.[0];
    const destaques = [
      { titulo: "Maior tempo parado", valor: porParado[0].nomeExibicao, detalhe: `${nf0(porParado[0].met.tempoParadoMin)} min · ${pct(porParado[0].met.tempoTotalTurnoMin > 0 ? (porParado[0].met.tempoParadoMin / porParado[0].met.tempoTotalTurnoMin) * 100 : 0)} do turno`, cor: PAL.bad },
      { titulo: "Menor disponibilidade", valor: porDisp[0].nomeExibicao, detalhe: `${pct(porDisp[0].met.disponibilidade)} · meta ${META_KPIS.disponibilidade}%`, cor: PAL.warn },
      { titulo: "Maior produção", valor: porProd[0].nomeExibicao, detalhe: `${nf0(porProd[0].met.producaoTotalPcs)} un. · ${nf0(porProd[0].met.producaoTotalKg)} kg`, cor: PAL.good },
      { titulo: "Motivo nº 1 (geral)", valor: motivoGeral ? truncate(motivoGeral.motivo, 34) : "—", detalhe: motivoGeral ? `${nf0(motivoGeral.duracao)} min · ${pct(geral.tempoParadoMin > 0 ? (motivoGeral.duracao / geral.tempoParadoMin) * 100 : 0)} do parado` : "", cor: PAL.accent },
    ];

    const header = ["Máquina", "OEE", "Disp.", "Perf.", "Qual.", "Produção (un.)", "Parado (min)", "% turno", "Principal motivo"].map((t, i) => ({
      text: t,
      options: { bold: true, color: "FFFFFF", fill: { color: PAL.ink }, align: i === 0 || i === 8 ? "left" : "center" },
    }));
    const cel = (text, extra = {}) => ({ text, options: { align: "center", ...extra } });
    const corPct = (v, meta) => ({ color: statusColor(v, meta), bold: true });
    const body = linhas.map((m, idx) => {
      const t = m.met;
      const fill = { color: idx % 2 ? "F8FAFC" : "FFFFFF" };
      const pctTurno = t.tempoTotalTurnoMin > 0 ? (t.tempoParadoMin / t.tempoTotalTurnoMin) * 100 : 0;
      return [
        { text: truncate(m.nomeExibicao, 30), options: { bold: true, fill } },
        cel(pct(t.oeeGlobal), { ...corPct(t.oeeGlobal, META_KPIS.oeeGlobal), fill }),
        cel(pct(t.disponibilidade), { ...corPct(t.disponibilidade, META_KPIS.disponibilidade), fill }),
        cel(pct(t.performance), { ...corPct(t.performance, META_KPIS.performance), fill }),
        cel(pct(t.qualidade), { ...corPct(t.qualidade, META_KPIS.qualidade), fill }),
        cel(nf0(t.producaoTotalPcs), { fill }),
        cel(nf0(t.tempoParadoMin), { fill }),
        cel(pct(pctTurno), { fill }),
        { text: truncate(t.paretoParadasData?.[0]?.motivo || "—", 34), options: { color: PAL.muted, fill } },
      ];
    });
    const totalRow = [
      { text: "Total / geral", options: { bold: true, fill: { color: PAL.accentLt } } },
      cel(pct(geral.oeeGlobal), { ...corPct(geral.oeeGlobal, META_KPIS.oeeGlobal), fill: { color: PAL.accentLt } }),
      cel(pct(geral.disponibilidade), { ...corPct(geral.disponibilidade, META_KPIS.disponibilidade), fill: { color: PAL.accentLt } }),
      cel(pct(geral.performance), { ...corPct(geral.performance, META_KPIS.performance), fill: { color: PAL.accentLt } }),
      cel(pct(geral.qualidade), { ...corPct(geral.qualidade, META_KPIS.qualidade), fill: { color: PAL.accentLt } }),
      cel(nf0(geral.producaoTotalPcs), { bold: true, fill: { color: PAL.accentLt } }),
      cel(nf0(geral.tempoParadoMin), { bold: true, fill: { color: PAL.accentLt } }),
      cel(pct(geral.tempoTotalTurnoMin > 0 ? (geral.tempoParadoMin / geral.tempoTotalTurnoMin) * 100 : 0), { bold: true, fill: { color: PAL.accentLt } }),
      { text: truncate(motivoGeral?.motivo || "—", 34), options: { color: PAL.muted, fill: { color: PAL.accentLt } } },
    ];

    // quebra a tabela em páginas para não estourar o slide
    const POR_PAGINA = 12;
    const blocos = [];
    for (let i = 0; i < body.length; i += POR_PAGINA) blocos.push(body.slice(i, i + POR_PAGINA));

    blocos.forEach((bloco, bi) => {
      const sl = prs.addSlide();
      pagina += 1;
      addHeader(sl, blocos.length > 1 ? `Resumo do período (${bi + 1}/${blocos.length})` : "Resumo do período", periodoLabel);

      let yTab = 0.8;
      if (bi === 0) {
        const dW = (CW - 0.2 * 3) / 4;
        destaques.forEach((d, i) => {
          const x = M + i * (dW + 0.2);
          card(sl, x, 0.8, dW, 1.05);
          sl.addShape(prs.ShapeType.rect, { x, y: 0.8, w: 0.06, h: 1.05, fill: { color: d.cor }, line: { type: "none" } });
          txt(sl, d.titulo.toUpperCase(), { x: x + 0.22, y: 0.9, w: dW - 0.35, h: 0.2, fontSize: 8, bold: true, color: PAL.muted, charSpacing: 1.2 });
          txt(sl, truncate(d.valor, 30), { x: x + 0.22, y: 1.12, w: dW - 0.35, h: 0.36, fontSize: 15, bold: true, color: d.cor, fit: "shrink" });
          txt(sl, d.detalhe, { x: x + 0.22, y: 1.5, w: dW - 0.35, h: 0.22, fontSize: 9, color: PAL.muted });
        });
        yTab = 2.05;
      }

      const rows = [header, ...bloco];
      if (bi === blocos.length - 1) rows.push(totalRow);
      const rowH = Math.min(0.36, (6.8 - yTab) / rows.length);
      sl.addTable(rows, {
        x: M, y: yTab, w: CW,
        colW: [2.75, 0.85, 0.85, 0.85, 0.85, 1.3, 1.15, 0.9, 3.13],
        rowH,
        fontFace: FONT,
        fontSize: 10,
        color: PAL.ink,
        valign: "middle",
        border: { type: "solid", color: PAL.faint, pt: 0.5 },
        margin: [0, 0.08, 0, 0.08],
      });
      txt(sl, `Ordenado por OEE. Total = soma das máquinas listadas (turno de cada máquina). Cores: verde = na meta · laranja = até 10 p.p. abaixo · vermelho = mais de 10 p.p. abaixo. Metas: OEE ${META_KPIS.oeeGlobal}% · Disp. ${META_KPIS.disponibilidade}% · Perf. ${META_KPIS.performance}% · Qual. ${META_KPIS.qualidade}%.`, {
        x: M, y: 6.92, w: CW, h: 0.22, fontSize: 8, color: PAL.muted, italic: true,
      });
      addFooter(sl, pagina);
    });
  }

  const slugMaq = maquinaId
    ? `-${normalizeMachineToken(maquinas[0].nomeExibicao).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
    : "";
  return { prs, fileName: `apresentacao-oee${slugMaq}-${startISO}-${endISO}.pptx` };
};


export default function OeeDashboard({
  historicoProducaoReal,
  historicoParadas,
  maquinasExtras = [],
  dataInicioInd,
  dataFimInd,
  capacidadeDiaria,
  turnoHoras,
}) {
  const [rangeStart, setRangeStart] = useState(dataInicioInd);
  const [rangeEnd, setRangeEnd] = useState(dataFimInd);
  const [rangeStartDraft, setRangeStartDraft] = useState(dataInicioInd);
  const [rangeEndDraft, setRangeEndDraft] = useState(dataFimInd);
  const lastValidStartRef = useRef(normalizeISODateInput(dataInicioInd || todayISO()));
  const lastValidEndRef = useRef(normalizeISODateInput(dataFimInd || todayISO()));
  const [selectedDayISO, setSelectedDayISO] = useState("");
  const [paretoModal, setParetoModal] = useState(null); // { motivo, registros }
  const lastRangeStartRef = useRef(dataInicioInd || todayISO());
  const lastRangeEndRef = useRef(dataFimInd || todayISO());
  const [metricMode, setMetricMode] = useState("pieces"); // 'pieces' | 'weight'
  const [preset, setPreset] = useState("custom"); 
  const [velocidadeMpm, setVelocidadeMpm] = useState(
    DEFAULT_VELOCIDADE_M_POR_MIN
  );
  const [velocidadeDraft, setVelocidadeDraft] = useState(
    String(DEFAULT_VELOCIDADE_M_POR_MIN)
  );
  
  // NOVO: Estado para filtro de mÃ¡quina
  const [maquinaId, setMaquinaId] = useState("");

  // Conferência de apontamento (Access): calendário de máquinas apontadas/não apontadas por dia
  const [conferenciaAberta, setConferenciaAberta] = useState(false);
  const [confInicio, setConfInicio] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [confFim, setConfFim] = useState(() => todayISO());
  const [confDiaSelecionado, setConfDiaSelecionado] = useState(null);

  // sincroniza com filtros externos
  useEffect(() => {
    setRangeStart(dataInicioInd);
    setRangeEnd(dataFimInd);
    setRangeStartDraft(formatDateBR(dataInicioInd || ""));
    setRangeEndDraft(formatDateBR(dataFimInd || ""));
    setSelectedDayISO("");
    lastRangeStartRef.current = dataInicioInd || todayISO();
    lastRangeEndRef.current = dataFimInd || todayISO();
    if (ISO_DATE_RE.test(normalizeISODateInput(dataInicioInd || ""))) {
      lastValidStartRef.current = normalizeISODateInput(dataInicioInd);
    }
    if (ISO_DATE_RE.test(normalizeISODateInput(dataFimInd || ""))) {
      lastValidEndRef.current = normalizeISODateInput(dataFimInd);
    }
    setPreset("custom");
  }, [dataInicioInd, dataFimInd]);

  useEffect(() => {
    const nextStart = normalizeISODateInput(rangeStartDraft);
    const nextEnd = normalizeISODateInput(rangeEndDraft);
    if (
      (nextStart && !ISO_DATE_RE.test(nextStart)) ||
      (nextEnd && !ISO_DATE_RE.test(nextEnd))
    ) {
      return;
    }
    const id = setTimeout(() => {
      setRangeStart(nextStart);
      setRangeEnd(nextEnd);
      if (!selectedDayISO) {
        lastRangeStartRef.current = nextStart || todayISO();
        lastRangeEndRef.current = nextEnd || todayISO();
      }
    }, 250);
    return () => clearTimeout(id);
  }, [rangeStartDraft, rangeEndDraft]);

  // Lista de mÃ¡quinas ativas
  const maquinasCatalogo = useMemo(() => {
    const base = CATALOGO_MAQUINAS.filter((m) => m.ativo);
    // Chaves de máquinas explicitamente desativadas no catálogo
    const inativasKeys = new Set(
      CATALOGO_MAQUINAS.filter((m) => !m.ativo).map((m) =>
        normalizeMachineToken(String(m.maquinaId || m.nomeExibicao || ""))
      )
    );
    const extras = (Array.isArray(maquinasExtras) ? maquinasExtras : [])
      .map((m, idx) => {
        const nome = String(
          m?.nomeExibicao || m?.nome || m?.maquina || m?.maquinaNome || ""
        ).trim();
        const id = String(m?.maquinaId || m?.id || nome || `EXTRA_${idx + 1}`).trim();
        return {
          maquinaId: id,
          nomeExibicao: nome || id,
          ativo: true,
        };
      })
      .filter((m) => {
        const key = normalizeMachineToken(String(m.maquinaId || m.nomeExibicao || ""));
        return !inativasKeys.has(key);
      });

    const byKey = new Map();
    [...base, ...extras].forEach((m) => {
      const id = String(m?.maquinaId || m?.id || "").trim();
      const nome = String(m?.nomeExibicao || m?.nome || "").trim();
      const key = normalizeMachineToken(id || nome);
      if (!key) return;
      if (!byKey.has(key)) {
        byKey.set(key, {
          maquinaId: id || nome,
          nomeExibicao: nome || id,
          ativo: true,
        });
      }
    });

    return Array.from(byKey.values());
  }, [maquinasExtras]);

  // Só entram no filtro as máquinas que de fato têm registro de produção
  // ou parada — evita listar máquinas do catálogo sem nenhum dado.
  const maquinasComDados = useMemo(() => {
    const tokens = new Set();
    const registrar = (item) => {
      const candidatos = [
        item?.maquinaId,
        item?.maquinaid,
        item?.maquina,
        item?.maquinaNome,
        item?.maquinaExibicao,
        item?.nomeMaquina,
        item?.equipamento,
        item?.eqp,
      ];
      candidatos.forEach((c) => {
        const tk = normalizeMachineToken(c);
        if (tk) tokens.add(tk);
      });
    };
    (Array.isArray(historicoProducaoReal) ? historicoProducaoReal : []).forEach(registrar);
    (Array.isArray(historicoParadas) ? historicoParadas : []).forEach(registrar);
    return tokens;
  }, [historicoProducaoReal, historicoParadas]);

  // Para a Conferência de Apontamento: por dia, quais máquinas (token normalizado)
  // tiveram QUALQUER registro (produção ou parada) vindo do Access.
  const registrosPorDiaEMaquina = useMemo(() => {
    const porDia = new Map(); // iso -> Set(token)
    const registrar = (item) => {
      const iso = getItemDateISO(item);
      if (!ISO_DATE_RE.test(iso)) return;
      const candidatos = [
        item?.maquinaId,
        item?.maquinaid,
        item?.maquina,
        item?.maquinaNome,
        item?.maquinaExibicao,
        item?.nomeMaquina,
        item?.equipamento,
        item?.eqp,
      ];
      const tokens = candidatos.map(normalizeMachineToken).filter(Boolean);
      if (!tokens.length) return;
      if (!porDia.has(iso)) porDia.set(iso, new Set());
      const set = porDia.get(iso);
      tokens.forEach((t) => set.add(t));
    };
    (Array.isArray(historicoProducaoReal) ? historicoProducaoReal : []).forEach(registrar);
    (Array.isArray(historicoParadas) ? historicoParadas : []).forEach(registrar);
    return porDia;
  }, [historicoProducaoReal, historicoParadas]);

  const maquinasDisponiveis = useMemo(
    () =>
      maquinasCatalogo
        .map((m) => {
          const id = String(m.maquinaId || m.id || m.nomeExibicao || "").trim();
          if (!id) return null;
          return {
            id,
            nomeExibicao: String(m.nomeExibicao || id),
          };
        })
        .filter(Boolean)
        .filter((m) => {
          if (!maquinasComDados.size) return true; // sem dado nenhum carregado ainda: mostra tudo
          const tk1 = normalizeMachineToken(m.id);
          const tk2 = normalizeMachineToken(m.nomeExibicao);
          return maquinasComDados.has(tk1) || maquinasComDados.has(tk2);
        })
        .sort((a, b) =>
          String(a.nomeExibicao).localeCompare(String(b.nomeExibicao), "pt-BR")
        ),
    [maquinasCatalogo, maquinasComDados]
  );

  // ---------- CONFERÊNCIA DE APONTAMENTO ----------
  // Um bloco de calendário por mês dentro do intervalo [confInicio, confFim],
  // com a % de máquinas (da lista maquinasDisponiveis, todas vindas do Access)
  // que tiveram ao menos um registro naquele dia.
  const conferenciaMeses = useMemo(() => {
    const inicio = parseISODate(normalizeISODateInput(confInicio));
    const fim = parseISODate(normalizeISODateInput(confFim));
    if (!inicio || !fim || !maquinasDisponiveis.length) return [];

    const start = inicio <= fim ? inicio : fim;
    const end = inicio <= fim ? fim : inicio;

    const machineTokens = maquinasDisponiveis.map((m) => ({
      ...m,
      tokens: [normalizeMachineToken(m.id), normalizeMachineToken(m.nomeExibicao)].filter(Boolean),
    }));

    const diaInfo = (iso) => {
      const registrados = registrosPorDiaEMaquina.get(iso);
      const maquinasStatus = machineTokens.map((m) => ({
        id: m.id,
        nomeExibicao: m.nomeExibicao,
        apontada: !!registrados && m.tokens.some((tk) => registrados.has(tk)),
      }));
      const apontadas = maquinasStatus.filter((m) => m.apontada).length;
      const total = maquinasStatus.length;
      const dt = parseISODate(iso);
      const diaSemana = dt ? dt.getDay() : 1;
      const fimDeSemana = diaSemana === 0 || diaSemana === 6;
      const semNenhumRegistro = apontadas === 0;
      return {
        iso,
        maquinasStatus,
        apontadas,
        total,
        pct: total > 0 ? (apontadas / total) * 100 : 0,
        fimDeSemana,
        neutro: fimDeSemana && semNenhumRegistro,
      };
    };

    // Agrupa por mês (ano-mês) preservando a ordem cronológica
    const mesesMap = new Map(); // "YYYY-MM" -> { ano, mes, dias: [{...diaInfo, inMonth, inRange}] }
    for (
      let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
      cursor <= end;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
    ) {
      const ano = cursor.getFullYear();
      const mes = cursor.getMonth();
      const key = `${ano}-${String(mes + 1).padStart(2, "0")}`;
      const primeiroDiaSemana = new Date(ano, mes, 1).getDay();
      const totalDiasMes = new Date(ano, mes + 1, 0).getDate();
      const dias = [];
      // padding do início (dias vazios antes do dia 1)
      for (let i = 0; i < primeiroDiaSemana; i += 1) dias.push(null);
      for (let d = 1; d <= totalDiasMes; d += 1) {
        const dt = new Date(ano, mes, d);
        const iso = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const inRange = dt >= start && dt <= end;
        dias.push({ ...diaInfo(iso), dia: d, inRange });
      }
      mesesMap.set(key, { ano, mes, dias });
    }

    return Array.from(mesesMap.values());
  }, [confInicio, confFim, maquinasDisponiveis, registrosPorDiaEMaquina]);

  const conferenciaResumo = useMemo(() => {
    const diasValidos = conferenciaMeses
      .flatMap((m) => m.dias)
      .filter((d) => d && d.inRange && !d.neutro);
    if (!diasValidos.length) return { mediaPct: 0, diasCompletos: 0, diasComFalha: 0, totalDias: 0 };
    const mediaPct =
      diasValidos.reduce((acc, d) => acc + d.pct, 0) / diasValidos.length;
    const diasCompletos = diasValidos.filter((d) => d.pct >= 100).length;
    const diasComFalha = diasValidos.filter((d) => d.pct < 100).length;
    return { mediaPct, diasCompletos, diasComFalha, totalDias: diasValidos.length };
  }, [conferenciaMeses]);

  const diaSelecionadoInfo = useMemo(() => {
    if (!confDiaSelecionado) return null;
    for (const mes of conferenciaMeses) {
      const found = mes.dias.find((d) => d && d.iso === confDiaSelecionado);
      if (found) return found;
    }
    return null;
  }, [confDiaSelecionado, conferenciaMeses]);

  const applyVelocidade = () => {
    const parsed = Number(velocidadeDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setVelocidadeMpm(parsed);
  };

  const handleSelectDay = (entry) => {
    const iso = entry?.date;
    if (!ISO_DATE_RE.test(String(iso || ""))) return;

    if (selectedDayISO === iso) {
      const restoreStart = lastRangeStartRef.current || todayISO();
      const restoreEnd = lastRangeEndRef.current || todayISO();
      setRangeStart(restoreStart);
      setRangeEnd(restoreEnd);
      setRangeStartDraft(formatDateBR(restoreStart));
      setRangeEndDraft(formatDateBR(restoreEnd));
      setSelectedDayISO("");
      return;
    }

    if (!selectedDayISO) {
      lastRangeStartRef.current = rangeStart || todayISO();
      lastRangeEndRef.current = rangeEnd || todayISO();
    }

    setSelectedDayISO(iso);
    setRangeStart(iso);
    setRangeEnd(iso);
    setRangeStartDraft(formatDateBR(iso));
    setRangeEndDraft(formatDateBR(iso));
  };

  const handlePreset = (type) => {
    const hoje = new Date();
    let start, end;

    if (type === "today") {
      start = hoje;
      end = hoje;
    } else if (type === "7d") {
      end = hoje;
      start = new Date(hoje.getTime() - 6 * MS_PER_DAY);
    } else if (type === "month") {
      end = hoje;
      start = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    } else if (type === "year") {
      end = hoje;
      start = new Date(hoje.getFullYear(), 0, 1);
    } else {
      setPreset("custom");
      return;
    }

    setPreset(type);
    const startISO = start.toISOString().split("T")[0];
    const endISO = end.toISOString().split("T")[0];
    setRangeStart(startISO);
    setRangeEnd(endISO);
    setRangeStartDraft(startISO);
    setRangeEndDraft(endISO);
  };

  const {
    diasNoPeriodo,
    oeeGlobal,
    disponibilidade,
    performance,
    qualidade,
    tempoTotalTurnoMin,
    tempoParadoMin,
    tempoRodandoMin,
    producaoTotalPcs,
    producaoTotalKg,
    producaoTotalRefugoRetrabalho,
    dailyProductionData,
    paretoParadasData,
    previousSnapshot,
    principalParada,
    coberturaParetoTop2,
    ganhoPotencialKg,
    janelaCriticaData,
    janelaCriticaPrincipal,
  } = useMemo(
    () =>
      computeOeeMetrics({
        rangeStart,
        rangeEnd,
        dataInicioInd,
        dataFimInd,
        historicoProducaoReal,
        historicoParadas,
        capacidadeDiaria,
        turnoHoras,
        velocidadeMpm,
        maquinaId,
        maquinasDisponiveis,
      }),
    [
    rangeStart,
    rangeEnd,
    dataInicioInd,
    dataFimInd,
    historicoProducaoReal,
    historicoParadas,
    capacidadeDiaria,
    turnoHoras,
    velocidadeMpm,
    maquinaId, // IMPORTANTE: Recalcula tudo quando troca a mÃ¡quina
    maquinasDisponiveis
  ]);

  const metricLabel =
    metricMode === "pieces" ? "Peças produzidas" : "Peso produzido (kg)";
  const metricKey = metricMode === "pieces" ? "pieces" : "weightKg";
  const deltaOee = oeeGlobal - Number(previousSnapshot?.oeeGlobal || 0);
  const deltaDisp = disponibilidade - Number(previousSnapshot?.disponibilidade || 0);
  const deltaPerf = performance - Number(previousSnapshot?.performance || 0);
  const deltaQual = qualidade - Number(previousSnapshot?.qualidade || 0);

  const parseHoraParaMin = (hhmm) => {
    if (!hhmm || !String(hhmm).includes(":")) return null;
    const [h, m] = String(hhmm).split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
  };

  const getDuracaoRegistro = (p) => {
    const direto = Number(p?.duracaoMinutos ?? p?.duracao);
    if (Number.isFinite(direto) && direto > 0) return direto;

    const ini = p?.horaInicio || p?.inicio || p?.inicioNorm;
    const fim = p?.horaFim || p?.fim || p?.fimNorm;
    const iniMin = parseHoraParaMin(ini);
    const fimMin = parseHoraParaMin(fim);
    if (!Number.isFinite(iniMin) || !Number.isFinite(fimMin)) return 0;

    const diff = fimMin - iniMin;
    return diff > 0 ? diff : 0;
  };

  const paretoInsights = useMemo(() => {
    const registros = paretoModal?.registros || [];
    if (!registros.length) {
      return {
        total: 0,
        media: 0,
        max: 0,
        min: 0,
        maquinasAfetadas: 0,
      };
    }

    const duracoes = registros
      .map((p) => getDuracaoRegistro(p))
      .filter((v) => Number.isFinite(v) && v > 0);

    const total = duracoes.reduce((acc, v) => acc + v, 0);
    const media = duracoes.length ? total / duracoes.length : 0;
    const max = duracoes.length ? Math.max(...duracoes) : 0;
    const min = duracoes.length ? Math.min(...duracoes) : 0;
    const maquinasAfetadas = new Set(
      registros
        .map((p) => p?.maquinaId || p?.maquinaNorm || p?.maquina)
        .filter(Boolean)
    ).size;

    return {
      total,
      media,
      max,
      min,
      maquinasAfetadas,
    };
  }, [paretoModal]);

  // --- GERAÇÃO DE RELATÓRIO PDF ---
  const gerarRelatorioPDF = () => {
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();

    const startISO = normalizeISODateInput(rangeStart || dataInicioInd || todayISO());
    const endISO = normalizeISODateInput(rangeEnd || dataFimInd || todayISO());
    const periodoLabel = `${formatDateBR(startISO)} até ${formatDateBR(endISO)}`;

    // ---------- TEMA MINIMALISTA CLARO ----------
    const C = {
      bg: [255, 255, 255],
      pageBg: [250, 250, 252],
      card: [247, 248, 250],
      cardBorder: [226, 228, 233],
      ink: [22, 24, 30],
      muted: [110, 114, 128],
      faint: [180, 184, 192],
      accent: [79, 70, 229],       // indigo
      accentLight: [237, 233, 254],
      danger: [220, 38, 38],
      dangerLight: [254, 226, 226],
      warn: [217, 119, 6],
      warnLight: [255, 243, 205],
      good: [5, 150, 105],
      goodLight: [209, 250, 229],
      rule: [214, 216, 222],
      white: [255, 255, 255],
    };

    const fillRect = (x, y, w, h, color) => {
      doc.setFillColor(...color);
      doc.rect(x, y, w, h, "F");
    };

    const hRule = (y, color = C.rule) => {
      doc.setDrawColor(...color);
      doc.setLineWidth(0.25);
      doc.line(14, y, W - 14, y);
    };

    const pageHeader = (pageNum, title = "") => {
      // fundo branco
      fillRect(0, 0, W, H, C.bg);
      // linha topo indigo fina
      fillRect(0, 0, W, 1.5, C.accent);

      if (title) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(...C.muted);
        doc.text(title, 14, 8);
      }

      // rodapé
      fillRect(0, H - 10, W, 10, C.card);
      doc.setDrawColor(...C.rule);
      doc.setLineWidth(0.2);
      doc.line(0, H - 10, W, H - 10);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...C.muted);
      doc.text("OEE Analytics · Análise de Paradas por Máquina", 14, H - 4);
      doc.text(`Página ${pageNum}`, W - 14, H - 4, { align: "right" });
      doc.text(periodoLabel, W / 2, H - 4, { align: "center" });
    };

    // ============================================================
    // AGRUPAMENTO DE PARADAS POR MÁQUINA
    // ============================================================
    const startDate = new Date(`${startISO}T00:00:00`);
    const endDate = new Date(`${endISO}T00:00:00`);

    // Exclui máquinas marcadas como inativas no catálogo (ex.: Conformadora
    // de Telhas, retirada de uso) — mesmo critério usado na apresentação PPTX.
    const maquinasInativasKeys = new Set(
      CATALOGO_MAQUINAS.filter((m) => !m.ativo).map((m) =>
        normalizeMachineToken(String(m.maquinaId || m.nomeExibicao || ""))
      )
    );

    const paradasValidas = (Array.isArray(historicoParadas) ? historicoParadas : []).filter((p) => {
      const iso = normalizeISODateInput(
        p.data || p.date || p.dataProducao || p.dataApontamento || p.createdAt || ""
      );
      if (!ISO_DATE_RE.test(iso)) return false;
      const d = new Date(`${iso}T00:00:00`);
      if (d < startDate || d > endDate) return false;
      if (!ORIGENS_PARADAS_CSV.has(String(p.origem || "").toUpperCase())) return false;
      const cod = String(p.codMotivo || p.motivoCodigo || "").toUpperCase();
      if (cod === "TU001") return false;
      const maqKey = normalizeMachineToken(String(p.maquinaId || p.maquinaNorm || p.maquina || ""));
      return !maquinasInativasKeys.has(maqKey);
    });

    const getDurMin = (p) => {
      const direto = Number(p.duracaoMinutos ?? p.duracao);
      if (Number.isFinite(direto) && direto > 0) return direto;
      const paraMin = (hhmm) => {
        if (!hhmm || !String(hhmm).includes(":")) return 0;
        const [h, m] = String(hhmm).split(":").map(Number);
        return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
      };
      const ini = p.horaInicio || p.inicio;
      const fim = p.horaFim || p.fim;
      const diff = paraMin(fim) - paraMin(ini);
      return diff > 0 ? diff : 0;
    };

    // mapeia máquinas
    const maqMap = new Map();
    paradasValidas.forEach((p) => {
      const maqKey = String(p.maquinaId || p.maquinaNorm || p.maquina || "Não informada").trim() || "Não informada";
      const maqNome = maquinasDisponiveis.find(
        (m) => m.id === maqKey || normalizeMachineToken(m.nomeExibicao) === normalizeMachineToken(maqKey)
      )?.nomeExibicao || maqKey;
      if (!maqMap.has(maqNome)) maqMap.set(maqNome, []);
      maqMap.get(maqNome).push(p);
    });

    const maquinasOrdenadas = Array.from(maqMap.entries())
      .map(([nome, paradas]) => {
        const duracoes = paradas.map(getDurMin).filter((v) => v > 0);
        const total = duracoes.reduce((a, b) => a + b, 0);
        const media = duracoes.length ? total / duracoes.length : 0;
        const maxVal = duracoes.length ? Math.max(...duracoes) : 0;
        const minVal = duracoes.length ? Math.min(...duracoes) : 0;

        // média por tipo
        const porTipo = new Map();
        paradas.forEach((p) => {
          const desc = sanitizeMojibakeText(
            p.descMotivo || p.descNorm || p.motivoCodigo || p.codMotivo || "Não informado"
          );
          const dur = getDurMin(p);
          if (!porTipo.has(desc)) porTipo.set(desc, { total: 0, qtd: 0, max: 0 });
          const t = porTipo.get(desc);
          t.total += dur;
          t.qtd += 1;
          if (dur > t.max) t.max = dur;
        });
        const mediaPorTipo = Array.from(porTipo.entries())
          .map(([tipo, s]) => ({
            tipo,
            qtd: s.qtd,
            total: s.total,
            media: s.qtd ? s.total / s.qtd : 0,
            max: s.max,
          }))
          .sort((a, b) => b.total - a.total);

        return { nome, paradas, total, media, maxVal, minVal, qtd: paradas.length, mediaPorTipo };
      })
      .sort((a, b) => b.total - a.total);

    const now = new Date();

    // ============================================================
    // PÁGINAS — UMA POR MÁQUINA
    // ============================================================
    let pageNum = 1;
    let isFirstPage = true;

    maquinasOrdenadas.forEach((maqData) => {
      if (isFirstPage) {
        pageHeader(pageNum++, `Máquina: ${maqData.nome}`);
        isFirstPage = false;
      } else {
        doc.addPage();
        pageHeader(pageNum++, `Máquina: ${maqData.nome}`);
      }

      let curY = 14;

      // === cabeçalho da máquina ===
      fillRect(14, curY, W - 28, 16, C.ink);
      // micro pill colorido
      fillRect(14, curY, 3.5, 16, C.danger);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(...C.white);
      const maqNomeLabel = maqData.nome.length > 55 ? maqData.nome.slice(0, 53) + "…" : maqData.nome;
      doc.text(maqNomeLabel, 21, curY + 10.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...C.faint);
      doc.text(`${maqData.qtd} ocorrência(s)  ·  ${periodoLabel}`, W - 17, curY + 6, { align: "right" });
      doc.text(`Total parado: ${maqData.total.toFixed(0)} min`, W - 17, curY + 12, { align: "right" });
      curY += 22;

      // === 5 tiles de métricas ===
      const tiles = [
        { label: "Total parado",    value: `${maqData.total.toFixed(0)}`,  unit: "min", bg: C.dangerLight,  val: C.danger },
        { label: "Média / evento",  value: `${maqData.media.toFixed(1)}`,  unit: "min", bg: C.warnLight,    val: C.warn   },
        { label: "Maior parada",    value: `${maqData.maxVal.toFixed(0)}`, unit: "min", bg: C.dangerLight,  val: C.danger },
        { label: "Menor parada",    value: `${maqData.minVal.toFixed(0)}`, unit: "min", bg: C.goodLight,    val: C.good   },
        { label: "Ocorrências",     value: `${maqData.qtd}`,               unit: "ev.", bg: C.accentLight,  val: C.accent },
      ];
      const tW = (W - 28 - 4 * 3) / 5;
      tiles.forEach((t, i) => {
        const tx = 14 + i * (tW + 3);
        fillRect(tx, curY, tW, 18, t.bg);
        doc.setDrawColor(...C.cardBorder);
        doc.setLineWidth(0.25);
        doc.rect(tx, curY, tW, 18);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(...C.muted);
        doc.text(t.label.toUpperCase(), tx + tW / 2, curY + 5.5, { align: "center" });
        doc.setFont("helvetica", "bold");
        doc.setFontSize(13);
        doc.setTextColor(...t.val);
        doc.text(t.value, tx + tW / 2, curY + 13, { align: "center" });
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(...C.muted);
        doc.text(t.unit, tx + tW / 2, curY + 17, { align: "center" });
      });
      curY += 24;

      // === MÉDIA POR TIPO DE PARADA ===
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...C.ink);
      doc.text("Média por tipo de parada", 14, curY);
      hRule(curY + 2);
      curY += 6;

      autoTable(doc, {
        startY: curY,
        head: [["Tipo de parada", "Qtd", "Total (min)", "Média (min)", "Maior (min)"]],
        body: maqData.mediaPorTipo.map((t) => [
          t.tipo.length > 52 ? t.tipo.slice(0, 50) + "…" : t.tipo,
          t.qtd,
          t.total.toFixed(0),
          t.media.toFixed(1),
          t.max.toFixed(0),
        ]),
        styles: {
          fillColor: C.white,
          textColor: C.ink,
          lineColor: C.rule,
          lineWidth: 0.2,
          fontSize: 8,
          cellPadding: 2.8,
        },
        headStyles: {
          fillColor: C.ink,
          textColor: C.white,
          fontSize: 7,
          fontStyle: "bold",
          halign: "center",
        },
        columnStyles: {
          0: { cellWidth: "auto" },
          1: { halign: "center", cellWidth: 14 },
          2: { halign: "center", cellWidth: 24 },
          3: { halign: "center", cellWidth: 24, fontStyle: "bold", textColor: C.warn },
          4: { halign: "center", cellWidth: 24, textColor: C.danger },
        },
        didParseCell: (hookData) => {
          if (hookData.section === "body" && hookData.row.index === 0) {
            // destaca linha com maior total
            if (hookData.column.index === 2) {
              hookData.cell.styles.fontStyle = "bold";
              hookData.cell.styles.textColor = C.danger;
            }
          }
        },
        alternateRowStyles: { fillColor: C.pageBg },
        margin: { left: 14, right: 14 },
      });
      curY = doc.lastAutoTable?.finalY + 8 || curY + 10;

      // === TODOS OS EVENTOS ===
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...C.ink);
      doc.text("Todos os eventos — maiores primeiro", 14, curY);
      hRule(curY + 2);
      curY += 6;

      const rows = [...maqData.paradas]
        .sort((a, b) => getDurMin(b) - getDurMin(a))
        .map((p, idx) => {
          const iso = normalizeISODateInput(p.data || p.date || "");
          const dataFmt = ISO_DATE_RE.test(iso) ? iso.split("-").reverse().join("/") : "-";
          const ini = p.horaInicio || p.inicio || p.inicioNorm || "-";
          const fim = p.horaFim || p.fim || p.fimNorm || "-";
          const dur = getDurMin(p);
          const motivo = sanitizeMojibakeText(
            p.descMotivo || p.descNorm || p.motivoCodigo || p.codMotivo || "Não informado"
          );
          const isAcima = dur > maqData.media * 1.5 && dur > 0;
          return { idx: idx + 1, data: dataFmt, ini, fim, dur, durStr: dur > 0 ? `${dur.toFixed(0)} min` : "-", motivo: motivo.length > 45 ? motivo.slice(0, 43) + "…" : motivo, isAcima };
        });

      autoTable(doc, {
        startY: curY,
        head: [["#", "Data", "Início", "Fim", "Duração", "Motivo"]],
        body: rows.map((r) => [r.idx, r.data, r.ini, r.fim, r.durStr, r.motivo]),
        styles: {
          fillColor: C.white,
          textColor: C.ink,
          lineColor: C.rule,
          lineWidth: 0.2,
          fontSize: 8,
          cellPadding: 2.5,
        },
        headStyles: {
          fillColor: C.ink,
          textColor: C.white,
          fontSize: 7,
          fontStyle: "bold",
          halign: "center",
        },
        columnStyles: {
          0: { halign: "center", cellWidth: 10 },
          1: { halign: "center", cellWidth: 22 },
          2: { halign: "center", cellWidth: 18 },
          3: { halign: "center", cellWidth: 18 },
          4: { halign: "center", cellWidth: 22, fontStyle: "bold" },
          5: { cellWidth: "auto" },
        },
        didParseCell: (hookData) => {
          if (hookData.section === "body") {
            const r = rows[hookData.row.index];
            if (r?.isAcima) {
              hookData.cell.styles.fillColor = C.dangerLight;
            }
            if (hookData.column.index === 4) {
              const r2 = rows[hookData.row.index];
              hookData.cell.styles.textColor = r2?.isAcima ? C.danger : C.warn;
            }
          }
        },
        alternateRowStyles: { fillColor: C.pageBg },
        margin: { left: 14, right: 14 },
      });

      const finalY = doc.lastAutoTable?.finalY || curY + 10;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...C.faint);
      doc.text("* Linhas em rosa = duração ≥ 1,5× a média desta máquina", 14, finalY + 5);
    });

    // ============================================================
    // PÁGINA FINAL — RANKING GERAL
    // ============================================================
    doc.addPage();
    pageHeader(pageNum, "Ranking geral");

    let rankY = 14;
    fillRect(14, rankY, W - 28, 13, C.ink);
    fillRect(14, rankY, 3.5, 13, C.accent);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...C.white);
    doc.text("Ranking geral de paradas por máquina", 21, rankY + 9);
    rankY += 18;

    autoTable(doc, {
      startY: rankY,
      head: [["Pos.", "Máquina", "Ocorr.", "Total (min)", "Média (min)", "Maior (min)", "Menor (min)"]],
      body: maquinasOrdenadas.map((m, i) => [
        `${i + 1}°`,
        m.nome.length > 40 ? m.nome.slice(0, 38) + "…" : m.nome,
        m.qtd,
        m.total.toFixed(0),
        m.media.toFixed(1),
        m.maxVal.toFixed(0),
        m.minVal.toFixed(0),
      ]),
      styles: {
        fillColor: C.white,
        textColor: C.ink,
        lineColor: C.rule,
        lineWidth: 0.2,
        fontSize: 8,
        cellPadding: 3,
      },
      headStyles: {
        fillColor: C.ink,
        textColor: C.white,
        fontSize: 7,
        fontStyle: "bold",
        halign: "center",
      },
      columnStyles: {
        0: { halign: "center", cellWidth: 12, fontStyle: "bold" },
        1: { cellWidth: "auto" },
        2: { halign: "center", cellWidth: 18 },
        3: { halign: "center", cellWidth: 24, fontStyle: "bold", textColor: C.danger },
        4: { halign: "center", cellWidth: 24, textColor: C.warn },
        5: { halign: "center", cellWidth: 24, textColor: C.danger },
        6: { halign: "center", cellWidth: 24, textColor: C.good },
      },
      didParseCell: (hookData) => {
        if (hookData.section === "body" && hookData.row.index === 0) {
          hookData.cell.styles.fillColor = C.dangerLight;
        }
      },
      alternateRowStyles: { fillColor: C.pageBg },
      margin: { left: 14, right: 14 },
    });

    // salva
    const nomeArq = `relatorio-paradas-${startISO}-${endISO}.pdf`;
    doc.save(nomeArq);
  };

  // --- GERAÇÃO DE APRESENTAÇÃO PPTX ---
  const gerarApresentacaoPPTX = async () => {
    const PptxGenJS = (await import("pptxgenjs")).default;
    const resultado = await montarApresentacaoOee({
      PptxGenJS,
      rangeStart,
      rangeEnd,
      dataInicioInd,
      dataFimInd,
      historicoProducaoReal,
      historicoParadas,
      capacidadeDiaria,
      turnoHoras,
      velocidadeMpm,
      maquinaId,
      maquinasDisponiveis,
    });
    if (!resultado) {
      window.alert("Nenhuma máquina com produção ou parada no período selecionado.");
      return;
    }
    await resultado.prs.writeFile({ fileName: resultado.fileName });
  };

  // --- LABEL CUSTOMIZADO (BARRAS) ---
  const renderProdLabel = (props) => {
    const { x, y, width, height, value, payload } = props;
    if (!value) return null;
    const display = value.toLocaleString("pt-BR");
    const isSelected =
      selectedDayISO &&
      payload?.date &&
      normalizeISODateInput(payload.date) === selectedDayISO;
    const labelY = isSelected ? y + height / 2 + 4 : y - 4;
    const labelFill = isSelected ? "#0f172a" : "#334155";
    return (
      <text
        x={x + width / 2}
        y={labelY}
        textAnchor="middle"
        fill={labelFill}
        fontSize={10}
        fontWeight={isSelected ? 800 : 400}
      >
        {display}
      </text>
    );
  };

  // --- LABEL CUSTOMIZADO (PARETO) ---
  const renderParetoLabel = (props) => {
    const { x, y, width, height, value } = props;
    if (!value) return null;
    return (
      <text
        x={x + width + 5} 
        y={y + height / 2 + 3}
        textAnchor="start"
        fill="#334155"
        fontSize={10}
        fontWeight="bold"
      >
        {`${value}m`}
      </text>
    );
  };

  return (
    <>
    <div className="flex-1 bg-slate-50 p-8 overflow-y-auto">
      {/* HEADER */}
      <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between mb-8">
        
        {/* TITULO + SELETOR MÃQUINA (JUNTOS) */}
        <div className="flex flex-col md:flex-row gap-4 items-start md:items-center">
            <div>
                <h1 className="text-3xl font-bold flex items-center gap-3 text-slate-900">
                    <Activity className="text-indigo-600" size={30} />
                    Dashboard OEE
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                    Análise de performance industrial
                </p>
            </div>

            {/* SELETOR DE MÃQUINA (Aqui do lado, como pediu) */}
            <div className="flex items-center gap-2 bg-white border border-slate-200 px-3 py-1.5 rounded-lg">
                <Filter size={14} className="text-indigo-600" />
                <select 
                    value={maquinaId}
                    onChange={(e) => setMaquinaId(e.target.value)}
                    className="bg-transparent text-slate-900 text-sm font-medium outline-none cursor-pointer min-w-[140px]"
                >
                    <option value="" className="bg-white">Todas as Máquinas</option>
                    {maquinasDisponiveis.map(m => {
                        const val = m.maquinaId || m.id || m.nomeExibicao;
                        return (
                          <option key={val} value={val} className="bg-white">
                              {m.nomeExibicao}
                          </option>
                        );
                    })}
                </select>
            </div>
        </div>

        {/* CONTROLES DE DATA (DIREITA) */}
        <div className="flex flex-col gap-3 items-stretch md:items-end">
          
          {/* BOTÃ•ES DE ATALHO (PRESETS) - MANTIDOS */}
          <div className="inline-flex rounded-full bg-slate-100 border border-slate-200 text-[11px] overflow-hidden self-end">
            <button
              onClick={() => handlePreset("today")}
              className={`px-3 py-1.5 ${
                preset === "today"
                  ? "bg-indigo-600 text-white font-semibold"
                  : "text-slate-600 hover:bg-white hover:shadow-sm"
              }`}
            >
              Hoje
            </button>
            <button
              onClick={() => handlePreset("7d")}
              className={`px-3 py-1.5 ${
                preset === "7d"
                  ? "bg-indigo-600 text-white font-semibold"
                  : "text-slate-600 hover:bg-white hover:shadow-sm"
              }`}
            >
              7 Dias
            </button>
            <button
              onClick={() => handlePreset("month")}
              className={`px-3 py-1.5 ${
                preset === "month"
                  ? "bg-indigo-600 text-white font-semibold"
                  : "text-slate-600 hover:bg-white hover:shadow-sm"
              }`}
            >
              Mês
            </button>
            <button
              onClick={() => handlePreset("year")}
              className={`px-3 py-1.5 ${
                preset === "year"
                  ? "bg-indigo-600 text-white font-semibold"
                  : "text-slate-600 hover:bg-white hover:shadow-sm"
              }`}
            >
              Ano
            </button>
          </div>

          <div className="flex items-center gap-2 bg-white border border-slate-200 px-3 py-1.5 rounded-lg self-end">
            <span className="text-[10px] text-slate-500 uppercase tracking-[0.18em] font-semibold">
              Velocidade
            </span>
            <input
              type="number"
              min="1"
              step="0.1"
              value={velocidadeDraft}
              onChange={(e) => setVelocidadeDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyVelocidade();
              }}
              className="w-16 bg-transparent text-slate-900 text-sm font-medium outline-none text-right"
            />
            <span className="text-slate-500 text-[11px]">m/min</span>
            <button
              onClick={applyVelocidade}
              className="px-2 py-1 text-[10px] rounded bg-indigo-600 text-white font-semibold hover:bg-indigo-500"
            >
              Aplicar
            </button>
          </div>

          {/* INPUTS DE DATA (VISUAL MELHORADO) */}
          <div className="flex items-center gap-3 bg-white px-4 py-2 rounded-2xl border border-slate-200 text-xs shadow-sm">
            <CalendarDays className="text-slate-500" size={16} />
            <div className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-500 uppercase tracking-[0.16em]">
                Período Selecionado
              </span>
              <div className="flex gap-2 items-center">
                <input
                  type="text"
                  inputMode="text"
                  placeholder="DD/MM/AAAA"
                  value={rangeStartDraft || ""}
                  onChange={(e) => {
                    const next = e.target.value;
                    setRangeStartDraft(next);
                    if (ISO_DATE_RE.test(next)) {
                      lastValidStartRef.current = next;
                    }
                    setPreset("custom");
                  }}
                  onBlur={() => {
                    const normalized = normalizeISODateInput(rangeStartDraft);
                    if (!ISO_DATE_RE.test(normalized)) {
                      const fallback = lastValidStartRef.current || "";
                      setRangeStartDraft(formatDateBR(fallback));
                    } else {
                      lastValidStartRef.current = normalized;
                      setRangeStartDraft(formatDateBR(normalized));
                    }
                  }}
                  className="bg-transparent border border-slate-300 hover:border-slate-400 rounded px-2 py-1 text-xs text-slate-900 outline-none transition-colors"
                />
                <span className="text-slate-500 text-[10px]">até</span>
                <input
                  type="text"
                  inputMode="text"
                  placeholder="DD/MM/AAAA"
                  value={rangeEndDraft || ""}
                  onChange={(e) => {
                    const next = e.target.value;
                    setRangeEndDraft(next);
                    if (ISO_DATE_RE.test(next)) {
                      lastValidEndRef.current = next;
                    }
                    setPreset("custom");
                  }}
                  onBlur={() => {
                    const normalized = normalizeISODateInput(rangeEndDraft);
                    if (!ISO_DATE_RE.test(normalized)) {
                      const fallback = lastValidEndRef.current || "";
                      setRangeEndDraft(formatDateBR(fallback));
                    } else {
                      lastValidEndRef.current = normalized;
                      setRangeEndDraft(formatDateBR(normalized));
                    }
                  }}
                  className="bg-transparent border border-slate-300 hover:border-slate-400 rounded px-2 py-1 text-xs text-slate-900 outline-none transition-colors"
                />
              </div>
            </div>
          </div>

          {/* BOTÕES DE EXPORTAÇÃO */}
          <div className="flex items-center gap-2 self-end">
            <button
              onClick={() => setConferenciaAberta(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-all active:scale-95"
              title="Conferir quais máquinas foram apontadas no Access, por dia"
            >
              <ClipboardCheck size={15} />
              Conferência
            </button>
            <button
              onClick={gerarRelatorioPDF}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-red-500 hover:from-rose-500 hover:to-red-400 text-white text-sm font-semibold shadow-lg shadow-red-900/40 transition-all active:scale-95"
              title="Baixar relatório PDF de paradas por máquina"
            >
              <FileDown size={15} />
              PDF
            </button>
            <button
              onClick={gerarApresentacaoPPTX}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-sm font-semibold shadow-lg shadow-indigo-900/40 transition-all active:scale-95"
              title="Baixar apresentação PowerPoint para diretoria"
            >
              <FileDown size={15} />
              Apresentação
            </button>
          </div>

        </div>
      </header>

      {/* GAUGES */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-5 mb-6">
        <GaugeCard
          label="OEE Global"
          value={oeeGlobal}
          target={META_KPIS.oeeGlobal}
          trend={formatTrend(deltaOee)}
          helper="Reflete disponibilidade real"
        />
        <GaugeCard
          label="Disponibilidade"
          value={disponibilidade}
          target={META_KPIS.disponibilidade}
          trend={formatTrend(deltaDisp)}
          helper={`${tempoRodandoMin.toFixed(0)} min produzindo`}
        />
        <GaugeCard
          label="Performance"
          value={performance}
          target={META_KPIS.performance}
          trend={formatTrend(deltaPerf)}
          helper={`Base ${velocidadeMpm} m/min`}
        />
        <GaugeCard
          label="Qualidade"
          value={qualidade}
          target={META_KPIS.qualidade}
          trend={formatTrend(deltaQual)}
          helper={
            producaoTotalRefugoRetrabalho > 0
              ? `${producaoTotalRefugoRetrabalho.toFixed(0)} pçs refugo/retrabalho`
              : "Sem refugo/retrabalho no período"
          }
        />
      </div>

      {/* RESUMO NUMÃ‰RICO */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-5 mb-4">
        <StatCard
          icon={BarChart3}
          label="Produção (período)"
          value={`${producaoTotalPcs.toLocaleString("pt-BR")} un.`}
          helper={
            producaoTotalKg > 0
              ? `${producaoTotalKg.toLocaleString("pt-BR", {
                  maximumFractionDigits: 1,
                })} kg estimados`
              : "Peso estimado n/d"
          }
        />
        <StatCard
          icon={AlertOctagon}
          label="Tempo parado"
          value={`${tempoParadoMin.toFixed(0)} min`}
          helper={`Exclui horário de almoço/produção`}
        />
        <StatCard
          icon={Clock}
          label="Tempo total de turno"
          value={`${tempoTotalTurnoMin.toFixed(0)} min`}
          helper={`${turnoHoras}h × ${diasNoPeriodo || 0} dia(s)`}
        />
        <StatCard
          icon={Flame}
          label="Janela crítica"
          value={`${janelaCriticaPrincipal.slot}`}
          helper={`${janelaCriticaPrincipal.duracao.toFixed(0)} min em ${janelaCriticaPrincipal.ocorrencias} parada(s)`}
        />
      </div>

      {/* OBSERVAÃ‡ÃƒO */}
      <div className="flex items-start gap-2 text-[11px] text-slate-500 mb-6">
        <AlertCircle size={14} className="mt-[2px] text-amber-600" />
        <p>
          <span className="font-semibold text-emerald-600">Nota:</span> Ao filtrar por máquina, a produção pode aparecer zerada se os registros antigos não tiverem o campo de máquina preenchido.
        </p>
      </div>

      {/* GRÃFICOS */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* PRODUÃ‡ÃƒO DIÃRIA */}
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex justify-between items-center mb-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <TrendingUp size={18} className="text-emerald-600" />
                Produção diária
              </h2>
            </div>
            {selectedDayISO ? (
              <button
                type="button"
                onClick={() => handleSelectDay({ date: selectedDayISO })}
                className="text-[11px] px-2 py-1 rounded-full border border-emerald-500/40 text-emerald-600 bg-emerald-500/10 hover:bg-emerald-500/20"
                title="Limpar filtro do dia"
              >
                Dia {formatDateBR(selectedDayISO)}
              </button>
            ) : null}
            <div className="inline-flex rounded-full bg-slate-100 border border-slate-200 text-[11px] overflow-hidden">
              <button
                onClick={() => setMetricMode("pieces")}
                className={`px-3 py-1.5 ${
                  metricMode === "pieces"
                    ? "bg-indigo-600 text-white font-semibold"
                    : "text-slate-600 hover:bg-white hover:shadow-sm"
                }`}
              >
                Peças
              </button>
              <button
                onClick={() => setMetricMode("weight")}
                className={`px-3 py-1.5 ${
                  metricMode === "weight"
                    ? "bg-indigo-600 text-white font-semibold"
                    : "text-slate-600 hover:bg-white hover:shadow-sm"
                }`}
              >
                Peso (kg)
              </button>
            </div>
          </div>

          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
              <BarChart data={dailyProductionData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" stroke="#64748b" />
                <YAxis stroke="#64748b" />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || !payload.length) return null;
                    const point = payload[0]?.payload || {};
                    const pesoText = `${Number(point.weightKg || 0).toLocaleString("pt-BR")} kg`;
                    const pecasText = `${Number(point.pieces || 0).toLocaleString("pt-BR")} un.`;
                    const destaqueLabel = metricMode === "pieces" ? "Peças produzidas" : "Peso produzido";
                    const destaqueValue = metricMode === "pieces" ? pecasText : pesoText;

                    return (
                      <div className="bg-white border border-slate-300 rounded-lg shadow-xl p-3 min-w-[220px]">
                        <div className="text-[11px] text-slate-500 mb-2 border-b border-slate-200 pb-1">
                          {label}
                        </div>
                        <div className="text-sm text-slate-700 font-semibold mb-2">
                          {destaqueLabel}: <span className="text-emerald-600">{destaqueValue}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mb-2">
                          {metricMode === "pieces" ? "Peso" : "Peças"}:{" "}
                          <span className="text-emerald-600">
                            {metricMode === "pieces" ? pesoText : pecasText}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-500">
                          <div>
                            <div className="uppercase text-[10px] text-slate-500">Perf</div>
                            <div className="text-emerald-600 font-semibold">
                              {Number(payload[0]?.payload?.performanceDia || 0).toFixed(1)}%
                            </div>
                          </div>
                          <div>
                            <div className="uppercase text-[10px] text-slate-500">Disp</div>
                            <div className="text-sky-300 font-semibold">
                              {Number(payload[0]?.payload?.disponibilidadeDia || 0).toFixed(1)}%
                            </div>
                          </div>
                          <div>
                            <div className="uppercase text-[10px] text-slate-500">Qual</div>
                            <div className="text-pink-600 font-semibold">
                              {Number(payload[0]?.payload?.qualidadeDia || 0).toFixed(1)}%
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend />
                <Bar
                  dataKey={metricKey}
                  name={metricLabel}
                  fill="#22c55e"
                  radius={[4, 4, 0, 0]}
                  onClick={(data) => handleSelectDay(data?.payload)}
                >
                  {dailyProductionData.map((entry) => (
                    <Cell
                      key={`cell-${entry.date}`}
                      fill="#22c55e"
                      fillOpacity={
                        selectedDayISO && entry.date !== selectedDayISO ? 0.35 : 1
                      }
                    />
                  ))}
                  <LabelList content={renderProdLabel} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* PARETO DE PARADAS (TOP 5) */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2 mb-4">
            <AlertOctagon size={18} className="text-red-600" />
            Top 5 motivos de parada
          </h2>
          <div className="h-72">
            {paretoParadasData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                Sem paradas no período/filtro
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
                <BarChart
                  data={paretoParadasData}
                  layout="vertical"
                  margin={{ top: 10, right: 30, left: 10, bottom: 10 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke="#e2e8f0"
                  />
                  <XAxis type="number" stroke="#64748b" hide />
                  <YAxis
                    type="category"
                    dataKey="motivo"
                    stroke="#64748b"
                    width={140}
                    fontSize={10}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#020617",
                      border: "1px solid #3f3f46",
                      fontSize: 12,
                    }}
                    labelStyle={{ color: "#e4e4e7" }}
                    formatter={(value) => [`${value} min`, "Duração"]}
                  />
                  <Bar
                    dataKey="duracao"
                    name="Duração (min)"
                    fill="#ef4444"
                    radius={[0, 4, 4, 0]}
                    barSize={30}
                    style={{ cursor: "pointer" }}
                    onClick={(data) => setParetoModal({ motivo: data.motivo, registros: data.registros || [] })}
                  >
                    <LabelList content={renderParetoLabel} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          <p className="text-[10px] text-slate-500 mt-2">
            *Clique em uma barra para ver os registros. Motivos que mais impactam a disponibilidade.
          </p>
        </div>

        <div className="xl:col-span-3 bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
              <Clock size={18} className="text-amber-600" />
              Janela crítica por horário
            </h2>
            <span className="text-xs text-slate-500">
              Pico: {janelaCriticaPrincipal.slot} ({janelaCriticaPrincipal.duracao.toFixed(0)} min)
            </span>
          </div>

          <div className="h-56">
            {janelaCriticaData.every((p) => Number(p.duracao || 0) === 0) ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                Sem paradas com horário válido no período.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
                <BarChart data={janelaCriticaData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="slot" stroke="#64748b" interval={2} fontSize={10} />
                  <YAxis stroke="#64748b" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#020617",
                      border: "1px solid #3f3f46",
                      fontSize: 12,
                    }}
                    labelStyle={{ color: "#e4e4e7" }}
                    formatter={(value, key, payload) => {
                      if (key === "duracao") return [`${value} min`, "Paradas"];
                      return [value, payload?.name || key];
                    }}
                  />
                  <Bar dataKey="duracao" name="Paradas (min)" radius={[4, 4, 0, 0]}>
                    {janelaCriticaData.map((entry) => (
                      <Cell
                        key={`janela-${entry.slot}`}
                        fill={entry.slot === janelaCriticaPrincipal.slot ? "#f59e0b" : "#334155"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          <p className="text-[10px] text-slate-500 mt-2">
            *Acima mostra em quais horas do dia as paradas mais concentraram minutos.
          </p>
        </div>
      </div>
    </div>

      {/* MODAL CONFERÊNCIA DE APONTAMENTO */}
      {conferenciaAberta && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
          onClick={() => {
            setConferenciaAberta(false);
            setConfDiaSelecionado(null);
          }}
        >
          <div
            className="bg-white border border-slate-300 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 p-5 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 flex items-center justify-center">
                  <ClipboardCheck size={18} className="text-indigo-600" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 leading-tight">
                    Conferência de Apontamento
                  </h3>
                  <p className="text-xs text-slate-500">
                    {maquinasDisponiveis.length} máquina(s) com apontamento no Access
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setConferenciaAberta(false);
                  setConfDiaSelecionado(null);
                }}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 p-5 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500 uppercase tracking-wide font-semibold">De</span>
                <input
                  type="date"
                  value={confInicio}
                  onChange={(e) => {
                    setConfInicio(e.target.value);
                    setConfDiaSelecionado(null);
                  }}
                  className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-400"
                />
                <span className="text-[11px] text-slate-500 uppercase tracking-wide font-semibold">até</span>
                <input
                  type="date"
                  value={confFim}
                  onChange={(e) => {
                    setConfFim(e.target.value);
                    setConfDiaSelecionado(null);
                  }}
                  className="border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-400"
                />
              </div>
              <div className="ml-auto flex items-center gap-4 text-xs">
                <div>
                  <span className="text-slate-500">Média apontamento: </span>
                  <span
                    className={`font-bold ${
                      conferenciaResumo.mediaPct >= 100
                        ? "text-emerald-600"
                        : conferenciaResumo.mediaPct >= 50
                        ? "text-amber-600"
                        : "text-red-600"
                    }`}
                  >
                    {conferenciaResumo.mediaPct.toFixed(0)}%
                  </span>
                </div>
                <div>
                  <span className="text-emerald-600 font-bold">{conferenciaResumo.diasCompletos}</span>
                  <span className="text-slate-500"> dias completos</span>
                </div>
                <div>
                  <span className="text-red-600 font-bold">{conferenciaResumo.diasComFalha}</span>
                  <span className="text-slate-500"> dias com falha</span>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {conferenciaMeses.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  Selecione um período válido para conferir.
                </p>
              ) : (
                conferenciaMeses.map((mes) => (
                  <div key={`${mes.ano}-${mes.mes}`}>
                    <h4 className="text-sm font-semibold text-slate-700 mb-2 capitalize">
                      {new Date(mes.ano, mes.mes, 1).toLocaleDateString("pt-BR", {
                        month: "long",
                        year: "numeric",
                      })}
                    </h4>
                    <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] text-slate-500 uppercase tracking-wide mb-1">
                      {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => (
                        <div key={i}>{d}</div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1.5">
                      {mes.dias.map((dia, i) => {
                        if (!dia) return <div key={`pad-${i}`} />;
                        if (!dia.inRange) {
                          return (
                            <div
                              key={dia.iso}
                              className="aspect-square rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center text-[11px] text-slate-300"
                            >
                              {dia.dia}
                            </div>
                          );
                        }
                        if (dia.neutro) {
                          return (
                            <button
                              key={dia.iso}
                              onClick={() => setConfDiaSelecionado(dia.iso)}
                              title="Fim de semana sem nenhum registro"
                              className={`aspect-square rounded-lg border flex flex-col items-center justify-center gap-0.5 transition-colors bg-slate-100 hover:bg-slate-200 ${
                                confDiaSelecionado === dia.iso
                                  ? "border-indigo-400 ring-2 ring-indigo-200"
                                  : "border-slate-200"
                              }`}
                            >
                              <span className="text-[11px] text-slate-500">{dia.dia}</span>
                              <span className="text-[10px] text-slate-400">—</span>
                            </button>
                          );
                        }
                        const cor =
                          dia.pct >= 100
                            ? { bg: "bg-emerald-50 hover:bg-emerald-100", border: "border-emerald-200", text: "text-emerald-700" }
                            : dia.pct >= 50
                            ? { bg: "bg-amber-50 hover:bg-amber-100", border: "border-amber-200", text: "text-amber-700" }
                            : { bg: "bg-red-50 hover:bg-red-100", border: "border-red-200", text: "text-red-700" };
                        return (
                          <button
                            key={dia.iso}
                            onClick={() => setConfDiaSelecionado(dia.iso)}
                            title={`${dia.apontadas}/${dia.total} máquinas apontadas`}
                            className={`aspect-square rounded-lg border flex flex-col items-center justify-center gap-0.5 transition-colors ${cor.bg} ${
                              confDiaSelecionado === dia.iso
                                ? "border-indigo-400 ring-2 ring-indigo-200"
                                : cor.border
                            }`}
                          >
                            <span className="text-[11px] text-slate-600">{dia.dia}</span>
                            <span className={`text-xs font-bold ${cor.text}`}>{dia.pct.toFixed(0)}%</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}

              {diaSelecionadoInfo && (
                <div className="border-t border-slate-200 pt-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-sm font-bold text-slate-900">
                      {formatDateBR(diaSelecionadoInfo.iso)} · {diaSelecionadoInfo.apontadas}/
                      {diaSelecionadoInfo.total} máquinas apontadas
                    </h4>
                    <button
                      onClick={() => setConfDiaSelecionado(null)}
                      className="text-xs text-slate-500 hover:text-slate-700"
                    >
                      Fechar
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {diaSelecionadoInfo.maquinasStatus.map((m) => (
                      <div
                        key={m.id}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                          m.apontada ? "bg-emerald-50 border-emerald-200" : "bg-red-50 border-red-200"
                        }`}
                      >
                        {m.apontada ? (
                          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                        ) : (
                          <XCircle size={16} className="text-red-600 shrink-0" />
                        )}
                        <span
                          className={`text-sm truncate ${
                            m.apontada ? "text-emerald-800" : "text-red-800"
                          }`}
                        >
                          {m.nomeExibicao}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL DRILL-DOWN PARETO */}
      {paretoModal && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-100 backdrop-blur-sm"
        onClick={() => setParetoModal(null)}
      >
        <div
          className="bg-white border border-slate-300 rounded-2xl shadow-2xl p-6 w-full max-w-lg mx-4 max-h-[80vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-4 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-red-500/20 flex items-center justify-center">
                <AlertOctagon size={18} className="text-red-600" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 leading-tight">{paretoModal.motivo}</h3>
                <p className="text-xs text-slate-500">{paretoModal.registros.length} registro(s)</p>
              </div>
            </div>
            <button
              onClick={() => setParetoModal(null)}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-4 shrink-0">
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <p className="text-[10px] uppercase tracking-wide text-slate-500">Média</p>
              <p className="text-sm font-bold text-slate-900">{paretoInsights.media.toFixed(1)} min</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <p className="text-[10px] uppercase tracking-wide text-slate-500">Maior parada</p>
              <p className="text-sm font-bold text-red-600">{paretoInsights.max.toFixed(0)} min</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <p className="text-[10px] uppercase tracking-wide text-slate-500">Menor parada</p>
              <p className="text-sm font-bold text-emerald-600">{paretoInsights.min.toFixed(0)} min</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <p className="text-[10px] uppercase tracking-wide text-slate-500">Máquinas afetadas</p>
              <p className="text-sm font-bold text-slate-900">{paretoInsights.maquinasAfetadas}</p>
            </div>
          </div>

          <div className="overflow-y-auto flex-1 space-y-2">
            {paretoModal.registros.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">Nenhum registro encontrado.</p>
            ) : (
              [...paretoModal.registros]
                .sort((a, b) => (a.data || "").localeCompare(b.data || "") || (a.horaInicio || a.inicio || "").localeCompare(b.horaInicio || b.inicio || ""))
                .map((p, i) => {
                  const ini = p.horaInicio || p.inicio || p.inicioNorm || "-";
                  const fim = p.horaFim || p.fim || p.fimNorm || "-";
                  const dur = getDuracaoRegistro(p);
                  const maq = p.maquinaId || p.maquinaNorm || p.maquina || "-";
                  const dataFmt = (p.data || "").split("-").reverse().join("/") || "-";
                  return (
                    <div key={i} className="flex items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl px-4 py-3">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="text-xs font-mono text-slate-500">{dataFmt} &nbsp;{ini} → {fim}</span>
                        <span className="text-xs text-slate-500 truncate">{maq}</span>
                      </div>
                      <span className="text-sm font-bold text-red-600 shrink-0">{dur}m</span>
                    </div>
                  );
                })
            )}
          </div>

          <div className="mt-4 shrink-0 pt-3 border-t border-slate-200 flex justify-between items-center">
            <span className="text-xs text-slate-500">Total</span>
            <span className="text-sm font-bold text-slate-700">
              {paretoInsights.total.toFixed(0)} min
            </span>
          </div>
        </div>
      </div>
    )}
    </>
  );
}

