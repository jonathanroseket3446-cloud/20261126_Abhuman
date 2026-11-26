import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Box,
  CheckSquare,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  FlaskConical,
  LayoutDashboard,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AntibodyType,
  CandidateRow,
  ToolchainSettings,
  WordPreviewDocument,
} from '../types';
import {
  extractBackMutations,
  parseReportCdrIndices,
  parseResultsCsvWithMeta,
  serializeCuratedCsv,
} from '../utils/parser';
import InfoTooltip from './InfoTooltip';
import DreamteamChartsPanel from './DreamteamChartsPanel';
import PdbSuperpositionViewer from './PdbSuperpositionViewer';
import WordReportViewer from './WordReportViewer';

interface ResultsDashboardProps {
  settings: ToolchainSettings;
  remoteContext: {
    batchId: string;
    targetPrefix: string;
    antibodyType: AntibodyType | 'Unknown';
  } | null;
  onClearRemoteContext: () => void;
}

type StudioTab = 'cockpit' | 'structure3d' | 'word';
type ColumnGroup = 'core' | 'af3' | 'immuno' | 'physchem' | 'all43';

interface ColumnDef {
  id: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  sortType?: 'num' | 'str';
  getValue: (r: CandidateRow) => string | number | null | undefined;
  render?: (r: CandidateRow) => React.ReactNode;
}

function fmtNum(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(digits);
}

function rowKey(r: CandidateRow): string {
  return `${r.CleanNo}__${r.Name}`;
}

function buildSynthesisFasta(rows: CandidateRow[]): string {
  const lines: string[] = [];
  for (const r of rows) {
    if (r.VH) {
      lines.push(
        `>${r.CleanNo}_${r.Name}_VH | K=${r.Mut_Count} | RMSD=${fmtNum(r.AF3_total_CDR_RMSD, 3)}`
      );
      lines.push(r.VH);
    }
    if (r.VL) {
      lines.push(
        `>${r.CleanNo}_${r.Name}_VL | K=${r.Mut_Count} | RMSD=${fmtNum(r.AF3_total_CDR_RMSD, 3)}`
      );
      lines.push(r.VL);
    }
  }
  return lines.join('\n') + (lines.length > 0 ? '\n' : '');
}

function buildDomainSegments(
  seqLen: number,
  cdrs: Array<{ name: string; start: number; end: number }>
): Array<{ label: string; start: number; end: number; isCdr: boolean }> {
  if (seqLen <= 0 || cdrs.length === 0) return [];
  const sorted = [...cdrs].sort((a, b) => a.start - b.start);
  const segs: Array<{ label: string; start: number; end: number; isCdr: boolean }> = [];
  let cursor = 1;
  let frIdx = 1;
  for (const c of sorted) {
    if (c.start > cursor) {
      segs.push({ label: `FR${frIdx}`, start: cursor, end: c.start - 1, isCdr: false });
      frIdx += 1;
    }
    segs.push({ label: c.name, start: c.start, end: Math.min(seqLen, c.end), isCdr: true });
    cursor = c.end + 1;
  }
  if (cursor <= seqLen) {
    segs.push({ label: `FR${frIdx}`, start: cursor, end: seqLen, isCdr: false });
  }
  return segs;
}

// All 43 requested _top_dreamteam_report.csv columns with clean typing and formatting
const ALL_43_COLUMNS: ColumnDef[] = [
  { id: 'Mut_No', label: 'Mut_No', align: 'center', sortType: 'str', getValue: (r) => r.Mut_No || '—' },
  {
    id: 'No',
    label: 'No',
    align: 'right',
    sortType: 'num',
    getValue: (r) => Number(r.CleanNo) || 0,
    render: (r) => <span className="font-mono text-slate-700">{r.No || Number(r.CleanNo)}</span>,
  },
  {
    id: 'Name',
    label: 'Name',
    align: 'left',
    sortType: 'str',
    getValue: (r) => r.Name,
    render: (r) => (
      <div className="max-w-[260px]">
        <div className="font-mono text-[12px] font-semibold text-slate-900 truncate" title={r.Name}>
          {r.Name}
        </div>
        {r.baselineType && (
          <span
            className={`text-[10px] font-mono font-bold uppercase ${
              r.baselineType === 'Parental_Murine' ? 'text-rose-700' : 'text-amber-700'
            }`}
          >
            {r.baselineType === 'Parental_Murine' ? '● Parental Baseline' : '● Humanized Baseline'}
          </span>
        )}
      </div>
    ),
  },
  { id: 'Bucket', label: 'Bucket', align: 'center', sortType: 'str', getValue: (r) => r.Bucket || '—' },
  { id: 'Cluster_ID', label: 'Cluster_ID', align: 'center', sortType: 'str', getValue: (r) => r.Cluster_ID || '—' },
  { id: 'Selection_Channel', label: 'Selection_Channel', align: 'left', sortType: 'str', getValue: (r) => r.Selection_Channel || '—' },
  { id: 'Selected_Strategy', label: 'Selected_Strategy', align: 'left', sortType: 'str', getValue: (r) => r.Selected_Strategy || '—' },
  {
    id: 'Mut_Count',
    label: 'Mut_Count',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.Mut_Count,
    render: (r) => <span className="font-mono font-bold text-slate-900">{r.Mut_Count}</span>,
  },

  // VH PhysChem (8 cols)
  { id: 'VH_Length', label: 'VH_Length', align: 'right', sortType: 'num', getValue: (r) => r.VH_Length, render: (r) => fmtNum(r.VH_Length, 0) },
  { id: 'VH_MW', label: 'VH_MW', align: 'right', sortType: 'num', getValue: (r) => r.VH_MW, render: (r) => fmtNum(r.VH_MW, 1) },
  { id: 'VH_pI', label: 'VH_pI', align: 'right', sortType: 'num', getValue: (r) => r.VH_pI, render: (r) => fmtNum(r.VH_pI, 2) },
  { id: 'VH_GRAVY', label: 'VH_GRAVY', align: 'right', sortType: 'num', getValue: (r) => r.VH_GRAVY, render: (r) => fmtNum(r.VH_GRAVY, 3) },
  {
    id: 'VH_Instability',
    label: 'VH_Instability',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.VH_Instability,
    render: (r) => (
      <span className={r.VH_Instability !== null && r.VH_Instability > 40 ? 'text-amber-700 font-semibold' : ''}>
        {fmtNum(r.VH_Instability, 2)}
      </span>
    ),
  },
  { id: 'VH_Charge_pH7.4', label: 'VH_Charge_pH7.4', align: 'right', sortType: 'num', getValue: (r) => r.VH_Charge_pH7_4, render: (r) => fmtNum(r.VH_Charge_pH7_4, 2) },
  {
    id: 'VH_Glyco_Count',
    label: 'VH_Glyco_Count',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.VH_Glyco_Count,
    render: (r) => (
      <span className={r.VH_Glyco_Count && r.VH_Glyco_Count > 0 ? 'text-rose-700 font-bold' : 'text-emerald-700'}>
        {fmtNum(r.VH_Glyco_Count, 0)}
      </span>
    ),
  },
  { id: 'VH_Glyco_Sites', label: 'VH_Glyco_Sites', align: 'left', sortType: 'str', getValue: (r) => r.VH_Glyco_Sites || '—' },

  // VL PhysChem (8 cols)
  { id: 'VL_Length', label: 'VL_Length', align: 'right', sortType: 'num', getValue: (r) => r.VL_Length, render: (r) => fmtNum(r.VL_Length, 0) },
  { id: 'VL_MW', label: 'VL_MW', align: 'right', sortType: 'num', getValue: (r) => r.VL_MW, render: (r) => fmtNum(r.VL_MW, 1) },
  { id: 'VL_pI', label: 'VL_pI', align: 'right', sortType: 'num', getValue: (r) => r.VL_pI, render: (r) => fmtNum(r.VL_pI, 2) },
  { id: 'VL_GRAVY', label: 'VL_GRAVY', align: 'right', sortType: 'num', getValue: (r) => r.VL_GRAVY, render: (r) => fmtNum(r.VL_GRAVY, 3) },
  {
    id: 'VL_Instability',
    label: 'VL_Instability',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.VL_Instability,
    render: (r) => (
      <span className={r.VL_Instability !== null && r.VL_Instability > 40 ? 'text-amber-700 font-semibold' : ''}>
        {fmtNum(r.VL_Instability, 2)}
      </span>
    ),
  },
  { id: 'VL_Charge_pH7.4', label: 'VL_Charge_pH7.4', align: 'right', sortType: 'num', getValue: (r) => r.VL_Charge_pH7_4, render: (r) => fmtNum(r.VL_Charge_pH7_4, 2) },
  {
    id: 'VL_Glyco_Count',
    label: 'VL_Glyco_Count',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.VL_Glyco_Count,
    render: (r) => (
      <span className={r.VL_Glyco_Count && r.VL_Glyco_Count > 0 ? 'text-rose-700 font-bold' : 'text-emerald-700'}>
        {fmtNum(r.VL_Glyco_Count, 0)}
      </span>
    ),
  },
  { id: 'VL_Glyco_Sites', label: 'VL_Glyco_Sites', align: 'left', sortType: 'str', getValue: (r) => r.VL_Glyco_Sites || '—' },

  // AF3 Structure (5 cols)
  {
    id: 'AF3_DockQ',
    label: 'AF3_DockQ',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.AF3_DockQ,
    render: (r) => (
      <span className={`font-semibold ${r.AF3_DockQ !== null && r.AF3_DockQ >= 0.9 ? 'text-emerald-700' : 'text-slate-800'}`}>
        {fmtNum(r.AF3_DockQ, 3)}
      </span>
    ),
  },
  {
    id: 'AF3_total_CDR_RMSD',
    label: 'AF3_total_CDR_RMSD',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.AF3_total_CDR_RMSD,
    render: (r) => (
      <span
        className={`font-bold ${
          r.AF3_total_CDR_RMSD === null
            ? 'text-slate-400'
            : r.AF3_total_CDR_RMSD <= 0.6
              ? 'text-emerald-700'
              : r.AF3_total_CDR_RMSD <= 1.0
                ? 'text-blue-700'
                : 'text-rose-700'
        }`}
      >
        {fmtNum(r.AF3_total_CDR_RMSD, 3)}
      </span>
    ),
  },
  { id: 'AF3_pLDDT', label: 'AF3_pLDDT', align: 'right', sortType: 'num', getValue: (r) => r.AF3_pLDDT, render: (r) => fmtNum(r.AF3_pLDDT, 2) },
  { id: 'AF3_pTM', label: 'AF3_pTM', align: 'right', sortType: 'num', getValue: (r) => r.AF3_pTM, render: (r) => fmtNum(r.AF3_pTM, 3) },
  { id: 'AF3_ipTM', label: 'AF3_ipTM', align: 'right', sortType: 'num', getValue: (r) => r.AF3_ipTM, render: (r) => fmtNum(r.AF3_ipTM, 3) },

  // ProGen2 Naturalness (3 cols)
  { id: 'ProGen2_VH_PPL', label: 'ProGen2_VH_PPL', align: 'right', sortType: 'num', getValue: (r) => r.ProGen2_VH_PPL, render: (r) => fmtNum(r.ProGen2_VH_PPL, 3) },
  { id: 'ProGen2_VL_PPL', label: 'ProGen2_VL_PPL', align: 'right', sortType: 'num', getValue: (r) => r.ProGen2_VL_PPL, render: (r) => fmtNum(r.ProGen2_VL_PPL, 3) },
  { id: 'ProGen2_Perplexity', label: 'ProGen2_Perplexity', align: 'right', sortType: 'num', getValue: (r) => r.ProGen2_Perplexity, render: (r) => fmtNum(r.ProGen2_Perplexity, 3) },

  // Immunogenicity (4 cols)
  { id: 'VH_DRB1_Score', label: 'VH_DRB1_Score', align: 'right', sortType: 'num', getValue: (r) => r.VH_DRB1_Score, render: (r) => fmtNum(r.VH_DRB1_Score, 1) },
  { id: 'VL_DRB1_Score', label: 'VL_DRB1_Score', align: 'right', sortType: 'num', getValue: (r) => r.VL_DRB1_Score, render: (r) => fmtNum(r.VL_DRB1_Score, 1) },
  { id: 'Global_DRB1_Score', label: 'Global_DRB1_Score', align: 'right', sortType: 'num', getValue: (r) => r.Global_DRB1_Score, render: (r) => fmtNum(r.Global_DRB1_Score, 1) },
  {
    id: 'Predicted_ADA_Rate(%)',
    label: 'Predicted_ADA_Rate(%)',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.Predicted_ADA_Rate,
    render: (r) => (
      <span
        className={`font-semibold ${
          r.Predicted_ADA_Rate !== null && r.Predicted_ADA_Rate <= 11
            ? 'text-emerald-700'
            : r.Predicted_ADA_Rate !== null && r.Predicted_ADA_Rate >= 15
              ? 'text-rose-700'
              : 'text-slate-800'
        }`}
      >
        {r.Predicted_ADA_Rate !== null ? `${r.Predicted_ADA_Rate.toFixed(2)}%` : '—'}
      </span>
    ),
  },

  // Germline & Humanness (7 cols)
  {
    id: 'Germline Content',
    label: 'Germline Content',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.Germline_Content,
    render: (r) => (
      <span className="font-semibold text-blue-800">
        {r.Germline_Content !== null ? `${r.Germline_Content.toFixed(2)}%` : '—'}
      </span>
    ),
  },
  {
    id: 'Heavy Germline Content',
    label: 'Heavy Germline Content',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.Heavy_Germline_Content,
    render: (r) => (r.Heavy_Germline_Content !== null ? `${r.Heavy_Germline_Content.toFixed(2)}%` : '—'),
  },
  {
    id: 'Light Germline Content',
    label: 'Light Germline Content',
    align: 'right',
    sortType: 'num',
    getValue: (r) => r.Light_Germline_Content,
    render: (r) => (r.Light_Germline_Content !== null ? `${r.Light_Germline_Content.toFixed(2)}%` : '—'),
  },
  { id: 'Heavy V Germline', label: 'Heavy V Germline', align: 'left', sortType: 'str', getValue: (r) => r.Heavy_V_Germline || '—' },
  { id: 'Heavy J Germline', label: 'Heavy J Germline', align: 'left', sortType: 'str', getValue: (r) => r.Heavy_J_Germline || '—' },
  { id: 'Light V Germline', label: 'Light V Germline', align: 'left', sortType: 'str', getValue: (r) => r.Light_V_Germline || '—' },
  { id: 'Light J Germline', label: 'Light J Germline', align: 'left', sortType: 'str', getValue: (r) => r.Light_J_Germline || '—' },
];

