import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Cell,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Box } from 'lucide-react';
import { CandidateRow } from '../types';
import InfoTooltip from './InfoTooltip';

interface DreamteamChartsPanelProps {
  rows: CandidateRow[];
  selectedRow: CandidateRow | null;
  onSelectRow: (row: CandidateRow) => void;
  onOpen3D: (row: CandidateRow) => void;
}

const RADAR_PALETTE = ['#2563EB', '#06B6D4', '#10B981', '#8B5CF6', '#D97706'];

function shortVariantLabel(r: CandidateRow): string {
  if (r.baselineType === 'Parental_Murine') return 'Parental Murine';
  if (r.baselineType === 'Humanized_Original') return 'Humanized Orig';
  return `#${Number(r.CleanNo) || r.No} (K=${r.Mut_Count})`;
}

function heatCellClass(val: number | null, isCa: boolean): string {
  if (val === null || !Number.isFinite(val)) return 'bg-slate-50 text-slate-400 border-slate-200';
  const t1 = isCa ? 0.25 : 0.45;
  const t2 = isCa ? 0.5 : 0.85;
  const t3 = isCa ? 0.85 : 1.3;
  if (val === 0) return 'bg-slate-100 text-slate-600 border-slate-200';
  if (val <= t1) return 'bg-emerald-100/90 text-emerald-950 border-emerald-300/80';
  if (val <= t2) return 'bg-cyan-100/90 text-cyan-950 border-cyan-300/80';
  if (val <= t3) return 'bg-amber-100/90 text-amber-950 border-amber-300/80';
  return 'bg-rose-100/95 text-rose-950 border-rose-300/80';
}

