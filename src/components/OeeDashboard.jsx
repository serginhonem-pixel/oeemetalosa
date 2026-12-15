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
import { computeOeeMetrics, montarEstrutura, categoriaApontamento, CATEGORIAS } from "../utils/oeeMetrics";
import {
  Painel,
  Segmentado,
  FaixaIndicadores,
  Tendencia,
  RankingSetores,
  ComposicaoTempo,
  MotivosPerda,
  ProducaoDiaria,
  JanelaHoraria,
  AlertasDados,
} from "./oee/OeeBlocos";
import { horas } from "./oee/formato";
import { montarApresentacaoOee } from "../utils/apresentacaoOee";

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


// ---------- HELPERS ----------

const formatDateBR = (iso) => {
  if (!iso) return "-";
  const normalized = normalizeISODateInput(iso);
  if (!ISO_DATE_RE.test(normalized)) return String(iso);
  const [y, m, d] = normalized.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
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

const todayISO = () => new Date().toISOString().split("T")[0];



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
  const [setorSel, setSetorSel] = useState("");
  const [maquinaKey, setMaquinaKey] = useState("");
  const [accessAtualizadoEm, setAccessAtualizadoEm] = useState("");

  useEffect(() => {
    let vivo = true;
    fetch("/data-import/resumo_import_access.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (vivo && j?.geradoEm) setAccessAtualizadoEm(j.geradoEm);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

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

  const estrutura = useMemo(
    () =>
      montarEstrutura({
        historicoProducaoReal: Array.isArray(historicoProducaoReal) ? historicoProducaoReal : [],
        historicoParadas: Array.isArray(historicoParadas) ? historicoParadas : [],
        maquinasExtras: Array.isArray(maquinasExtras) ? maquinasExtras : [],
      }),
    [historicoProducaoReal, historicoParadas, maquinasExtras]
  );
  const maquinaSel = estrutura.maquinas.find((m) => m.key === maquinaKey) || null;
  const maquinasDoSetor = estrutura.maquinas.filter((m) => !setorSel || m.setor === setorSel);

  const metricas = useMemo(
    () =>
      computeOeeMetrics({
        historicoProducaoReal: Array.isArray(historicoProducaoReal) ? historicoProducaoReal : [],
        historicoParadas: Array.isArray(historicoParadas) ? historicoParadas : [],
        estrutura,
        inicioISO: normalizeISODateInput(rangeStart || dataInicioInd || todayISO()),
        fimISO: normalizeISODateInput(rangeEnd || dataFimInd || todayISO()),
        filtro: { setor: setorSel, maquinaKey },
        velocidadeMpm,
        capacidadeDiaria,
        turnoHoras,
      }),
    [historicoProducaoReal, historicoParadas, estrutura, rangeStart, rangeEnd, dataInicioInd, dataFimInd, setorSel, maquinaKey, velocidadeMpm, capacidadeDiaria, turnoHoras]
  );
  const { total, anterior } = metricas;
  const notaPerformance =
    total.basePerformance === "metros"
      ? `base ${velocidadeMpm} m/min (perfiladeiras de telha)`
      : total.basePerformance === "kg"
      ? "base capacidade em kg/dia"
      : "sem cadência padrão cadastrada para estes equipamentos";

  const selecionarSetor = (setor) => {
    setSetorSel(setor);
    if (maquinaSel && setor && maquinaSel.setor !== setor) setMaquinaKey("");
  };
  const selecionarMaquina = (key, setor) => {
    setMaquinaKey(key);
    if (key && setor) setSetorSel(setor);
  };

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
      // Só perdas (indisponibilidade e regulagem), como na tela.
      if (!CATEGORIAS[categoriaApontamento(p)]?.perda) return false;
      const maqKey = normalizeMachineToken(String(p.maquinaId || p.maquinaNorm || p.maquina || ""));
      if (maquinasInativasKeys.has(maqKey)) return false;
      const m = estrutura.maquinaDoItem(p);
      if (maquinaKey && m?.key !== maquinaKey) return false;
      if (setorSel && m?.setor !== setorSel) return false;
      return true;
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
      historicoProducaoReal: Array.isArray(historicoProducaoReal) ? historicoProducaoReal : [],
      historicoParadas: Array.isArray(historicoParadas) ? historicoParadas : [],
      estrutura,
      inicioISO: metricas.inicioISO,
      fimISO: metricas.fimISO,
      filtro: { setor: setorSel, maquinaKey },
      velocidadeMpm,
      capacidadeDiaria,
      turnoHoras,
      atualizadoEm: accessAtualizadoEm,
    });
    if (!resultado) {
      window.alert("Nenhum apontamento no período e filtro selecionados.");
      return;
    }
    await resultado.prs.writeFile({ fileName: resultado.fileName });
  };


  const presets = [
    { valor: "today", rotulo: "Hoje" },
    { valor: "7d", rotulo: "7 dias" },
    { valor: "month", rotulo: "Mês" },
    { valor: "year", rotulo: "Ano" },
  ];
  const atualizadoTxt = accessAtualizadoEm
    ? new Date(accessAtualizadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "";
  const escopoTxt = maquinaSel ? maquinaSel.nome : setorSel ? `Setor ${setorSel}` : "Todos os setores";
  const semDados = total.apontadoMin === 0 && total.pecas === 0;
  const inputData =
    "w-[6.75rem] bg-white border border-slate-300 hover:border-slate-400 rounded-md px-2 py-1 text-[13px] text-slate-900 tabular-nums outline-none focus:border-[#0C2D69] focus:ring-2 focus:ring-[#0C2D69]/15 transition-colors";
  const botaoSec =
    "inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-400 active:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0C2D69] transition-colors";

  return (
    <>
    <div className="flex-1 overflow-y-auto bg-[#F4F6F9] text-slate-900 selection:bg-[#0C2D69]/15">
      {/* CABEÇALHO */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1600px] mx-auto px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-4 min-w-0">
            <img src="/brand/metalosa-logo.png" alt="Metalosa" className="h-6 w-auto shrink-0" />
            <div className="h-7 w-px bg-slate-200" aria-hidden />
            <div className="min-w-0">
              <h1 className="text-[17px] font-semibold leading-tight text-slate-900">Eficiência dos equipamentos (OEE)</h1>
              <p className="text-[12px] text-slate-500 leading-tight">
                {escopoTxt} · {formatDateBR(metricas.inicioISO)} a {formatDateBR(metricas.fimISO)}
                {atualizadoTxt && <> · Access atualizado {atualizadoTxt}</>}
              </p>
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Segmentado rotulo="Período rápido" opcoes={presets} valor={preset} onChange={handlePreset} />
            <div className="flex items-center gap-1.5">
              <label className="sr-only" htmlFor="oee-de">Data inicial</label>
              <input
                id="oee-de"
                type="text"
                inputMode="numeric"
                placeholder="DD/MM/AAAA"
                value={rangeStartDraft || ""}
                onChange={(e) => {
                  setRangeStartDraft(e.target.value);
                  if (ISO_DATE_RE.test(e.target.value)) lastValidStartRef.current = e.target.value;
                  setPreset("custom");
                }}
                onBlur={() => {
                  const n = normalizeISODateInput(rangeStartDraft);
                  if (!ISO_DATE_RE.test(n)) setRangeStartDraft(formatDateBR(lastValidStartRef.current || ""));
                  else {
                    lastValidStartRef.current = n;
                    setRangeStartDraft(formatDateBR(n));
                  }
                }}
                className={inputData}
              />
              <span className="text-[12px] text-slate-500">a</span>
              <label className="sr-only" htmlFor="oee-ate">Data final</label>
              <input
                id="oee-ate"
                type="text"
                inputMode="numeric"
                placeholder="DD/MM/AAAA"
                value={rangeEndDraft || ""}
                onChange={(e) => {
                  setRangeEndDraft(e.target.value);
                  if (ISO_DATE_RE.test(e.target.value)) lastValidEndRef.current = e.target.value;
                  setPreset("custom");
                }}
                onBlur={() => {
                  const n = normalizeISODateInput(rangeEndDraft);
                  if (!ISO_DATE_RE.test(n)) setRangeEndDraft(formatDateBR(lastValidEndRef.current || ""));
                  else {
                    lastValidEndRef.current = n;
                    setRangeEndDraft(formatDateBR(n));
                  }
                }}
                className={inputData}
              />
            </div>
            <div className="h-6 w-px bg-slate-200 mx-1 hidden md:block" aria-hidden />
            <button type="button" onClick={() => setConferenciaAberta(true)} className={botaoSec} title="Ver quais máquinas foram apontadas no Access, por dia">
              <ClipboardCheck size={15} aria-hidden /> Conferência
            </button>
            <button type="button" onClick={gerarRelatorioPDF} className={botaoSec} title="Baixar relatório PDF de paradas por máquina">
              <FileDown size={15} aria-hidden /> PDF
            </button>
            <button
              type="button"
              onClick={gerarApresentacaoPPTX}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-[#0C2D69] text-[13px] font-semibold text-white hover:bg-[#0A2456] active:bg-[#081d46] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0C2D69] transition-colors"
              title="Baixar apresentação PowerPoint"
            >
              <FileDown size={15} aria-hidden /> Apresentação
            </button>
          </div>
        </div>

        {/* FILTRO SETOR → EQUIPAMENTO */}
        <div className="max-w-[1600px] mx-auto px-6 pb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2 min-w-0 overflow-x-auto">
            <span className="text-[12px] font-medium text-slate-500 shrink-0">Setor</span>
            <Segmentado
              rotulo="Setor"
              opcoes={[{ valor: "", rotulo: "Todos" }, ...estrutura.setores.map((s) => ({ valor: s, rotulo: s }))]}
              valor={setorSel}
              onChange={selecionarSetor}
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="oee-equip" className="text-[12px] font-medium text-slate-500">Equipamento</label>
            <select
              id="oee-equip"
              value={maquinaKey}
              onChange={(e) => {
                const m = estrutura.maquinas.find((x) => x.key === e.target.value);
                selecionarMaquina(e.target.value, m?.setor);
              }}
              className="h-8 bg-white border border-slate-300 hover:border-slate-400 rounded-md pl-2 pr-7 text-[13px] text-slate-900 outline-none focus:border-[#0C2D69] focus:ring-2 focus:ring-[#0C2D69]/15 min-w-[14rem]"
            >
              <option value="">{setorSel ? `Todos de ${setorSel}` : "Todos os equipamentos"}</option>
              {maquinasDoSetor.map((m) => (
                <option key={m.key} value={m.key}>
                  {setorSel ? m.nome : `${m.nome} — ${m.setor}`}
                </option>
              ))}
            </select>
          </div>
          {selectedDayISO && (
            <button type="button" onClick={() => handleSelectDay({ date: selectedDayISO })} className={botaoSec} title="Voltar ao período anterior">
              Dia {formatDateBR(selectedDayISO)} <X size={14} aria-hidden />
            </button>
          )}
          <div className="ml-auto flex items-center gap-2 text-[12px] text-slate-500">
            <label htmlFor="oee-vel">Velocidade padrão das telhas</label>
            <input
              id="oee-vel"
              type="number"
              min="1"
              step="0.1"
              value={velocidadeDraft}
              onChange={(e) => setVelocidadeDraft(e.target.value)}
              onBlur={applyVelocidade}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyVelocidade();
              }}
              className="w-16 h-7 bg-white border border-slate-300 rounded-md px-2 text-right text-[13px] text-slate-900 tabular-nums outline-none focus:border-[#0C2D69] focus:ring-2 focus:ring-[#0C2D69]/15"
            />
            <span>m/min</span>
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-6 py-5 flex flex-col gap-5">
        <AlertasDados alertas={metricas.alertas} />

        {semDados ? (
          <Painel>
            <div className="py-16 text-center">
              <p className="text-[15px] font-semibold text-slate-900">Nenhum apontamento neste período e filtro.</p>
              <p className="mt-1 text-[13px] text-slate-500">
                Amplie o período ou escolha outro setor. A tendência das últimas semanas continua abaixo.
              </p>
            </div>
          </Painel>
        ) : (
          <FaixaIndicadores total={total} anterior={anterior} notaPerformance={notaPerformance} />
        )}

        <Tendencia semanas={metricas.tendencia} />

        <RankingSetores
          porSetor={metricas.porSetor}
          porMaquina={metricas.porMaquina}
          selecionada={maquinaKey}
          onSelecionar={selecionarMaquina}
        />

        <div className="grid grid-cols-1 xl:grid-cols-5 gap-5 items-start">
          <Painel
            className="xl:col-span-3"
            titulo="Por que parou"
            descricao={`Perdas de disponibilidade (indisponibilidade e regulagem): ${horas(total.perdasMin)} no período. Clique num motivo para ver os apontamentos.`}
          >
            <MotivosPerda
              pareto={metricas.pareto}
              totalPerdas={total.perdasMin}
              onAbrir={(p) => setParetoModal({ motivo: p.motivo, registros: p.registros || [] })}
            />
          </Painel>
          <Painel className="xl:col-span-2" titulo="Para onde foi o tempo" descricao={`${horas(total.apontadoMin)} apontadas no Access, pela categoria de cada apontamento.`}>
            <ComposicaoTempo total={total} />
          </Painel>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
          <Painel
            className="xl:col-span-3"
            titulo="Produção por dia"
            descricao="Barras: produção. Linha: disponibilidade do dia. Clique num dia para focar nele."
            acao={
              <Segmentado
                rotulo="Unidade da produção"
                opcoes={[
                  { valor: "pieces", rotulo: "Peças" },
                  { valor: "weight", rotulo: "Peso (kg)" },
                ]}
                valor={metricMode}
                onChange={setMetricMode}
              />
            }
          >
            <ProducaoDiaria diario={metricas.diario} modo={metricMode} diaSelecionado={selectedDayISO} onDia={handleSelectDay} />
          </Painel>
          <Painel
            className="xl:col-span-2"
            titulo="Horário das perdas"
            descricao={metricas.janelaPico.duracao > 0 ? `Pico às ${metricas.janelaPico.slot}: ${horas(metricas.janelaPico.duracao)} em ${metricas.janelaPico.ocorrencias} apontamento(s).` : "Hora de início dos apontamentos de perda."}
          >
            <JanelaHoraria janela={metricas.janela} pico={metricas.janelaPico} />
          </Painel>
        </div>
      </main>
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