const COL_MAP = new Map(ALL_43_COLUMNS.map((c) => [c.id, c]));

const COLUMN_GROUPS: Record<ColumnGroup, { label: string; colIds: string[] }> = {
  core: {
    label: 'Core Decision (12)',
    colIds: [
      'Mut_No',
      'No',
      'Name',
      'Bucket',
      'Mut_Count',
      'AF3_DockQ',
      'AF3_total_CDR_RMSD',
      'AF3_pLDDT',
      'ProGen2_Perplexity',
      'Global_DRB1_Score',
      'Predicted_ADA_Rate(%)',
      'Germline Content',
    ],
  },
  af3: {
    label: 'AF3 & Naturalness (16)',
    colIds: [
      'Mut_No',
      'No',
      'Name',
      'Bucket',
      'Cluster_ID',
      'Selection_Channel',
      'Selected_Strategy',
      'Mut_Count',
      'AF3_DockQ',
      'AF3_total_CDR_RMSD',
      'AF3_pLDDT',
      'AF3_pTM',
      'AF3_ipTM',
      'ProGen2_VH_PPL',
      'ProGen2_VL_PPL',
      'ProGen2_Perplexity',
    ],
  },
  immuno: {
    label: 'Immuno & Germline (15)',
    colIds: [
      'Mut_No',
      'No',
      'Name',
      'Mut_Count',
      'VH_DRB1_Score',
      'VL_DRB1_Score',
      'Global_DRB1_Score',
      'Predicted_ADA_Rate(%)',
      'Germline Content',
      'Heavy Germline Content',
      'Light Germline Content',
      'Heavy V Germline',
      'Heavy J Germline',
      'Light V Germline',
      'Light J Germline',
    ],
  },
  physchem: {
    label: 'VH/VL PhysChem (19)',
    colIds: [
      'Mut_No',
      'No',
      'Name',
      'VH_Length',
      'VH_MW',
      'VH_pI',
      'VH_GRAVY',
      'VH_Instability',
      'VH_Charge_pH7.4',
      'VH_Glyco_Count',
      'VH_Glyco_Sites',
      'VL_Length',
      'VL_MW',
      'VL_pI',
      'VL_GRAVY',
      'VL_Instability',
      'VL_Charge_pH7.4',
      'VL_Glyco_Count',
      'VL_Glyco_Sites',
    ],
  },
  all43: {
    label: 'All 43 Columns',
    colIds: ALL_43_COLUMNS.map((c) => c.id),
  },
};