export default function DreamteamChartsPanel({
  rows,
  selectedRow,
  onSelectRow,
  onOpen3D,
}: DreamteamChartsPanelProps) {
  const [heatmapMode, setHeatmapMode] = useState<'all_atom' | 'ca'>('all_atom');
  const [radarSelectedKeys, setRadarSelectedKeys] = useState<string[] | null>(null);

  const hasDockQ = useMemo(
    () => rows.some((r) => r.AF3_DockQ !== null && r.AF3_DockQ > 0),
    [rows]
  );
  const hasAda = useMemo(
    () => rows.some((r) => r.Predicted_ADA_Rate !== null),
    [rows]
  );

  // Scatter 1: AF3_total_CDR_RMSD vs AF3_DockQ (or AF3_pLDDT)
  const structScatter = useMemo(() => {
    return rows
      .filter(
        (r) =>
          r.AF3_total_CDR_RMSD !== null &&
          (hasDockQ ? r.AF3_DockQ !== null : r.AF3_pLDDT !== null)
      )
      .slice(0, 600)
      .map((r) => ({
        x: r.AF3_total_CDR_RMSD!,
        y: hasDockQ ? r.AF3_DockQ! : r.AF3_pLDDT!,
        row: r,
      }));
  }, [rows, hasDockQ]);

  // Scatter 2: Germline Content % vs Predicted_ADA_Rate(%) (or Global_DRB1_Score)
  const immunoScatter = useMemo(() => {
    return rows
      .filter(
        (r) =>
          r.Germline_Content !== null &&
          (hasAda ? r.Predicted_ADA_Rate !== null : r.Global_DRB1_Score !== null)
      )
      .slice(0, 600)
      .map((r) => ({
        x: r.Germline_Content!,
        y: hasAda ? r.Predicted_ADA_Rate! : r.Global_DRB1_Score!,
        row: r,
      }));
  }, [rows, hasAda]);

  // Rows eligible for 6-CDR Heatmap (limit to 16 rows for crisp readability; Dreamteam typically has 6-30)
  const heatmapRows = useMemo(() => {
    const withSubCdrs = rows.filter(
      (r) =>
        r.AF3_VH_CDR1_RMSD !== null ||
        r.AF3_VH_CDR3_RMSD !== null ||
        r.AF3_VL_CDR3_RMSD !== null
    );
    return withSubCdrs.slice(0, 14);
  }, [rows]);

  // Default radar cohort: Humanized Original + Top 3 non-baseline variants
  const defaultRadarKeys = useMemo(() => {
    const picked: string[] = [];
    const hum = rows.find((r) => r.baselineType === 'Humanized_Original');
    if (hum) picked.push(`${hum.CleanNo}__${hum.Name}`);
    const variants = rows.filter((r) => !r.isBaseline).slice(0, 3);
    variants.forEach((v) => picked.push(`${v.CleanNo}__${v.Name}`));
    return picked;
  }, [rows]);

  const activeRadarKeys = useMemo(() => {
    const allKeySet = new Set(rows.map((r) => `${r.CleanNo}__${r.Name}`));
    if (!radarSelectedKeys) return defaultRadarKeys;
    const valid = radarSelectedKeys.filter((k) => allKeySet.has(k));
    return valid.length > 0 ? valid : defaultRadarKeys;
  }, [radarSelectedKeys, defaultRadarKeys, rows]);

  const radarCandidates = useMemo(() => {
    const byKey = new Map(rows.map((r) => [`${r.CleanNo}__${r.Name}`, r]));
    return activeRadarKeys
      .map((k) => byKey.get(k))
      .filter((r): r is CandidateRow => Boolean(r));
  }, [activeRadarKeys, rows]);

  // Build normalized 0-100 multi-objective radar metrics
  const radarData = useMemo(() => {
    if (radarCandidates.length === 0) return [];
    const nonNull = (fn: (r: CandidateRow) => number | null) =>
      rows.map(fn).filter((v): v is number => v !== null && Number.isFinite(v));

    const rmsds = nonNull((r) => r.AF3_total_CDR_RMSD);
    const maxRmsd = Math.max(1.5, ...(rmsds.length ? rmsds : [1.5]));
    const ppls = nonNull((r) => r.ProGen2_Perplexity);
    const minPpl = Math.min(2.5, ...(ppls.length ? ppls : [2.5]));
    const maxPpl = Math.max(5.5, ...(ppls.length ? ppls : [5.5]));
    const adas = nonNull((r) => r.Predicted_ADA_Rate);
    const maxAda = Math.max(20, ...(adas.length ? adas : [20]));

    const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

    const axes: Array<{ metric: string; compute: (r: CandidateRow) => number }> = [
      {
        metric: 'CDR Fidelity',
        compute: (r) =>
          r.AF3_total_CDR_RMSD !== null
            ? clamp((1 - r.AF3_total_CDR_RMSD / (maxRmsd * 1.15)) * 100)
            : 50,
      },
      {
        metric: 'DockQ',
        compute: (r) => (r.AF3_DockQ !== null ? clamp(r.AF3_DockQ * 100) : 50),
      },
      {
        metric: 'AF3 pLDDT',
        compute: (r) => (r.AF3_pLDDT !== null ? clamp(r.AF3_pLDDT) : 50),
      },
      {
        metric: 'Humanness',
        compute: (r) => (r.Germline_Content !== null ? clamp(r.Germline_Content) : 50),
      },
      {
        metric: 'Low ADA Risk',
        compute: (r) =>
          r.Predicted_ADA_Rate !== null
            ? clamp((1 - r.Predicted_ADA_Rate / (maxAda * 1.15)) * 100)
            : 50,
      },
      {
        metric: 'Naturalness',
        compute: (r) =>
          r.ProGen2_Perplexity !== null && maxPpl > minPpl
            ? clamp((1 - (r.ProGen2_Perplexity - minPpl) / (maxPpl - minPpl + 0.5)) * 100)
            : 50,
      },
    ];

    return axes.map((axis) => {
      const point: Record<string, string | number> = { metric: axis.metric };
      radarCandidates.forEach((c) => {
        point[shortVariantLabel(c)] = axis.compute(c);
      });
      return point;
    });
  }, [radarCandidates, rows]);

  const toggleRadarCandidate = (r: CandidateRow) => {
    const key = `${r.CleanNo}__${r.Name}`;
    const curr = activeRadarKeys;
    if (curr.includes(key)) {
      if (curr.length <= 1) return;
      setRadarSelectedKeys(curr.filter((k) => k !== key));
    } else {
      if (curr.length >= 5) {
        setRadarSelectedKeys([...curr.slice(1), key]);
      } else {
        setRadarSelectedKeys([...curr, key]);
      }
    }
  };

  const dotColor = (r: CandidateRow) => {
    if (r.baselineType === 'Parental_Murine') return '#E11D48';
    if (r.baselineType === 'Humanized_Original') return '#D97706';
    if (selectedRow && selectedRow.CleanNo === r.CleanNo && selectedRow.Name === r.Name) {
      return '#06B6D4';
    }
    return '#2563EB';
  };

  return (
    <div className="space-y-5">
      {/* Row 1: Dual Interactive Pareto Scatter Fronts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Chart A: Structural Fidelity Front */}
        <div className="tech-card rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-950">
                Structural Fidelity Pareto Front
              </h3>
              <InfoTooltip
                title="结构保真度帕累托前沿 (CDR RMSD vs DockQ)"
                meaning="横轴为 AlphaFold3 预测的 CDR 全原子均方根偏差 (AF3_total_CDR_RMSD，越低越好)，纵轴为 VH/VL 界面结合质量 DockQ（越高越好，无 DockQ 时显示 pLDDT）。"
                method="左上角为最优帕累托前沿区：意味着该候选分子的 CDR 环空间构象几乎完全复刻了鼠源母本，同时重轻链配对角度高度稳定。"
                recommended="优先挑选位于左上角、AF3_total_CDR_RMSD ≤ 0.8 Å 且 DockQ ≥ 0.90 的蓝点；点击任意散点即可展开序列与理化详情。"
              />
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-600 inline-block" /> Parental
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-600 inline-block" /> Humanized
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" /> Variant
              </span>
            </div>
          </div>

          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 18, bottom: 20, left: 6 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  type="number"
                  dataKey="x"
                  name="CDR RMSD"
                  unit=" Å"
                  tick={{ fontSize: 11, fill: '#475569', fontFamily: 'JetBrains Mono' }}
                  label={{
                    value: 'AF3_total_CDR_RMSD (Å) ← Lower is Better',
                    position: 'insideBottom',
                    offset: -12,
                    fontSize: 11,
                    fill: '#475569',
                  }}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name={hasDockQ ? 'AF3_DockQ' : 'AF3_pLDDT'}
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 11, fill: '#475569', fontFamily: 'JetBrains Mono' }}
                  label={{
                    value: hasDockQ ? 'AF3_DockQ ↑' : 'AF3_pLDDT ↑',
                    angle: -90,
                    position: 'insideLeft',
                    offset: 10,
                    fontSize: 11,
                    fill: '#475569',
                  }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: '#94A3B8' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const r = (payload[0].payload as { row: CandidateRow }).row;
                    return (
                      <div className="bg-white/95 backdrop-blur-md border border-slate-300 shadow-lg rounded-xl p-3 text-xs font-mono space-y-1 max-w-xs">
                        <div className="font-bold text-slate-950 truncate">{shortVariantLabel(r)}</div>
                        <div className="text-[11px] text-slate-500 break-all">{r.Name}</div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-1 border-t border-slate-100 tabular-nums">
                          <span>CDR RMSD: <strong className="text-blue-700">{r.AF3_total_CDR_RMSD?.toFixed(3) ?? '—'} Å</strong></span>
                          <span>DockQ: <strong className="text-emerald-700">{r.AF3_DockQ?.toFixed(3) ?? '—'}</strong></span>
                          <span>pLDDT: <strong>{r.AF3_pLDDT?.toFixed(2) ?? '—'}</strong></span>
                          <span>Germline: <strong>{r.Germline_Content?.toFixed(1) ?? '—'}%</strong></span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={structScatter}
                  onClick={(node: any) => {
                    if (node?.row) onSelectRow(node.row);
                  }}
                  className="cursor-pointer"
                >
                  {structScatter.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={dotColor(entry.row)}
                      fillOpacity={0.9}
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                      r={entry.row.isBaseline ? 7 : 6}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart B: Humanness vs Immunogenicity Front */}
        <div className="tech-card rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-950">
                Humanness vs. Immunogenicity Front
              </h3>
              <InfoTooltip
                title="人源化度 vs 免疫原性风险前沿"
                meaning="横轴为人源化种系同源性 (Germline Content %，越高越接近人类天然抗体)，纵轴为预测临床抗药抗体发生率 Predicted_ADA_Rate(%)（或全局 HLA-DRB1 结合分，越低越安全）。"
                method="右下角为理想临床安全区：既保持高人源化程度，又将 MHC-II 抗原表位免疫原性风险压至最低。"
                recommended="理想临床候选分子通常位于右下角：Germline ≥ 82% 且 Predicted_ADA_Rate ≤ 12%（明显低于鼠源母本）。"
              />
            </div>
            <span className="text-[11px] font-mono text-emerald-700 font-semibold">
              Optimal Zone: Bottom-Right ↘
            </span>
          </div>

          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 18, bottom: 20, left: 6 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  type="number"
                  dataKey="x"
                  name="Germline Content"
                  unit="%"
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 11, fill: '#475569', fontFamily: 'JetBrains Mono' }}
                  label={{
                    value: 'Germline Content (%) → Higher is Better',
                    position: 'insideBottom',
                    offset: -12,
                    fontSize: 11,
                    fill: '#475569',
                  }}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name={hasAda ? 'Predicted ADA (%)' : 'Global DRB1'}
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 11, fill: '#475569', fontFamily: 'JetBrains Mono' }}
                  label={{
                    value: hasAda ? 'Predicted_ADA_Rate (%) ↓' : 'Global_DRB1_Score ↓',
                    angle: -90,
                    position: 'insideLeft',
                    offset: 10,
                    fontSize: 11,
                    fill: '#475569',
                  }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: '#94A3B8' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const r = (payload[0].payload as { row: CandidateRow }).row;
                    return (
                      <div className="bg-white/95 backdrop-blur-md border border-slate-300 shadow-lg rounded-xl p-3 text-xs font-mono space-y-1 max-w-xs">
                        <div className="font-bold text-slate-950 truncate">{shortVariantLabel(r)}</div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-1 border-t border-slate-100 tabular-nums">
                          <span>Germline: <strong className="text-blue-700">{r.Germline_Content?.toFixed(2) ?? '—'}%</strong></span>
                          <span>ADA Rate: <strong className="text-emerald-700">{r.Predicted_ADA_Rate?.toFixed(2) ?? '—'}%</strong></span>
                          <span>DRB1: <strong>{r.Global_DRB1_Score?.toFixed(0) ?? '—'}</strong></span>
                          <span>ProGen2: <strong>{r.ProGen2_Perplexity?.toFixed(2) ?? '—'}</strong></span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={immunoScatter}
                  onClick={(node: any) => {
                    if (node?.row) onSelectRow(node.row);
                  }}
                  className="cursor-pointer"
                >
                  {immunoScatter.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={dotColor(entry.row)}
                      fillOpacity={0.9}
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                      r={entry.row.isBaseline ? 7 : 6}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: 6-CDR Loop Fidelity Micro-Heatmap + 6-Axis Head-to-Head Radar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Chart C: 6-CDR Sub-Loop Fidelity Micro-Heatmap */}
        <div className="xl:col-span-7 tech-card rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-950">
                  6-CDR Loop Structural Fidelity Heatmap
                </h3>
                <InfoTooltip
                  title="6 大 CDR 环精细构象偏差热图 (H1–H3 / L1–L3)"
                  meaning="将总 CDR RMSD 拆解到 VH-CDR1/2/3 与 VL-CDR1/2/3 六个独立互补决定环，精准定位哪个候选体对最关键的 CDR-H3 环保持度最好。"
                  method="支持一键切换 All-Atom（含侧链全原子偏差，对亲和力更敏感）与 Cα（主链骨架偏差）。颜色从翠绿（≤0.45 Å 极佳）过渡到玫瑰红（>1.30 Å 需警惕）。"
                  recommended="抗原结合通常由 CDR-H3 主导。若某候选体总 RMSD 略高但 VH-CDR3 仅 0.17 Å（如 #109），湿实验保活概率往往极高！"
                />
              </div>

              <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => setHeatmapMode('all_atom')}
                  className={`px-2.5 py-1 font-semibold rounded-md cursor-pointer ${
                    heatmapMode === 'all_atom'
                      ? 'bg-white text-blue-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  All-Atom (Å)
                </button>
                <button
                  type="button"
                  onClick={() => setHeatmapMode('ca')}
                  className={`px-2.5 py-1 font-semibold rounded-md cursor-pointer ${
                    heatmapMode === 'ca'
                      ? 'bg-white text-blue-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  Backbone Cα (Å)
                </button>
              </div>
            </div>

            {heatmapRows.length === 0 ? (
              <div className="py-10 text-center text-xs font-mono text-slate-500">
                Sub-CDR RMSD columns not present in this CSV.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-1 text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="text-[11px] text-slate-600">
                      <th className="text-left font-sans font-semibold px-2 py-1">Variant</th>
                      <th className="text-center px-1.5 py-1">VH-H1</th>
                      <th className="text-center px-1.5 py-1">VH-H2</th>
                      <th className="text-center px-1.5 py-1 text-rose-700 font-bold">VH-H3</th>
                      <th className="text-center px-1.5 py-1">VL-L1</th>
                      <th className="text-center px-1.5 py-1">VL-L2</th>
                      <th className="text-center px-1.5 py-1">VL-L3</th>
                      <th className="text-center px-1.5 py-1">3D</th>
                    </tr>
                  </thead>
                  <tbody>
                    {heatmapRows.map((r) => {
                      const vals =
                        heatmapMode === 'all_atom'
                          ? [
                              r.AF3_VH_CDR1_RMSD,
                              r.AF3_VH_CDR2_RMSD,
                              r.AF3_VH_CDR3_RMSD,
                              r.AF3_VL_CDR1_RMSD,
                              r.AF3_VL_CDR2_RMSD,
                              r.AF3_VL_CDR3_RMSD,
                            ]
                          : [
                              r.AF3_VH_CDR1_CA_RMSD,
                              r.AF3_VH_CDR2_CA_RMSD,
                              r.AF3_VH_CDR3_CA_RMSD,
                              r.AF3_VL_CDR1_CA_RMSD,
                              r.AF3_VL_CDR2_CA_RMSD,
                              r.AF3_VL_CDR3_CA_RMSD,
                            ];

                      return (
                        <tr key={`${r.CleanNo}_${r.Name}`}>
                          <td className="px-2 py-1.5 text-left">
                            <button
                              type="button"
                              onClick={() => onSelectRow(r)}
                              className="text-left font-semibold text-slate-900 hover:text-blue-700 cursor-pointer whitespace-nowrap"
                              title={r.Name}
                            >
                              {shortVariantLabel(r)}
                            </button>
                          </td>
                          {vals.map((v, i) => (
                            <td
                              key={i}
                              className={`text-center px-2 py-1.5 rounded-md border font-semibold ${heatCellClass(
                                v,
                                heatmapMode === 'ca'
                              )}`}
                            >
                              {v !== null ? v.toFixed(2) : '—'}
                            </td>
                          ))}
                          <td className="text-center px-1">
                            <button
                              type="button"
                              onClick={() => onOpen3D(r)}
                              className="inline-flex items-center justify-center p-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-700 cursor-pointer"
                              title="Inspect 3D Superposition vs Parental"
                            >
                              <Box className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
            <span>Scale ({heatmapMode === 'all_atom' ? 'All-Atom' : 'Cα'} RMSD):</span>
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900">
                ≤{heatmapMode === 'all_atom' ? '0.45' : '0.25'} Å
              </span>
              <span className="px-1.5 py-0.5 rounded bg-cyan-100 text-cyan-900">
                ≤{heatmapMode === 'all_atom' ? '0.85' : '0.50'} Å
              </span>
              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                ≤{heatmapMode === 'all_atom' ? '1.30' : '0.85'} Å
              </span>
              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900">
                &gt;{heatmapMode === 'all_atom' ? '1.30' : '0.85'} Å
              </span>
            </div>
          </div>
        </div>

        {/* Chart D: 6-Axis Head-to-Head Multi-Variant Radar */}
        <div className="xl:col-span-5 tech-card rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-950">
                  6-Axis Multi-Objective Radar
                </h3>
                <InfoTooltip
                  title="六维成药性综合雷达对比"
                  meaning="将 CDR 保真度、DockQ、AF3 pLDDT、人源化度 (Germline)、低免疫原性 (Low ADA) 及 ProGen2 语言模型自然度统一映射至 0–100 分，一眼比较不同候选体的短板与优势。"
                  method="所有维度均已方向归一化——外圈 (100) 恒为最优表现，内圈 (0) 为较差表现。点击下方候选体标签可自由叠加最多 5 个分子同屏对比。"
                  recommended="推荐将 Humanized Orig 基线与 Top 2–3 候选体叠加：可直观看到回复突变如何大幅拉升 CDR Fidelity 与 DockQ，同时几乎不牺牲 Humanness 与 Low ADA。"
                />
              </div>
              <span className="text-[11px] font-mono text-slate-500">Outer = Optimal (100)</span>
            </div>

            {/* Interactive Variant Toggle Strip */}
            <div className="flex flex-wrap gap-1.5 mb-2">
              {rows.slice(0, 8).map((r) => {
                const key = `${r.CleanNo}__${r.Name}`;
                const activeIdx = activeRadarKeys.indexOf(key);
                const isSelected = activeIdx !== -1;
                const color = isSelected ? RADAR_PALETTE[activeIdx % RADAR_PALETTE.length] : undefined;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleRadarCandidate(r)}
                    style={
                      isSelected
                        ? {
                            borderColor: color,
                            backgroundColor: `${color}15`,
                            color: '#0F172A',
                          }
                        : undefined
                    }
                    className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                      isSelected
                        ? ''
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {isSelected && (
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-1 align-middle"
                        style={{ backgroundColor: color }}
                      />
                    )}
                    {shortVariantLabel(r)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-[265px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="72%">
                <PolarGrid stroke="#CBD5E1" />
                <PolarAngleAxis
                  dataKey="metric"
                  tick={{ fontSize: 11, fill: '#334155', fontFamily: 'JetBrains Mono' }}
                />
                <PolarRadiusAxis
                  angle={30}
                  domain={[0, 100]}
                  tick={{ fontSize: 9, fill: '#94A3B8' }}
                  tickCount={4}
                />
                {radarCandidates.map((c, idx) => {
                  const label = shortVariantLabel(c);
                  const stroke = RADAR_PALETTE[idx % RADAR_PALETTE.length];
                  return (
                    <Radar
                      key={`${c.CleanNo}_${c.Name}`}
                      name={label}
                      dataKey={label}
                      stroke={stroke}
                      fill={stroke}
                      fillOpacity={c.isBaseline ? 0.08 : 0.16}
                      strokeWidth={c.isBaseline ? 1.8 : 2.2}
                      strokeDasharray={c.isBaseline ? '4 3' : undefined}
                    />
                  );
                })}
                <Legend
                  wrapperStyle={{ fontSize: '11px', fontFamily: 'JetBrains Mono' }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    borderColor: '#CBD5E1',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono',
                  }}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
