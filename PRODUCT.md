# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **PCP / coordenação de produção** (Metalosa): acompanha as máquinas, cobra apontamento, prepara o material de reunião.
- **Supervisores de setor** (Telha, Perfil, Prensas etc.): olham as próprias máquinas.
- **Diretoria / gerência**: recebe o resultado do período (tela e apresentação PPTX) e decide onde agir.

First question the OEE screen must answer: **"Estamos melhorando?"** (trend over time), then where and why.

## Product Purpose
Internal operations app for Metalosa (telhas, perfis, peças estampadas). The OEE dashboard turns the shop-floor records kept in the Access database into availability, performance, quality and OEE per sector and machine, with loss reasons, so management can see progress and act on the biggest losses.

## Operating Context
- Single source of truth: Access `C:\DadosVBA\BDMETALOSA.accdb`, tables `Producao` (DtFabricacao, Turno, Setor, Operacao, Maquina, CodPc, QtdPcBoa, QtdRef, QtdRet, Responsavel) and `Apontamento` (full shift timeline per machine: Código, Descrição, **Categoria**, Equipamento/Máquina, Setor, Operação, Turno, Data/Hora inicial e final, Responsável).
- Apontamento categories (from the Access itself): **TU** tempo utilizado (running, incl. reduced speed TU003/006/007 and material removal TU004), **PP** parada planejada (meals, planned maintenance, tests), **IND** indisponibilidade (loss), **RET** regulagem/ferramental (loss).
- Scheduled task exports CSVs to `data-import/`, commits and pushes; Vercel deploys on push; Firebase hosting is manual.
- Hierarchy users think in: **Setor → Equipamento**.
- Used on desktop in the office and projected in meetings; the PPTX export goes to directors.

## Capabilities and Constraints
- React 19 + Vite + Tailwind 3 + Recharts; PPTX via pptxgenjs; PDF via jsPDF.
- Metas: OEE 70%, Disponibilidade 85%, Performance 75%, Qualidade 99%.
- Performance has no per-machine/product standard rate yet (open decision); must not be shown as a fake 0%.
- Language: Brazilian Portuguese.

## Brand Commitments
- Metalosa logo: `public/brand/metalosa-logo.png` (navy) and `public/brand/metalosa-logo-branco.png` (white).
- Brand color: navy **#0C2D69** (sampled from the logo).
- User dislikes cards with colored side stripes.

## Evidence on Hand
Real production and stop data in `data-import/*.csv` (exported from Access). No benchmarks or targets beyond the metas above.

## Product Principles
1. The numbers must match the Access and its own categories; trust beats decoration.
2. Show direction (trend) before snapshot.
3. Always drill down Setor → Equipamento → motivo.
4. Flag bad data (future dates, overlaps) instead of hiding it.