export default function ResultsDashboard({
  settings,
  remoteContext,
  onClearRemoteContext,
}: ResultsDashboardProps) {
  const [loading, setLoading] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [demoTargetPrefix, setDemoTargetPrefix] = useState<string>('0001_TS607_Ab18_Mask_VH3_VL3');
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [studioTab, setStudioTab] = useState<StudioTab>('cockpit');
  const [datasetMode, setDatasetMode] = useState<'dreamteam' | 'dashboard'>('dreamteam');

  const [dreamteamRows, setDreamteamRows] = useState<CandidateRow[]>([]);
  const [dreamteamHeaders, setDreamteamHeaders] = useState<string[]>([]);
  const [dashboardRows, setDashboardRows] = useState<CandidateRow[]>([]);
  const [dashboardHeaders, setDashboardHeaders] = useState<string[]>([]);
  const [reportTxt, setReportTxt] = useState<string>('');
  const [hasOrigBackup, setHasOrigBackup] = useState(false);
  const [hasWordReport, setHasWordReport] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);

  // Dreamteam curation & Word regeneration state
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(new Set());
  const [hideExcluded, setHideExcluded] = useState(false);
  const [syncFastaOnRegen, setSyncFastaOnRegen] = useState(true);
  const [regeneratingWord, setRegeneratingWord] = useState(false);
  const [restoringOrig, setRestoringOrig] = useState(false);
  const [hasReordered, setHasReordered] = useState(false);

  // Table view, filters & dynamic 43-column sorting
  const [columnGroup, setColumnGroup] = useState<ColumnGroup>('core');
  const [search, setSearch] = useState('');
  const [kFilter, setKFilter] = useState<string>('ALL');
  const [zeroGlycoOnly, setZeroGlycoOnly] = useState(false);
  const [maxRmsd, setMaxRmsd] = useState<string>('');
  const [minGermline, setMinGermline] = useState<string>('');
  const [sortColId, setSortColId] = useState<string | null>(null); // null = preserve exact CSV / manual order!
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [selectedRow, setSelectedRow] = useState<CandidateRow | null>(null);

  // 3D PDB Superposition state
  const [active3dCandidate, setActive3dCandidate] = useState<CandidateRow | null>(null);
  const [pdbLoading, setPdbLoading] = useState(false);
  const [pdbError, setPdbError] = useState<string | null>(null);
  const [pdbPayload, setPdbPayload] = useState<{
    parentalPdb: string;
    candidatePdb: string;
    parentalFile?: string;
    candidateFile?: string;
    sourceStage?: string;
    isApproximateDemo?: boolean;
    demoNote?: string;
  } | null>(null);

  // Word (.docx) Online Preview state
  const [wordDoc, setWordDoc] = useState<WordPreviewDocument | null>(null);
  const [wordLoading, setWordLoading] = useState(false);
  const [wordError, setWordError] = useState<string | null>(null);

  const uploadCuratedCsvRef = useRef<HTMLInputElement>(null);

  const loadRemoteResults = useCallback(async () => {
    if (!remoteContext) return;
    setLoading(true);
    setIsDemoMode(false);
    try {
      const q = new URLSearchParams({ remoteBasePath: settings.remoteBasePath });
      const res = await fetch(
        `/api/jobs/${encodeURIComponent(remoteContext.batchId)}/results/${encodeURIComponent(
          remoteContext.targetPrefix
        )}?${q.toString()}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to read remote results');

      const dashParsed = data.dashboardCsv
        ? parseResultsCsvWithMeta(data.dashboardCsv)
        : { headers: [], rows: [] };
      const dreamParsed = data.dreamteamCsv
        ? parseResultsCsvWithMeta(data.dreamteamCsv)
        : { headers: [], rows: [] };

      setDashboardRows(dashParsed.rows);
      setDashboardHeaders(dashParsed.headers);
      setDreamteamRows(dreamParsed.rows);
      setDreamteamHeaders(dreamParsed.headers);
      setReportTxt(data.reportTxt || '');
      setHasOrigBackup(Boolean(data.hasOrigBackup));
      setHasWordReport(Boolean(data.hasWordReport));
      setSourceLabel(`Remote HPC · ${remoteContext.batchId} / ${remoteContext.targetPrefix}`);
      setDatasetMode(dreamParsed.rows.length > 0 ? 'dreamteam' : 'dashboard');
      setExcludedKeys(new Set());
      setHasReordered(false);
      setSortColId(null);
      setSelectedRow(null);
      setWordDoc(null);
      setPdbPayload(null);

      const firstVariant =
        dreamParsed.rows.find((r) => !r.isBaseline) || dreamParsed.rows[0] || dashParsed.rows[0] || null;
      setActive3dCandidate(firstVariant);

      if (dashParsed.rows.length === 0 && dreamParsed.rows.length === 0) {
        toast.error('No Dreamteam or Dashboard CSV has been generated for this target yet.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load remote results.');
    } finally {
      setLoading(false);
    }
  }, [remoteContext, settings.remoteBasePath]);

  const loadDemoTarget = useCallback(async () => {
    onClearRemoteContext();
    setLoading(true);
    try {
      const res = await fetch('/api/demo/results');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load built-in demo target');

      const dreamParsed = data.dreamteamCsv
        ? parseResultsCsvWithMeta(data.dreamteamCsv)
        : { headers: [], rows: [] };
      const dashParsed = data.dashboardCsv
        ? parseResultsCsvWithMeta(data.dashboardCsv)
        : { headers: [], rows: [] };

      setIsDemoMode(true);
      setDemoTargetPrefix(data.targetPrefix || '0001_TS607_Ab18_Mask_VH3_VL3');
      setDreamteamRows(dreamParsed.rows);
      setDreamteamHeaders(dreamParsed.headers);
      setDashboardRows(dashParsed.rows);
      setDashboardHeaders(dashParsed.headers);
      setReportTxt(data.reportTxt || '');
      setHasOrigBackup(false);
      setHasWordReport(Boolean(data.hasWordReport));
      setSourceLabel(`Built-in Demo · ${data.targetPrefix || '0001_TS607_Ab18_Mask_VH3_VL3'}`);
      setDatasetMode('dreamteam');
      setExcludedKeys(new Set());
      setHasReordered(false);
      setSortColId(null);
      setSelectedRow(null);
      setWordDoc(null);
      setPdbPayload(null);

      const firstVariant =
        dreamParsed.rows.find((r) => !r.isBaseline) || dreamParsed.rows[0] || null;
      setActive3dCandidate(firstVariant);
      toast.success(
        `Loaded TS607_Ab18 Demo (${dreamParsed.rows.length} Dreamteam rows, ${dashParsed.rows.length} Dashboard rows).`
      );
    } catch (err: any) {
      toast.error(err.message || 'Failed to load demo target.');
    } finally {
      setLoading(false);
    }
  }, [onClearRemoteContext]);

  useEffect(() => {
    if (remoteContext) {
      loadRemoteResults();
    }
  }, [remoteContext, loadRemoteResults]);

  // Fetch Word (.docx) preview on demand
  const fetchWordPreview = useCallback(async () => {
    if (!remoteContext && !isDemoMode) return;
    setWordLoading(true);
    setWordError(null);
    try {
      const url = remoteContext
        ? `/api/jobs/${encodeURIComponent(remoteContext.batchId)}/word-preview/${encodeURIComponent(
            remoteContext.targetPrefix
          )}?${new URLSearchParams({ remoteBasePath: settings.remoteBasePath }).toString()}`
        : '/api/demo/word-preview';
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to parse Word report');
      setWordDoc(data);
    } catch (err: any) {
      setWordError(err.message || 'Failed to load Word report preview');
    } finally {
      setWordLoading(false);
    }
  }, [remoteContext, isDemoMode, settings.remoteBasePath]);

  useEffect(() => {
    if (studioTab === 'word' && !wordDoc && !wordLoading && (remoteContext || isDemoMode)) {
      fetchWordPreview();
    }
  }, [studioTab, wordDoc, wordLoading, remoteContext, isDemoMode, fetchWordPreview]);

  // Fetch 3D PDB superposition pair whenever Structure 3D tab is open & candidate changes
  const fetchPdbForCandidate = useCallback(
    async (cand: CandidateRow) => {
      if (!remoteContext && !isDemoMode) return;
      setPdbLoading(true);
      setPdbError(null);
      try {
        const predictSource = cand.AF3_predict || cand.predict || '';
        const templateSource = cand.AF3_template || cand.template || '';
        const predictFile = predictSource.split(/[/\\]/).pop() || '';
        const templateFile = templateSource.split(/[/\\]/).pop() || '';

        const params = new URLSearchParams({
          cleanNo: cand.CleanNo,
          candidateName: cand.Name,
          predictFile,
          templateFile,
        });
        if (remoteContext) {
          params.set('remoteBasePath', settings.remoteBasePath);
        }

        const url = remoteContext
          ? `/api/jobs/${encodeURIComponent(remoteContext.batchId)}/pdb/${encodeURIComponent(
              remoteContext.targetPrefix
            )}?${params.toString()}`
          : `/api/demo/pdb?${params.toString()}`;

        const res = await fetch(url);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load PDB structures');
        setPdbPayload(data);
      } catch (err: any) {
        setPdbError(err.message || 'Failed to load PDB structures');
        setPdbPayload(null);
      } finally {
        setPdbLoading(false);
      }
    },
    [remoteContext, isDemoMode, settings.remoteBasePath]
  );

  useEffect(() => {
    if (studioTab === 'structure3d' && active3dCandidate && (remoteContext || isDemoMode)) {
      fetchPdbForCandidate(active3dCandidate);
    }
  }, [studioTab, active3dCandidate, remoteContext, isDemoMode, fetchPdbForCandidate]);

  const activeRows = useMemo(() => {
    if (datasetMode === 'dreamteam' && dreamteamRows.length > 0) return dreamteamRows;
    if (dashboardRows.length > 0) return dashboardRows;
    return dreamteamRows;
  }, [datasetMode, dreamteamRows, dashboardRows]);

  const activeHeaders = useMemo(() => {
    if (datasetMode === 'dreamteam' && dreamteamRows.length > 0) return dreamteamHeaders;
    if (dashboardRows.length > 0) return dashboardHeaders;
    return dreamteamHeaders;
  }, [datasetMode, dreamteamRows.length, dashboardRows.length, dreamteamHeaders, dashboardHeaders]);

  const isDreamteamActive = datasetMode === 'dreamteam' && dreamteamRows.length > 0;
  const reportCdrs = useMemo(() => parseReportCdrIndices(reportTxt), [reportTxt]);

  const parentalBaseline = useMemo(
    () => activeRows.find((r) => r.baselineType === 'Parental_Murine') || null,
    [activeRows]
  );
  const humanizedBaseline = useMemo(
    () => activeRows.find((r) => r.baselineType === 'Humanized_Original') || null,
    [activeRows]
  );

  // Retained Dreamteam rows in exact user-curated order (baselines always protected)
  const retainedDreamteamRows = useMemo(
    () => dreamteamRows.filter((r) => r.isBaseline || !excludedKeys.has(rowKey(r))),
    [dreamteamRows, excludedKeys]
  );

  const retainedVariantCount = useMemo(
    () => retainedDreamteamRows.filter((r) => !r.isBaseline).length,
    [retainedDreamteamRows]
  );
  const totalDreamteamVariantCount = useMemo(
    () => dreamteamRows.filter((r) => !r.isBaseline).length,
    [dreamteamRows]
  );
  const baselineCount = useMemo(
    () => dreamteamRows.filter((r) => r.isBaseline).length,
    [dreamteamRows]
  );

  const kValues = useMemo(() => {
    const s = new Set<number>();
    activeRows.forEach((r) => {
      if (!r.isBaseline) s.add(r.Mut_Count);
    });
    return Array.from(s).sort((a, b) => a - b);
  }, [activeRows]);

  const visibleColumns = useMemo(() => {
    return COLUMN_GROUPS[columnGroup].colIds
      .map((id) => COL_MAP.get(id))
      .filter((c): c is ColumnDef => Boolean(c));
  }, [columnGroup]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rmsdCap = maxRmsd.trim() !== '' ? Number(maxRmsd) : null;
    const germFloor = minGermline.trim() !== '' ? Number(minGermline) : null;

    const list = activeRows.filter((row) => {
      if (isDreamteamActive && hideExcluded && !row.isBaseline && excludedKeys.has(rowKey(row))) {
        return false;
      }
      if (q) {
        const hay = `${row.CleanNo} ${row.No} ${row.Name} ${row.Mut_No || ''} ${row.Bucket || ''} ${
          row.Heavy_V_Germline || ''
        } ${row.Light_V_Germline || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (kFilter !== 'ALL') {
        if (kFilter === 'BASELINE') {
          if (!row.isBaseline) return false;
        } else if (row.Mut_Count !== Number(kFilter) || row.isBaseline) {
          return false;
        }
      }
      if (zeroGlycoOnly) {
        const gH = row.VH_Glyco_Count ?? 0;
        const gL = row.VL_Glyco_Count ?? 0;
        if (gH > 0 || gL > 0) return false;
      }
      if (rmsdCap !== null && Number.isFinite(rmsdCap)) {
        if (row.AF3_total_CDR_RMSD === null || row.AF3_total_CDR_RMSD > rmsdCap) return false;
      }
      if (germFloor !== null && Number.isFinite(germFloor)) {
        if (row.Germline_Content === null || row.Germline_Content < germFloor) return false;
      }
      return true;
    });

    if (!sortColId) return list;
    const colDef = COL_MAP.get(sortColId);
    if (!colDef) return list;

    return [...list].sort((a, b) => {
      const va = colDef.getValue(a);
      const vb = colDef.getValue(b);
      if (va === null || va === undefined || va === '') return 1;
      if (vb === null || vb === undefined || vb === '') return -1;
      if (colDef.sortType === 'num') {
        return sortAsc ? Number(va) - Number(vb) : Number(vb) - Number(va);
      }
      return sortAsc
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va));
    });
  }, [
    activeRows,
    isDreamteamActive,
    hideExcluded,
    excludedKeys,
    search,
    kFilter,
    zeroGlycoOnly,
    maxRmsd,
    minGermline,
    sortColId,
    sortAsc,
  ]);

  // Rows passed to charts (retained only so charts dynamically reflect curation!)
  const chartRows = useMemo(
    () =>
      filteredRows.filter(
        (r) => !isDreamteamActive || r.isBaseline || !excludedKeys.has(rowKey(r))
      ),
    [filteredRows, isDreamteamActive, excludedKeys]
  );

  // Executive KPI Strip with Deltas vs Humanized Original / Parental
  const kpi = useMemo(() => {
    const candidates = chartRows.filter((r) => !r.isBaseline);
    const pool = candidates.length > 0 ? candidates : chartRows;
    const nums = (fn: (r: CandidateRow) => number | null) =>
      pool.map(fn).filter((v): v is number => v !== null && Number.isFinite(v));

    const rmsds = nums((r) => r.AF3_total_CDR_RMSD);
    const dockqs = nums((r) => r.AF3_DockQ);
    const plddts = nums((r) => r.AF3_pLDDT);
    const adas = nums((r) => r.Predicted_ADA_Rate);
    const germs = nums((r) => r.Germline_Content);
    const ppls = nums((r) => r.ProGen2_Perplexity);

    return {
      variantCount: candidates.length,
      bestRmsd: rmsds.length ? Math.min(...rmsds) : null,
      bestDockQ: dockqs.length ? Math.max(...dockqs) : null,
      bestPlddt: plddts.length ? Math.max(...plddts) : null,
      bestAda: adas.length ? Math.min(...adas) : null,
      bestGermline: germs.length ? Math.max(...germs) : null,
      bestPpl: ppls.length ? Math.min(...ppls) : null,
    };
  }, [chartRows]);

  const toggleSort = (colId: string) => {
    const colDef = COL_MAP.get(colId);
    if (!colDef) return;
    if (sortColId === colId) {
      setSortAsc((v) => !v);
    } else {
      setSortColId(colId);
      const lowerIsBetter = [
        'AF3_total_CDR_RMSD',
        'ProGen2_Perplexity',
        'ProGen2_VH_PPL',
        'ProGen2_VL_PPL',
        'Global_DRB1_Score',
        'VH_DRB1_Score',
        'VL_DRB1_Score',
        'Predicted_ADA_Rate(%)',
        'Mut_Count',
        'VH_Instability',
        'VL_Instability',
      ].includes(colId);
      setSortAsc(lowerIsBetter || colDef.sortType === 'str');
    }
  };

  const moveDreamteamRow = (row: CandidateRow, direction: -1 | 1) => {
    if (!isDreamteamActive || row.isBaseline) return;
    setSortColId(null); // switch to manual CSV order so user sees exact order
    setDreamteamRows((prev) => {
      const idx = prev.findIndex((r) => rowKey(r) === rowKey(row));
      if (idx === -1) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      if (prev[targetIdx].isBaseline) return prev; // keep baselines anchored at top
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
    setHasReordered(true);
  };

  const toggleRowKeep = (row: CandidateRow) => {
    if (row.isBaseline) return;
    const key = rowKey(row);
    setExcludedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const keepOnlyFiltered = () => {
    const allowed = new Set(filteredRows.map((r) => rowKey(r)));
    const nextExcluded = new Set<string>();
    for (const r of dreamteamRows) {
      if (!r.isBaseline && !allowed.has(rowKey(r))) {
        nextExcluded.add(rowKey(r));
      }
    }
    setExcludedKeys(nextExcluded);
    toast.success(
      `Retained only ${dreamteamRows.filter((r) => !r.isBaseline && allowed.has(rowKey(r))).length} filtered variant(s).`
    );
  };

  const handleDownloadCuratedCsv = () => {
    const rowsToExport = isDreamteamActive ? retainedDreamteamRows : filteredRows;
    if (rowsToExport.length === 0) return;
    const csvText = serializeCuratedCsv(activeHeaders, rowsToExport);
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const prefix = remoteContext?.targetPrefix || demoTargetPrefix;
    a.download = isDreamteamActive
      ? `${prefix}_top_dreamteam_report.csv`
      : `${prefix}_dashboard_filtered.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded CSV (${rowsToExport.length} rows, ${activeHeaders.length} columns).`);
  };

  const triggerDownload = (type: 'docx' | 'dreamteam_csv' | 'fasta') => {
    let url = '';
    if (remoteContext) {
      const q = new URLSearchParams({ remoteBasePath: settings.remoteBasePath, type });
      url = `/api/jobs/${encodeURIComponent(remoteContext.batchId)}/download/${encodeURIComponent(
        remoteContext.targetPrefix
      )}?${q.toString()}`;
    } else if (isDemoMode) {
      url = `/api/demo/download/${type}`;
    } else {
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const runRemoteRegenerateWord = async (csvContent: string, fastaContent?: string) => {
    if (!remoteContext) {
      toast.info(
        'Demo Mode: Curated table updated locally. Connect to your remote HPC cluster to execute 18_generate_word_report.py and rebuild the .docx file.'
      );
      return;
    }
    setRegeneratingWord(true);
    try {
      const res = await fetch(
        `/api/jobs/${encodeURIComponent(remoteContext.batchId)}/regenerate-word/${encodeURIComponent(
          remoteContext.targetPrefix
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            remoteBasePath: settings.remoteBasePath,
            toolchain: settings,
            csvContent,
            fastaContent,
            syncFasta: syncFastaOnRegen && Boolean(fastaContent),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate Word report');

      toast.success(`Regenerated ${data.outputDocx} (original CSV backed up to .orig.csv).`);
      await loadRemoteResults();
      await fetchWordPreview();
      setStudioTab('word');
    } catch (err: any) {
      toast.error(err.message || 'Word regeneration failed.');
    } finally {
      setRegeneratingWord(false);
    }
  };

  const handleSaveCuratedAndRegenWord = async () => {
    if (retainedDreamteamRows.length === 0) {
      toast.error('At least 1 candidate row must be retained to generate a Word report.');
      return;
    }
    const csvContent = serializeCuratedCsv(dreamteamHeaders, retainedDreamteamRows);
    const fastaContent = buildSynthesisFasta(retainedDreamteamRows);
    await runRemoteRegenerateWord(csvContent, fastaContent);
  };

  const handleUploadEditedCsv = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseResultsCsvWithMeta(text);
      if (parsed.rows.length === 0) {
        toast.error('Uploaded CSV does not contain valid candidate rows.');
        return;
      }
      if (remoteContext) {
        const fastaContent = buildSynthesisFasta(parsed.rows);
        await runRemoteRegenerateWord(text, fastaContent);
      } else {
        // In Demo mode, immediately load uploaded trimmed CSV into the Dreamteam workbench so user can verify it!
        setDreamteamRows(parsed.rows);
        setDreamteamHeaders(parsed.headers);
        setDatasetMode('dreamteam');
        setExcludedKeys(new Set());
        setHasReordered(true);
        toast.success(
          `Loaded edited CSV (${parsed.rows.length} rows) into Dreamteam Studio. Connect HPC SSH to execute Script 18.`
        );
      }
    } catch (err: any) {
      toast.error(`Failed to parse uploaded CSV: ${err.message}`);
    }
  };

  const handleRestoreOriginalDreamteam = async () => {
    if (!remoteContext) return;
    setRestoringOrig(true);
    try {
      const res = await fetch(
        `/api/jobs/${encodeURIComponent(remoteContext.batchId)}/restore-dreamteam/${encodeURIComponent(
          remoteContext.targetPrefix
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ remoteBasePath: settings.remoteBasePath }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to restore original backup');
      toast.success('Restored original _top_dreamteam_report.csv (click Save & Regenerate Word to update .docx).');
      await loadRemoteResults();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setRestoringOrig(false);
    }
  };

  const handleExportFasta = (rowsToExport: CandidateRow[], fileLabel: string) => {
    if (rowsToExport.length === 0) return;
    const fasta = buildSynthesisFasta(rowsToExport);
    const blob = new Blob([fasta], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileLabel}.fasta`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rowsToExport.length} sequence(s) to FASTA.`);
  };

  const copyCandidateFasta = async (r: CandidateRow) => {
    try {
      await navigator.clipboard.writeText(buildSynthesisFasta([r]));
      toast.success('Copied FASTA sequence to clipboard.');
    } catch {
      toast.error('Clipboard write failed.');
    }
  };

  const openIn3D = (row: CandidateRow) => {
    setActive3dCandidate(row);
    setSelectedRow(null);
    setStudioTab('structure3d');
  };

  const active3dMutations = useMemo(
    () => (active3dCandidate ? extractBackMutations(active3dCandidate, humanizedBaseline) : []),
    [active3dCandidate, humanizedBaseline]
  );

  // Publication-grade 3-track 10-aa sequence renderer for Candidate Detail Drawer
  const renderThreeTrackSequence = (
    chainLabel: 'VH' | 'VL',
    candidateSeq: string,
    germlineLabel?: string
  ) => {
    if (!candidateSeq) return null;
    const humSeq = chainLabel === 'VH' ? humanizedBaseline?.VH || '' : humanizedBaseline?.VL || '';
    const parSeq = chainLabel === 'VH' ? parentalBaseline?.VH || '' : parentalBaseline?.VL || '';
    const cdrs = chainLabel === 'VH' ? reportCdrs.vh : reportCdrs.vl;

    const seqLen = candidateSeq.length;
    const cdrSet = new Set<number>();
    const cdrStartMap = new Map<number, string>();
    cdrs.forEach((c) => {
      cdrStartMap.set(c.start, c.name);
      for (let p = c.start; p <= c.end; p += 1) cdrSet.add(p);
    });

    const segments = buildDomainSegments(seqLen, cdrs);
    const backMutPositions: number[] = [];
    if (humSeq.length === seqLen) {
      for (let i = 0; i < seqLen; i += 1) {
        if (candidateSeq[i] !== humSeq[i]) backMutPositions.push(i + 1);
      }
    }
    const backMutSet = new Set(backMutPositions);

    const rowSize = 40;
    const blockSize = 10;
    const rowStarts: number[] = [];
    for (let s = 0; s < seqLen; s += rowSize) rowStarts.push(s);

    return (
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <h4 className="text-xs font-semibold font-mono text-slate-900">
              {chainLabel} Chain ({seqLen} aa)
            </h4>
            {germlineLabel && (
              <span className="text-[11px] font-mono text-slate-500">{germlineLabel}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono tabular-nums">
            {cdrs.map((c) => (
              <span key={c.name} className="text-rose-700">
                {c.name} <span className="text-slate-500">{c.start}–{c.end}</span>
              </span>
            ))}
            {backMutPositions.length > 0 && (
              <span className="text-emerald-700 font-semibold">
                {backMutPositions.length} back-mutation(s)
              </span>
            )}
          </div>
        </div>

        {segments.length > 0 && (
          <div className="px-4 py-2.5 border-b border-slate-100 space-y-1">
            <div className="h-5 w-full rounded overflow-hidden flex border border-slate-200">
              {segments.map((seg) => {
                const widthPct = ((seg.end - seg.start + 1) / seqLen) * 100;
                return (
                  <div
                    key={`${seg.label}_${seg.start}`}
                    style={{ width: `${widthPct}%` }}
                    title={`${seg.label}: ${seg.start}–${seg.end}`}
                    className={`h-full flex items-center justify-center text-[9px] font-mono overflow-hidden whitespace-nowrap ${
                      seg.isCdr
                        ? 'bg-rose-100 text-rose-800 font-semibold border-x border-rose-300/80'
                        : 'bg-slate-50 text-slate-500'
                    }`}
                  >
                    {widthPct >= 7 ? seg.label : ''}
                  </div>
                );
              })}
            </div>
            {backMutPositions.length > 0 && (
              <div className="relative h-2 w-full">
                {backMutPositions.map((pos) => (
                  <span
                    key={pos}
                    style={{ left: `${((pos - 0.5) / seqLen) * 100}%` }}
                    title={`Back-mutation #${pos}: ${humSeq[pos - 1]}→${candidateSeq[pos - 1]}`}
                    className="absolute top-0 w-[3px] h-2 bg-emerald-600 -translate-x-1/2 rounded-full"
                  />
                ))}
              </div>
            )}
          </div>
        )}

        <div className="p-4 overflow-x-auto">
          <div className="space-y-4 min-w-max">
            {rowStarts.map((rowStart) => {
              const rowEnd = Math.min(seqLen, rowStart + rowSize);
              const blocks: number[][] = [];
              for (let bStart = rowStart; bStart < rowEnd; bStart += blockSize) {
                const bEnd = Math.min(rowEnd, bStart + blockSize);
                blocks.push(Array.from({ length: bEnd - bStart }, (_, k) => bStart + k + 1));
              }

              return (
                <div
                  key={rowStart}
                  className="font-mono text-[12px] leading-5 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-end mb-1">
                    <span className="w-16 shrink-0 pr-2 text-right text-[10px] text-slate-400 tabular-nums">
                      {rowStart + 1}–{rowEnd}
                    </span>
                    <div className="flex gap-3">
                      {blocks.map((blockPositions, bIdx) => (
                        <div key={bIdx} className="flex flex-col">
                          <div className="flex justify-end text-[10px] text-slate-400 tabular-nums leading-none mb-0.5">
                            <span>{blockPositions[blockPositions.length - 1]}</span>
                          </div>
                          {cdrs.length > 0 && (
                            <div className="flex h-3 items-end">
                              {blockPositions.map((pos) => {
                                const isCdr = cdrSet.has(pos);
                                const startLabel = cdrStartMap.get(pos);
                                return (
                                  <span
                                    key={pos}
                                    className={`w-[15px] relative inline-block h-full ${
                                      isCdr ? 'border-b-2 border-rose-500' : ''
                                    }`}
                                  >
                                    {startLabel && (
                                      <span className="absolute left-0 bottom-0.5 text-[9px] font-sans font-bold text-rose-600 whitespace-nowrap leading-none">
                                        {startLabel}
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center">
                    <span className="w-16 shrink-0 pr-2 text-right text-[11px] font-sans font-semibold text-slate-800">
                      Variant
                    </span>
                    <div className="flex gap-3">
                      {blocks.map((blockPositions, bIdx) => (
                        <div key={bIdx} className="flex">
                          {blockPositions.map((pos) => {
                            const ch = candidateSeq[pos - 1] || '-';
                            const isCdr = cdrSet.has(pos);
                            const isMut = backMutSet.has(pos);
                            return (
                              <span
                                key={pos}
                                title={
                                  isMut
                                    ? `Pos ${pos} Back-Mutation: ${humSeq[pos - 1]} → ${ch}`
                                    : isCdr
                                      ? `Pos ${pos} (CDR)`
                                      : `Pos ${pos}`
                                }
                                className={`w-[15px] h-[20px] inline-flex items-center justify-center rounded-[2px] ${
                                  isMut
                                    ? isCdr
                                      ? 'bg-emerald-500 text-rose-950 font-bold ring-1 ring-rose-500'
                                      : 'bg-emerald-500 text-white font-bold'
                                    : isCdr
                                      ? 'bg-rose-50 text-rose-700 font-bold'
                                      : 'text-slate-900'
                                }`}
                              >
                                {ch}
                              </span>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>

                  {humSeq.length === seqLen && (
                    <div className="flex items-center">
                      <span className="w-16 shrink-0 pr-2 text-right text-[11px] font-sans text-slate-500">
                        Humanized
                      </span>
                      <div className="flex gap-3">
                        {blocks.map((blockPositions, bIdx) => (
                          <div key={bIdx} className="flex">
                            {blockPositions.map((pos) => {
                              const ch = humSeq[pos - 1];
                              const same = ch === candidateSeq[pos - 1];
                              const isCdr = cdrSet.has(pos);
                              return (
                                <span
                                  key={pos}
                                  className={`w-[15px] h-[18px] inline-flex items-center justify-center ${
                                    same
                                      ? 'text-slate-300'
                                      : isCdr
                                        ? 'text-rose-700 font-semibold'
                                        : 'text-amber-700 font-semibold'
                                  }`}
                                >
                                  {same ? '·' : ch}
                                </span>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {parSeq.length === seqLen && (
                    <div className="flex items-center">
                      <span className="w-16 shrink-0 pr-2 text-right text-[11px] font-sans text-slate-400">
                        Parental
                      </span>
                      <div className="flex gap-3">
                        {blocks.map((blockPositions, bIdx) => (
                          <div key={bIdx} className="flex">
                            {blockPositions.map((pos) => {
                              const ch = parSeq[pos - 1];
                              const same = ch === candidateSeq[pos - 1];
                              const isCdr = cdrSet.has(pos);
                              return (
                                <span
                                  key={pos}
                                  className={`w-[15px] h-[18px] inline-flex items-center justify-center ${
                                    same
                                      ? 'text-slate-300'
                                      : isCdr
                                        ? 'text-rose-600 font-semibold'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {same ? '·' : ch}
                                </span>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const hasUnsavedCuration = excludedKeys.size > 0 || hasReordered;

  return (
    <div className="space-y-6">
      {/* Header & Remote/Demo Data Source Bar */}
      <div className="tech-card tech-accent-bar rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono tracking-[0.14em] bg-gradient-to-r from-blue-700 to-cyan-600 bg-clip-text text-transparent font-bold">
            Remote HPC Decision Studio · _top_dreamteam_report.csv
          </p>
          <h1 className="text-2xl font-extrabold text-slate-950 tracking-tight mt-1">
            Dreamteam Analytics, 3D Superposition &amp; Word Deliverable
          </h1>
          <p className="text-[13px] text-slate-600 font-mono mt-1">
            {sourceLabel
              ? `Active Dataset: ${sourceLabel}`
              : 'Open any completed target from Monitor over SSH, or load the built-in TS607_Ab18 experimental demo.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {dreamteamRows.length > 0 && dashboardRows.length > 0 && (
            <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setDatasetMode('dreamteam')}
                className={`px-3 py-1.5 text-[13px] font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                  datasetMode === 'dreamteam'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Dreamteam ({dreamteamRows.length})
              </button>
              <button
                type="button"
                onClick={() => setDatasetMode('dashboard')}
                className={`px-3 py-1.5 text-[13px] font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                  datasetMode === 'dashboard'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Full Pool ({dashboardRows.length})
              </button>
            </div>
          )}

          {reportTxt && (
            <button
              type="button"
              onClick={() => setShowReportModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Stage 1 CDR Report
            </button>
          )}

          <button
            type="button"
            onClick={loadDemoTarget}
            disabled={loading}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-all ${
              isDemoMode
                ? 'bg-cyan-50 border border-cyan-300 text-cyan-900 hover:bg-cyan-100'
                : 'tech-glow-btn text-white'
            }`}
          >
            <FlaskConical className="w-4 h-4" />
            {isDemoMode ? 'Reload Demo (TS607_Ab18)' : 'Load Demo Target (TS607_Ab18)'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="tech-card rounded-2xl p-14 flex items-center justify-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          <span className="font-mono">Loading _top_dreamteam_report.csv and structural metadata...</span>
        </div>
      ) : activeRows.length === 0 ? (
        <div className="tech-card rounded-2xl p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 text-blue-700 mx-auto flex items-center justify-center">
            <FlaskConical className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-extrabold text-slate-950">
              Connect Remote HPC Results or Explore the TS607_Ab18 Demo
            </h2>
            <p className="text-sm text-slate-600 max-w-2xl mx-auto leading-relaxed">
              In production, open any completed target from the{' '}
              <strong className="text-slate-900">Monitor</strong> tab to stream{' '}
              <code className="font-mono font-semibold text-blue-700">_top_dreamteam_report.csv</code>,
              3D AlphaFold3 PDB coordinates, and the compiled Word report directly from your HPC cluster.
              Or click below to inspect the real <strong className="text-slate-900">0001_TS607_Ab18</strong>{' '}
              experimental run right now.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={loadDemoTarget}
              className="tech-glow-btn inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-xl cursor-pointer"
            >
              <FlaskConical className="w-4 h-4" />
              Load Demo Target (0001_TS607_Ab18)
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Executive KPI Delta Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              {
                label: 'Best CDR RMSD',
                value: kpi.bestRmsd !== null ? `${kpi.bestRmsd.toFixed(3)}` : '—',
                unit: 'Å',
                delta:
                  kpi.bestRmsd !== null && humanizedBaseline?.AF3_total_CDR_RMSD
                    ? `vs Hum ${(kpi.bestRmsd - humanizedBaseline.AF3_total_CDR_RMSD).toFixed(2)} Å`
                    : `${kpi.variantCount} variants`,
                good: true,
              },
              {
                label: 'Peak AF3 DockQ',
                value: kpi.bestDockQ !== null ? kpi.bestDockQ.toFixed(3) : '—',
                unit: '',
                delta:
                  kpi.bestDockQ !== null && humanizedBaseline?.AF3_DockQ
                    ? `vs Hum +${(kpi.bestDockQ - humanizedBaseline.AF3_DockQ).toFixed(3)}`
                    : 'Interface score',
                good: true,
              },
              {
                label: 'Peak AF3 pLDDT',
                value: kpi.bestPlddt !== null ? kpi.bestPlddt.toFixed(2) : '—',
                unit: '',
                delta:
                  parentalBaseline?.AF3_pLDDT
                    ? `Parental ${parentalBaseline.AF3_pLDDT.toFixed(2)}`
                    : 'Structure conf.',
                good: true,
              },
              {
                label: 'Top Germline',
                value: kpi.bestGermline !== null ? `${kpi.bestGermline.toFixed(1)}` : '—',
                unit: '%',
                delta:
                  kpi.bestGermline !== null && parentalBaseline?.Germline_Content
                    ? `vs Par +${(kpi.bestGermline - parentalBaseline.Germline_Content).toFixed(1)}%`
                    : 'Humanness',
                good: true,
              },
              {
                label: 'Lowest ADA Risk',
                value: kpi.bestAda !== null ? `${kpi.bestAda.toFixed(2)}` : '—',
                unit: '%',
                delta:
                  kpi.bestAda !== null && parentalBaseline?.Predicted_ADA_Rate
                    ? `vs Par ${(kpi.bestAda - parentalBaseline.Predicted_ADA_Rate).toFixed(1)}%`
                    : 'NetMHCIIpan',
                good: true,
              },
              {
                label: 'Best ProGen2 PPL',
                value: kpi.bestPpl !== null ? kpi.bestPpl.toFixed(2) : '—',
                unit: '',
                delta:
                  parentalBaseline?.ProGen2_Perplexity
                    ? `Parental ${parentalBaseline.ProGen2_Perplexity.toFixed(2)}`
                    : 'Lower = natural',
                good: true,
              },
            ].map((item) => (
              <div
                key={item.label}
                className="tech-card rounded-xl px-4 py-3 flex flex-col justify-between"
              >
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 font-semibold">
                  {item.label}
                </span>
                <div className="mt-1.5 flex items-baseline font-mono tabular-nums">
                  <span className="text-2xl font-extrabold text-slate-950">{item.value}</span>
                  {item.unit && (
                    <span className="text-xs font-semibold text-slate-500 ml-1">{item.unit}</span>
                  )}
                </div>
                <span className="mt-1 text-[11px] font-mono text-emerald-700 font-semibold tabular-nums">
                  {item.delta}
                </span>
              </div>
            ))}
          </div>

          {/* 3-Tab Studio Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="inline-flex p-1 bg-white border border-slate-200 rounded-xl shadow-2xs gap-1">
              <button
                type="button"
                onClick={() => setStudioTab('cockpit')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-[13px] font-bold rounded-lg transition-all cursor-pointer ${
                  studioTab === 'cockpit'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <LayoutDashboard className="w-4 h-4" />
                Decision Cockpit &amp; Table
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!active3dCandidate && activeRows.length > 0) {
                    setActive3dCandidate(activeRows.find((r) => !r.isBaseline) || activeRows[0]);
                  }
                  setStudioTab('structure3d');
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 text-[13px] font-bold rounded-lg transition-all cursor-pointer ${
                  studioTab === 'structure3d'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <Box className="w-4 h-4" />
                3D Structure Superposition
              </button>
              <button
                type="button"
                onClick={() => setStudioTab('word')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-[13px] font-bold rounded-lg transition-all cursor-pointer ${
                  studioTab === 'word'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <FileText className="w-4 h-4" />
                Word Report (.docx)
              </button>
            </div>

            {hasWordReport && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerDownload('fasta')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Synthesis FASTA
                </button>
                <button
                  type="button"
                  onClick={() => triggerDownload('docx')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 rounded-lg cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Download Word (.docx)
                </button>
              </div>
            )}
          </div>

          {/* ==================== TAB 1: DECISION COCKPIT & 43-COLUMN CURATABLE TABLE ==================== */}
          {studioTab === 'cockpit' && (
            <div className="space-y-6">
              {/* Scientific Charts Panel */}
              <DreamteamChartsPanel
                rows={chartRows}
                selectedRow={selectedRow}
                onSelectRow={(r) => setSelectedRow(r)}
                onOpen3D={openIn3D}
              />

              {/* Dreamteam Curation & Script 18 Action Bar */}
              {isDreamteamActive && (
                <div className="tech-card rounded-2xl p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[14px]">
                        <span className="font-bold text-slate-950">
                          _top_dreamteam_report.csv Curation &amp; Script 18 Regeneration
                        </span>
                        <InfoTooltip
                          title="Dreamteam CSV 下载 / 排序 / 删减 / 上传 & 重跑 Word 报告"
                          meaning="针对 _top_dreamteam_report.csv 进行交付前精编：支持在线勾选剔除、上下调整 Variant 顺序、下载到本地 Excel 修改后再上传，并一键触发远程 18_generate_word_report.py 重新生成精简版 Word 报告。"
                          method="Parental_Murine 与 Humanized_Original 两条基线行会被自动锁定保护（Script 18 计算序列差异与回复突变高亮必需）。首次覆盖远程文件会自动备份 .orig.csv，随时可无损还原。"
                          recommended="推荐先通过上方热图、雷达图和 3D 叠合筛选出最满意的 4–8 个分子，勾选保留后点击 Save & Regenerate Word，系统会自动同步刷新 Word Report 预览页！"
                        />
                        <span className="font-mono text-xs text-slate-700 tabular-nums">
                          · Retained <strong className="text-blue-700">{retainedVariantCount}</strong>/{totalDreamteamVariantCount} variants
                          {baselineCount > 0 ? ` + ${baselineCount} locked baseline(s)` : ''}
                          {excludedKeys.size > 0 && (
                            <span className="text-amber-700 font-semibold"> ({excludedKeys.size} excluded)</span>
                          )}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Check/uncheck candidates, reorder rows with ↑/↓ to control Variant 1..N numbering, or upload an externally edited CSV to regenerate the Word deliverable.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadCuratedCsv}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download Curated CSV
                      </button>

                      <button
                        type="button"
                        disabled={regeneratingWord}
                        onClick={() => uploadCuratedCsvRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Upload Edited CSV
                      </button>
                      <input
                        ref={uploadCuratedCsvRef}
                        type="file"
                        accept=".csv"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadEditedCsv(f);
                          e.target.value = '';
                        }}
                      />

                      {remoteContext && hasOrigBackup && (
                        <button
                          type="button"
                          disabled={restoringOrig}
                          onClick={handleRestoreOriginalDreamteam}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className={`w-3.5 h-3.5 ${restoringOrig ? 'animate-spin' : ''}`} />
                          Restore .orig.csv
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={regeneratingWord || retainedDreamteamRows.length === 0}
                        onClick={handleSaveCuratedAndRegenWord}
                        className="tech-glow-btn inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {regeneratingWord ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {regeneratingWord
                          ? 'Running Script 18...'
                          : remoteContext
                            ? 'Save & Regenerate Word (Script 18)'
                            : 'Apply Curation (Remote Script 18)'}
                      </button>
                    </div>
                  </div>

                  {/* Secondary Quick Curation Controls */}
                  <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={syncFastaOnRegen}
                          onChange={(e) => setSyncFastaOnRegen(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        Sync synthesis FASTA on Script 18 regeneration
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={hideExcluded}
                          onChange={(e) => setHideExcluded(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        Hide unchecked rows
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={keepOnlyFiltered}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md cursor-pointer"
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                        Keep Filtered Only
                      </button>
                      {excludedKeys.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setExcludedKeys(new Set())}
                          className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                        >
                          Restore All Checked
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          handleExportFasta(
                            retainedDreamteamRows,
                            `${remoteContext?.targetPrefix || demoTargetPrefix}_curated_synthesis`
                          )
                        }
                        className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                      >
                        Export Retained FASTA
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Filter Bar + 43-Column Preset Switcher + Data Table */}
              <div className="tech-card rounded-2xl overflow-hidden">
                {/* Column Preset Switcher & Filter Toolbar */}
                <div className="p-4 bg-slate-50/90 border-b border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(Object.keys(COLUMN_GROUPS) as ColumnGroup[]).map((gKey) => (
                        <button
                          key={gKey}
                          type="button"
                          onClick={() => setColumnGroup(gKey)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                            columnGroup === gKey
                              ? 'bg-blue-600 border-blue-600 text-white shadow-2xs'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {COLUMN_GROUPS[gKey].label}
                        </button>
                      ))}
                    </div>

                    {sortColId && (
                      <button
                        type="button"
                        onClick={() => setSortColId(null)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset to CSV Order
                      </button>
                    )}
                  </div>

                  {/* Quick Filters */}
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <div className="relative flex-1 min-w-[200px] max-w-xs">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search Name, No, Germline..."
                        className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="inline-flex items-center gap-1.5">
                      <Filter className="w-3.5 h-3.5 text-slate-400" />
                      <select
                        value={kFilter}
                        onChange={(e) => setKFilter(e.target.value)}
                        className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:border-blue-500"
                      >
                        <option value="ALL">All K</option>
                        <option value="BASELINE">Baselines Only</option>
                        {kValues.map((k) => (
                          <option key={k} value={String(k)}>
                            K = {k}
                          </option>
                        ))}
                      </select>
                    </div>

                    <input
                      type="number"
                      step="0.1"
                      value={maxRmsd}
                      onChange={(e) => setMaxRmsd(e.target.value)}
                      placeholder="RMSD ≤ Å"
                      className="w-28 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                    />

                    <input
                      type="number"
                      step="1"
                      value={minGermline}
                      onChange={(e) => setMinGermline(e.target.value)}
                      placeholder="Germline ≥ %"
                      className="w-32 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                    />

                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={zeroGlycoOnly}
                        onChange={(e) => setZeroGlycoOnly(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      Glyco = 0
                    </label>

                    <span className="ml-auto font-mono text-slate-600 tabular-nums">
                      Showing <strong>{filteredRows.length}</strong> / {activeRows.length} rows
                    </span>
                  </div>
                </div>

                {/* High-Density Sortable & Curatable Table */}
                <div className="overflow-x-auto max-h-[560px]">
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs border-b border-slate-300">
                      <tr>
                        {isDreamteamActive && (
                          <th className="px-3 py-2.5 text-center font-semibold text-slate-700 whitespace-nowrap">
                            Keep
                          </th>
                        )}
                        {isDreamteamActive && (
                          <th className="px-2 py-2.5 text-center font-semibold text-slate-700 whitespace-nowrap">
                            Order
                          </th>
                        )}
                        {visibleColumns.map((col) => {
                          const isSorted = sortColId === col.id;
                          return (
                            <th
                              key={col.id}
                              className={`px-3 py-2.5 font-mono text-[11px] font-bold text-slate-700 whitespace-nowrap select-none cursor-pointer hover:text-blue-700 ${
                                col.align === 'right'
                                  ? 'text-right'
                                  : col.align === 'center'
                                    ? 'text-center'
                                    : 'text-left'
                              }`}
                              onClick={() => toggleSort(col.id)}
                            >
                              <span className="inline-flex items-center gap-1">
                                {col.label}
                                <ArrowUpDown
                                  className={`w-3 h-3 ${
                                    isSorted ? 'text-blue-600' : 'text-slate-400'
                                  }`}
                                />
                              </span>
                            </th>
                          );
                        })}
                        <th className="px-3 py-2.5 text-right font-semibold text-slate-700 whitespace-nowrap">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {filteredRows.map((row) => {
                        const key = rowKey(row);
                        const excluded = !row.isBaseline && excludedKeys.has(key);
                        const isSelected = selectedRow && rowKey(selectedRow) === key;
                        return (
                          <tr
                            key={key}
                            onClick={() => setSelectedRow(row)}
                            className={`transition-colors cursor-pointer ${
                              excluded
                                ? 'bg-slate-50/70 opacity-45 line-through'
                                : isSelected
                                  ? 'bg-blue-50/80'
                                  : row.baselineType === 'Parental_Murine'
                                    ? 'bg-rose-50/35 hover:bg-rose-50/60'
                                    : row.baselineType === 'Humanized_Original'
                                      ? 'bg-amber-50/35 hover:bg-amber-50/60'
                                      : 'bg-white hover:bg-blue-50/40'
                            }`}
                          >
                            {isDreamteamActive && (
                              <td
                                className="px-3 py-2 text-center"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={row.isBaseline || !excluded}
                                  disabled={row.isBaseline}
                                  onChange={() => toggleRowKeep(row)}
                                  title={
                                    row.isBaseline
                                      ? 'Locked baseline required by 18_generate_word_report.py'
                                      : 'Include in curated Dreamteam CSV & Word report'
                                  }
                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60 cursor-pointer"
                                />
                              </td>
                            )}

                            {isDreamteamActive && (
                              <td
                                className="px-2 py-2 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {row.isBaseline ? (
                                  <span className="text-[10px] text-slate-400">Base</span>
                                ) : (
                                  <div className="inline-flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => moveDreamteamRow(row, -1)}
                                      className="p-1 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                                      title="Move up in Word report order"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => moveDreamteamRow(row, 1)}
                                      className="p-1 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                                      title="Move down in Word report order"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}
                              </td>
                            )}

                            {visibleColumns.map((col) => (
                              <td
                                key={col.id}
                                className={`px-3 py-2 whitespace-nowrap text-slate-800 ${
                                  col.align === 'right'
                                    ? 'text-right'
                                    : col.align === 'center'
                                      ? 'text-center'
                                      : 'text-left'
                                }`}
                              >
                                {col.render ? col.render(row) : (col.getValue(row) ?? '—')}
                              </td>
                            ))}

                            <td
                              className="px-3 py-2 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openIn3D(row)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-sans font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md cursor-pointer"
                                  title="Inspect 3D Superposition vs Parental"
                                >
                                  <Box className="w-3 h-3" />
                                  3D
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedRow(row)}
                                  className="px-2 py-1 text-[11px] font-sans font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                                >
                                  Seq
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 2: 3D STRUCTURE SUPERPOSITION ==================== */}
          {studioTab === 'structure3d' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* Left Candidate Selector Rail */}
              <div className="xl:col-span-3 tech-card rounded-2xl p-4 space-y-2.5 max-h-[700px] overflow-y-auto">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-600">
                    Select Variant ({activeRows.length})
                  </span>
                </div>
                <div className="space-y-1.5">
                  {activeRows.map((row) => {
                    const isActive =
                      active3dCandidate && rowKey(active3dCandidate) === rowKey(row);
                    const muts = extractBackMutations(row, humanizedBaseline);
                    return (
                      <button
                        key={rowKey(row)}
                        type="button"
                        onClick={() => setActive3dCandidate(row)}
                        className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          isActive
                            ? 'bg-blue-50/90 border-blue-400 shadow-2xs'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-slate-950">
                            {row.baselineType === 'Parental_Murine'
                              ? 'Parental Murine'
                              : row.baselineType === 'Humanized_Original'
                                ? 'Humanized Original'
                                : `#${Number(row.CleanNo) || row.No} · K=${row.Mut_Count}`}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-blue-700 tabular-nums">
                            {row.AF3_total_CDR_RMSD !== null
                              ? `${row.AF3_total_CDR_RMSD.toFixed(2)} Å`
                              : '—'}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-slate-500 tabular-nums">
                          <span>DockQ {fmtNum(row.AF3_DockQ, 3)}</span>
                          <span>Germ {row.Germline_Content?.toFixed(1) ?? '—'}%</span>
                        </div>
                        {muts.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {muts.slice(0, 6).map((m) => (
                              <span
                                key={m.fullLabel}
                                className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-mono font-semibold text-emerald-800"
                              >
                                {m.fullLabel}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right 3D Superposition Stage */}
              <div className="xl:col-span-9">
                <PdbSuperpositionViewer
                  candidate={active3dCandidate}
                  parentalPdb={pdbPayload?.parentalPdb || null}
                  candidatePdb={pdbPayload?.candidatePdb || null}
                  parentalFile={pdbPayload?.parentalFile}
                  candidateFile={pdbPayload?.candidateFile}
                  sourceStage={pdbPayload?.sourceStage}
                  isApproximateDemo={pdbPayload?.isApproximateDemo}
                  demoNote={pdbPayload?.demoNote}
                  loading={pdbLoading}
                  error={pdbError}
                  cdrs={reportCdrs}
                  mutations={active3dMutations}
                />
              </div>
            </div>
          )}

          {/* ==================== TAB 3: WORD REPORT (.DOCX) ONLINE PREVIEW ==================== */}
          {studioTab === 'word' && (
            <WordReportViewer
              doc={wordDoc}
              loading={wordLoading}
              error={wordError}
              onRefresh={fetchWordPreview}
              onDownloadDocx={hasWordReport ? () => triggerDownload('docx') : undefined}
              isDemoMode={isDemoMode}
              hasUnsavedCuration={hasUnsavedCuration}
            />
          )}
        </>
      )}

      {/* ==================== SLIDE-OVER CANDIDATE DETAIL & 3-TRACK ALIGNMENT DRAWER ==================== */}
      {selectedRow && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/35 backdrop-blur-xs flex justify-end"
          onClick={() => setSelectedRow(null)}
        >
          <div
            className="w-full max-w-3xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-slate-50/80">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-blue-700">
                    #{selectedRow.CleanNo} · {selectedRow.Bucket || `K=${selectedRow.Mut_Count}`}
                  </span>
                  {selectedRow.Selection_Channel && (
                    <span className="font-mono text-[11px] text-slate-500">
                      · {selectedRow.Selection_Channel}
                    </span>
                  )}
                </div>
                <h2 className="text-base font-extrabold text-slate-950 font-mono break-all mt-0.5">
                  {selectedRow.Name}
                </h2>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openIn3D(selectedRow)}
                  className="tech-glow-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg cursor-pointer"
                >
                  <Box className="w-3.5 h-3.5" />
                  3D Superposition
                </button>
                <button
                  type="button"
                  onClick={() => copyCandidateFasta(selectedRow)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy FASTA
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRow(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Key Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono tabular-nums">
                {[
                  { k: 'AF3 CDR RMSD', v: `${fmtNum(selectedRow.AF3_total_CDR_RMSD, 3)} Å` },
                  { k: 'AF3 DockQ', v: fmtNum(selectedRow.AF3_DockQ, 3) },
                  { k: 'AF3 pLDDT', v: fmtNum(selectedRow.AF3_pLDDT, 2) },
                  { k: 'pTM / ipTM', v: `${fmtNum(selectedRow.AF3_pTM, 2)} / ${fmtNum(selectedRow.AF3_ipTM, 2)}` },
                  { k: 'Germline (H/L)', v: `${fmtNum(selectedRow.Germline_Content, 1)}% (${fmtNum(selectedRow.Heavy_Germline_Content, 0)}/${fmtNum(selectedRow.Light_Germline_Content, 0)})` },
                  { k: 'Predicted ADA', v: selectedRow.Predicted_ADA_Rate !== null ? `${selectedRow.Predicted_ADA_Rate.toFixed(2)}%` : '—' },
                  { k: 'Global DRB1', v: fmtNum(selectedRow.Global_DRB1_Score, 1) },
                  { k: 'ProGen2 PPL', v: fmtNum(selectedRow.ProGen2_Perplexity, 3) },
                ].map((m) => (
                  <div key={m.k} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                    <div className="text-[10px] font-sans font-semibold uppercase text-slate-500">{m.k}</div>
                    <div className="text-sm font-bold text-slate-950 mt-0.5">{m.v}</div>
                  </div>
                ))}
              </div>

              {/* VH & VL Physicochemical Comparison Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                  VH &amp; VL Developability &amp; Germline Profile
                </div>
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead className="bg-slate-50/50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-sans">Chain</th>
                      <th className="px-3 py-1.5 text-right">Len</th>
                      <th className="px-3 py-1.5 text-right">MW (Da)</th>
                      <th className="px-3 py-1.5 text-right">pI</th>
                      <th className="px-3 py-1.5 text-right">GRAVY</th>
                      <th className="px-3 py-1.5 text-right">Instab.</th>
                      <th className="px-3 py-1.5 text-right">Chg 7.4</th>
                      <th className="px-3 py-1.5 text-right">Glyco</th>
                      <th className="px-3 py-1.5 text-left">V / J Germline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="px-3 py-2 font-bold text-blue-700">VH</td>
                      <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VH_Length, 0)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VH_MW, 1)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VH_pI, 2)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VH_GRAVY, 3)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VH_Instability, 2)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VH_Charge_pH7_4, 2)}</td>
                      <td className="px-3 py-2 text-right">
                        {fmtNum(selectedRow.VH_Glyco_Count, 0)}
                        {selectedRow.VH_Glyco_Sites ? ` (${selectedRow.VH_Glyco_Sites})` : ''}
                      </td>
                      <td className="px-3 py-2 text-left text-[11px] text-slate-600">
                        {selectedRow.Heavy_V_Germline || '—'} / {selectedRow.Heavy_J_Germline || '—'}
                      </td>
                    </tr>
                    {selectedRow.VL && (
                      <tr>
                        <td className="px-3 py-2 font-bold text-cyan-700">VL</td>
                        <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VL_Length, 0)}</td>
                        <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VL_MW, 1)}</td>
                        <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VL_pI, 2)}</td>
                        <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VL_GRAVY, 3)}</td>
                        <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VL_Instability, 2)}</td>
                        <td className="px-3 py-2 text-right">{fmtNum(selectedRow.VL_Charge_pH7_4, 2)}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtNum(selectedRow.VL_Glyco_Count, 0)}
                          {selectedRow.VL_Glyco_Sites ? ` (${selectedRow.VL_Glyco_Sites})` : ''}
                        </td>
                        <td className="px-3 py-2 text-left text-[11px] text-slate-600">
                          {selectedRow.Light_V_Germline || '—'} / {selectedRow.Light_J_Germline || '—'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Publication-grade 3-Track Sequence Alignments */}
              {renderThreeTrackSequence(
                'VH',
                selectedRow.VH,
                selectedRow.Heavy_V_Germline
              )}
              {selectedRow.VL &&
                renderThreeTrackSequence(
                  'VL',
                  selectedRow.VL,
                  selectedRow.Light_V_Germline
                )}
            </div>
          </div>
        </div>
      )}

      {/* Stage 1 CDR Report Modal */}
      {showReportModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-6"
          onClick={() => setShowReportModal(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[82vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950 font-mono">
                stage1_antibody_analysis_report_final.txt
              </h3>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-5 text-xs font-mono leading-relaxed text-slate-800 whitespace-pre-wrap">
              {reportTxt}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
