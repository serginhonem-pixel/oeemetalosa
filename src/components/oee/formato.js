// Formatação e cores compartilhadas pela tela e pela apresentação do OEE.

// ── tokens ──────────────────────────────────────────────────
export const COR = {
  marca: "#0C2D69",
  marcaClaro: "#E8EDF6",
  tinta: "#0F172A",
  texto: "#334155",
  suave: "#64748B",
  linha: "#E2E8F0",
  bom: "#15803D",
  atencao: "#B45309",
  ruim: "#B91C1C",
  TU: "#0C2D69",
  PP: "#CBD5E1",
  IND: "#B91C1C",
  RET: "#D97706",
  pico: "#D97706",
  barra: "#475569",
};

export const nf = (v, casas = 1) =>
  v == null || !Number.isFinite(Number(v))
    ? "n/d"
    : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
export const pct = (v) => (v == null ? "n/d" : `${nf(v)}%`);
export const int = (v) => Math.round(Number(v) || 0).toLocaleString("pt-BR");
export const horas = (min) => {
  const m = Math.round(Number(min) || 0);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
};

export const statusCor = (v, meta) => {
  if (v == null) return COR.suave;
  if (v >= meta) return COR.bom;
  if (v >= meta - 10) return COR.atencao;
  return COR.ruim;
};

