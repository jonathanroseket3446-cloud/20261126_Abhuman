import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Atom,
  Camera,
  Download,
  Eye,
  EyeOff,
  Focus,
  Layers,
  Loader2,
  Moon,
  Palette,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Sun,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { BackMutationSite, CandidateRow } from '../types';
import { CdrInterval, KabschResult, superposeCandidateOntoParental } from '../utils/kabsch';
import {
  FRAMEWORK_COLORS,
  getCandidateAtomColor,
  getCdrColorToken,
  getParentalGhostAtomColor,
  getPlddtColor,
} from '../utils/cdrColors';
import InfoTooltip from './InfoTooltip';

export interface OverlayStructureItem {
  id: string;
  label: string;
  row?: CandidateRow;
  pdb: string | null;
  fileName?: string;
  loading?: boolean;
  error?: string | null;
  isLocalUpload?: boolean;
}

interface PdbSuperpositionViewerProps {
  candidate: CandidateRow | null;
  parentalPdb: string | null;
  candidatePdb: string | null;
  parentalFile?: string;
  candidateFile?: string;
  sourceStage?: string;
  isApproximateDemo?: boolean;
  demoNote?: string;
  isVhh?: boolean;
  loading: boolean;
  error: string | null;
  cdrs: { vh: CdrInterval[]; vl: CdrInterval[] };
  mutations: BackMutationSite[];
  parentalDiffSites?: BackMutationSite[];
  allCandidates?: CandidateRow[];
  overlayStructures?: OverlayStructureItem[];
  onToggleOverlayCandidate?: (row: CandidateRow) => void;
  onRemoveOverlay?: (id: string) => void;
  onClearOverlays?: () => void;
  onUploadLocalOverlayPdb?: (fileName: string, pdbText: string) => void;
}

type ColorScheme = 'cdr' | 'chains' | 'plddt';
type ChainFilter = 'ALL' | 'A' | 'B';
type StructureStyle = 'cartoon' | 'tube';

interface SceneStructureEntry {
  id: string;
  label: string;
  subLabel?: string;
  kind: 'parental' | 'primary' | 'overlay';
  pdb: string | null;
  fileName?: string;
  loading?: boolean;
  error?: string | null;
  row?: CandidateRow;
  isLocalUpload?: boolean;
  chains: string[];
}

interface StructureVisualConfig {
  visible: boolean;
  opacity: number;
  style: StructureStyle;
  chainColors: Record<string, string>;
}

interface HoveredAtomInfo {
  modelLabel: string;
  modelColor: string;
  chain: string;
  resn: string;
  resi: number;
  atom: string;
  bFactor?: number;
  region: string;
}

const DEFAULT_STRUCTURE_PALETTES: Array<{ A: string; B: string; extra: string[] }> = [
  { A: '#EA580C', B: '#F59E0B', extra: ['#D97706', '#B45309', '#9A3412'] }, // 0001 Parental: Amber-Orange
  { A: '#2563EB', B: '#0891B2', extra: ['#0284C7', '#1D4ED8', '#0369A1'] }, // Primary Candidate: Cobalt / Cyan
  { A: '#059669', B: '#14B8A6', extra: ['#10B981', '#0D9488', '#047857'] }, // Overlay 1: Emerald / Teal
  { A: '#7C3AED', B: '#C026D3', extra: ['#9333EA', '#6D28D9', '#A21CAF'] }, // Overlay 2: Violet / Fuchsia
  { A: '#E11D48', B: '#FB7185', extra: ['#BE123C', '#F43F5E', '#9F1239'] }, // Overlay 3: Rose / Coral
  { A: '#CA8A04', B: '#65A30D', extra: ['#A16207', '#4D7C0F', '#84CC16'] }, // Overlay 4: Gold / Olive
  { A: '#475569', B: '#64748B', extra: ['#334155', '#0F766E', '#4F46E5'] }, // Overlay 5+: Slate
];

const QUICK_CHAIN_SWATCHES = [
  '#2563EB',
  '#0891B2',
  '#EA580C',
  '#F59E0B',
  '#059669',
  '#14B8A6',
  '#7C3AED',
  '#E11D48',
  '#65A30D',
  '#475569',
];

function extractPdbChains(pdbText: string | null, isVhh: boolean, isLocalUpload?: boolean): string[] {
  if (!pdbText) return isVhh ? ['A'] : ['A', 'B'];
  const seen = new Set<string>();
  const lines = pdbText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith('ATOM  ') && line.length > 21) {
      const ch = (line[21] || 'A').trim() || 'A';
      if (isVhh && !isLocalUpload && ch === 'B') continue;
      seen.add(ch);
    }
  }
  const list = Array.from(seen);
  if (list.length === 0) return isVhh ? ['A'] : ['A', 'B'];
  return list;
}

function getDefaultChainColor(
  paletteIdx: number,
  chain: string,
  chainIdx: number,
  kind: 'parental' | 'primary' | 'overlay',
  darkCanvas: boolean
): string {
  const pal = DEFAULT_STRUCTURE_PALETTES[paletteIdx % DEFAULT_STRUCTURE_PALETTES.length];
  if (kind === 'parental') {
    if (chain === 'A') return darkCanvas ? FRAMEWORK_COLORS.PARENTAL_DARK : pal.A;
    if (chain === 'B') return darkCanvas ? '#FBBF24' : pal.B;
  }
  if (chain === 'A') return pal.A;
  if (chain === 'B') return pal.B;
  return pal.extra[chainIdx % pal.extra.length];
}

function formatChainDisplay(chain: string, isVhh: boolean, isLocalUpload?: boolean): string {
  if (!isLocalUpload) {
    if (chain === 'A') return isVhh ? 'VHH (A)' : 'VH (A)';
    if (chain === 'B') return 'VL (B)';
  }
  return `Chain ${chain}`;
}

function formatShortCandidateLabel(row: CandidateRow): string {
  if (row.baselineType === 'Parental_Murine') return '0001 Parental';
  if (row.baselineType === 'Humanized_Original') return '0002 Humanized';
  const num = String(Number(row.CleanNo) || row.No).padStart(4, '0');
  return `#${num} · K=${row.Mut_Count}`;
}

function classifyRegion(
  chain: string,
  resi: number,
  cdrs: { vh: CdrInterval[]; vl: CdrInterval[] },
  isVhh: boolean
): string {
  const list = chain === 'B' ? cdrs.vl : cdrs.vh;
  const hit = list.find((c) => resi >= c.start && resi <= c.end);
  if (hit) {
    if (isVhh) return hit.name;
    return `${chain === 'B' ? 'VL' : 'VH'}-${hit.name}`;
  }
  return isVhh ? 'VHH-FR' : chain === 'B' ? 'VL-FR' : 'VH-FR';
}

export default function PdbSuperpositionViewer({
  candidate,
  parentalPdb,
  candidatePdb,
  parentalFile,
  candidateFile,
  sourceStage,
  isApproximateDemo,
  demoNote,
  isVhh: isVhhProp,
  loading,
  error,
  cdrs,
  mutations,
  parentalDiffSites = [],
  allCandidates = [],
  overlayStructures = [],
  onToggleOverlayCandidate,
  onRemoveOverlay,
  onClearOverlays,
  onUploadLocalOverlayPdb,
}: PdbSuperpositionViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const threeDmolRef = useRef<any>(null);
  const lastSceneSigRef = useRef<string>('');
  const localFileInputRef = useRef<HTMLInputElement>(null);

  // Global molecular representation controls
  const [showAtomicMuts, setShowAtomicMuts] = useState(true);
  const [showCdrSidechains, setShowCdrSidechains] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [colorScheme, setColorScheme] = useState<ColorScheme>('cdr');
  const [chainFilter, setChainFilter] = useState<ChainFilter>('ALL');
  const [isSpinning, setIsSpinning] = useState(false);
  const [darkCanvas, setDarkCanvas] = useState(false);
  const [showOverlayManager, setShowOverlayManager] = useState(true);
  const [selectedAddCandidateKey, setSelectedAddCandidateKey] = useState('');

  // Dynamic reference anchor ID (defaults to 'parental', can be switched to any loaded structure)
  const [referenceId, setReferenceId] = useState<string>('parental');

  // Per-structure visual overrides (visibility, opacity, style, custom per-chain colors)
  const [visualConfigs, setVisualConfigs] = useState<Record<string, Partial<StructureVisualConfig>>>(
    {}
  );
  const [openSwatchTarget, setOpenSwatchTarget] = useState<{ entryId: string; chain: string } | null>(
    null
  );

  const [activeFocus, setActiveFocus] = useState<string>('ALL');
  const [hoveredAtom, setHoveredAtom] = useState<HoveredAtomInfo | null>(null);
  const [viewerReady, setViewerReady] = useState(false);

  const isVhh = isVhhProp ?? (!candidate?.VL && cdrs.vl.length === 0);
  const isSameAsParental = candidate?.baselineType === 'Parental_Murine';
  const isHumanizedBaseline = candidate?.baselineType === 'Humanized_Original';

  const shortNo = candidate
    ? String(Number(candidate.CleanNo) || candidate.No).padStart(4, '0')
    : '—';

  const primaryCandidateKey = candidate ? `${candidate.CleanNo || candidate.No}_${candidate.Name}` : '';

  // Build unified ordered list of all structures participating in the 3D superposition
  const sceneEntries = useMemo<SceneStructureEntry[]>(() => {
    const entries: SceneStructureEntry[] = [];

    if (parentalPdb) {
      entries.push({
        id: 'parental',
        label: '0001 Parental',
        subLabel: 'Murine Reference',
        kind: 'parental',
        pdb: parentalPdb,
        fileName: parentalFile,
        chains: extractPdbChains(parentalPdb, isVhh, false),
      });
    }

    if (candidate && !isSameAsParental && candidatePdb) {
      entries.push({
        id: 'primary',
        label: formatShortCandidateLabel(candidate),
        subLabel: candidate.Name,
        kind: 'primary',
        pdb: candidatePdb,
        fileName: candidateFile,
        row: candidate,
        chains: extractPdbChains(candidatePdb, isVhh, false),
      });
    }

    for (const ov of overlayStructures) {
      // Avoid duplicating 0001 Parental or the currently active Primary candidate
      if (ov.row?.baselineType === 'Parental_Murine' && parentalPdb) continue;
      if (
        ov.row &&
        candidate &&
        `${ov.row.CleanNo || ov.row.No}_${ov.row.Name}` === primaryCandidateKey
      ) {
        continue;
      }
      entries.push({
        id: ov.id,
        label: ov.label,
        subLabel: ov.row?.Name || ov.fileName,
        kind: 'overlay',
        pdb: ov.pdb,
        fileName: ov.fileName,
        loading: ov.loading,
        error: ov.error,
        row: ov.row,
        isLocalUpload: ov.isLocalUpload,
        chains: extractPdbChains(ov.pdb, isVhh, ov.isLocalUpload),
      });
    }

    return entries;
  }, [
    parentalPdb,
    parentalFile,
    candidate,
    isSameAsParental,
    candidatePdb,
    candidateFile,
    overlayStructures,
    primaryCandidateKey,
    isVhh,
  ]);

  // Resolve active reference structure (falls back to 'parental' or first entry with PDB)
  const effectiveReference = useMemo<SceneStructureEntry | null>(() => {
    const exact = sceneEntries.find((e) => e.id === referenceId && e.pdb);
    if (exact) return exact;
    const parental = sceneEntries.find((e) => e.id === 'parental' && e.pdb);
    if (parental) return parental;
    return sceneEntries.find((e) => e.pdb) || null;
  }, [sceneEntries, referenceId]);

  // Keep referenceId synced if referenced overlay was removed
  useEffect(() => {
    if (effectiveReference && effectiveReference.id !== referenceId) {
      setReferenceId(effectiveReference.id);
    }
  }, [effectiveReference, referenceId]);

  // Helper to resolve effective visual settings for any entry
  const getEntryVisual = (entry: SceneStructureEntry, index: number): StructureVisualConfig => {
    const override = visualConfigs[entry.id] || {};
    const paletteIdx =
      entry.kind === 'parental' ? 0 : entry.kind === 'primary' ? 1 : Math.max(2, index);

    const defaultChainColors: Record<string, string> = {};
    entry.chains.forEach((ch, cIdx) => {
      defaultChainColors[ch] = getDefaultChainColor(paletteIdx, ch, cIdx, entry.kind, darkCanvas);
    });

    const defaultOpacity =
      entry.kind === 'parental'
        ? isSameAsParental && sceneEntries.length === 1
          ? 1.0
          : 0.72
        : entry.kind === 'primary'
          ? 1.0
          : 0.88;

    return {
      visible: override.visible ?? true,
      opacity: override.opacity ?? defaultOpacity,
      style: override.style ?? 'cartoon',
      chainColors: { ...defaultChainColors, ...(override.chainColors || {}) },
    };
  };

  const updateEntryVisual = (
    entryId: string,
    patch: Partial<Omit<StructureVisualConfig, 'chainColors'>> & {
      chainColorPatch?: Record<string, string>;
    }
  ) => {
    setVisualConfigs((prev) => {
      const cur = prev[entryId] || {};
      const next: Partial<StructureVisualConfig> = {
        ...cur,
        ...(patch.visible !== undefined ? { visible: patch.visible } : {}),
        ...(patch.opacity !== undefined ? { opacity: patch.opacity } : {}),
        ...(patch.style !== undefined ? { style: patch.style } : {}),
      };
      if (patch.chainColorPatch) {
        next.chainColors = { ...(cur.chainColors || {}), ...patch.chainColorPatch };
      }
      return { ...prev, [entryId]: next };
    });
  };

  const resetAllChainColors = () => {
    setVisualConfigs((prev) => {
      const next: Record<string, Partial<StructureVisualConfig>> = {};
      for (const [id, cfg] of Object.entries(prev)) {
        const { chainColors: _ignored, ...rest } = cfg;
        next[id] = rest;
      }
      return next;
    });
    setOpenSwatchTarget(null);
    toast.success('Reset all chain colors to default high-contrast palette.');
  };

  // Effective atomic sites to display for primary candidate vs 0001
  const displayedSites = useMemo<BackMutationSite[]>(() => {
    const raw = isSameAsParental || isHumanizedBaseline ? parentalDiffSites : mutations;
    return raw.filter((s) => !(isVhh && s.pdbChain === 'B'));
  }, [isSameAsParental, isHumanizedBaseline, parentalDiffSites, mutations, isVhh]);

  const effectiveChainFilter: ChainFilter = isVhh ? 'A' : chainFilter;

  // Compute Kabsch Framework-anchored 3D superposition for EVERY structure against effectiveReference
  const kabschById = useMemo<Record<string, KabschResult>>(() => {
    const result: Record<string, KabschResult> = {};
    if (!effectiveReference?.pdb) return result;

    for (const entry of sceneEntries) {
      if (!entry.pdb) continue;
      if (entry.id === effectiveReference.id) {
        result[entry.id] = {
          alignedCandidatePdb: entry.pdb,
          frameworkCaRmsd: 0,
          allCaRmsd: 0,
          cdrCaRmsd: 0,
          matchedFrameworkAtoms: 0,
          perCdrCaRmsd: [],
          perResidueCaShift: {},
        };
      } else {
        try {
          result[entry.id] = superposeCandidateOntoParental(
            effectiveReference.pdb,
            entry.pdb,
            cdrs
          );
        } catch {
          result[entry.id] = {
            alignedCandidatePdb: entry.pdb,
            frameworkCaRmsd: 0,
            allCaRmsd: 0,
            cdrCaRmsd: null,
            matchedFrameworkAtoms: 0,
            perCdrCaRmsd: [],
            perResidueCaShift: {},
          };
        }
      }
    }
    return result;
  }, [sceneEntries, effectiveReference, cdrs]);

  // Primary Kabsch readout (primary candidate vs reference, or first non-ref entry)
  const primaryKabsch: KabschResult | null = useMemo(() => {
    if (kabschById.primary) return kabschById.primary;
    if (effectiveReference && kabschById[effectiveReference.id]) {
      return kabschById[effectiveReference.id];
    }
    return null;
  }, [kabschById, effectiveReference]);

  // Lazy-load 3Dmol WebGL viewer on mount
  useEffect(() => {
    let mounted = true;
    import('3dmol')
      .then((mod) => {
        if (!mounted) return;
        const lib = (mod as any).default || mod;
        threeDmolRef.current = lib;
        if (containerRef.current && !viewerRef.current) {
          viewerRef.current = lib.createViewer(containerRef.current, {
            backgroundColor: '#F8FAFC',
            antialias: true,
          });
          setViewerReady(true);
        }
      })
      .catch((err) => {
        console.error('Failed to initialize 3Dmol:', err);
      });

    return () => {
      mounted = false;
      if (viewerRef.current) {
        try {
          viewerRef.current.spin(false);
          viewerRef.current.clear();
        } catch {
          // ignore
        }
        viewerRef.current = null;
      }
    };
  }, []);

  // Toggle continuous turntable spin without resetting camera or rebuilding models
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !viewerReady) return;
    try {
      viewer.spin(isSpinning ? 'y' : false, 0.55);
    } catch {
      // ignore
    }
  }, [isSpinning, viewerReady]);

  // Re-render WebGL molecular scene whenever PDB data, alignment, colors, or toggles change
  useEffect(() => {
    const viewer = viewerRef.current;
    const $3Dmol = threeDmolRef.current;
    if (!viewer || !$3Dmol || !viewerReady || !effectiveReference?.pdb) return;

    try {
      const sceneSig = `${effectiveReference.id}::${sceneEntries
        .filter((e) => e.pdb)
        .map((e) => `${e.id}:${e.fileName || ''}`)
        .join('|')}`;
      const shouldZoomToFit = lastSceneSigRef.current !== sceneSig;
      let prevView: number[] | null = null;
      if (!shouldZoomToFit && typeof viewer.getView === 'function') {
        try {
          const v = viewer.getView();
          if (Array.isArray(v) && v.length > 0) prevView = v;
        } catch {
          prevView = null;
        }
      }

      viewer.clear();
      viewer.removeAllSurfaces();
      viewer.removeAllLabels();
      viewer.setBackgroundColor(darkCanvas ? '#0F172A' : '#F8FAFC');

      const toResiRange = (c: CdrInterval) => {
        const arr: number[] = [];
        for (let r = c.start; r <= c.end; r += 1) arr.push(r);
        return arr;
      };

      const chainAllowed = (ch: string, isLocalUpload?: boolean) => {
        if (isVhh && !isLocalUpload && ch === 'B') return false;
        if (effectiveChainFilter === 'ALL') return true;
        return effectiveChainFilter === ch;
      };

      const buildBackboneSpec = (
        color: string,
        opacity: number,
        thickness: number,
        styleMode: StructureStyle
      ) =>
        styleMode === 'tube'
          ? { cartoon: { style: 'trace', color, opacity, thickness: thickness * 0.9 } }
          : { cartoon: { color, opacity, thickness } };

      const modelsById: Record<string, any> = {};
      const visibleEntries: Array<{
        entry: SceneStructureEntry;
        cfg: StructureVisualConfig;
        model: any;
      }> = [];

      // Render every structure in sceneEntries
      sceneEntries.forEach((entry, idx) => {
        const alignedPdb = kabschById[entry.id]?.alignedCandidatePdb || entry.pdb;
        if (!alignedPdb) return;

        const cfg = getEntryVisual(entry, idx);
        const model = viewer.addModel(alignedPdb, 'pdb');
        model.setStyle({}, {});
        modelsById[entry.id] = model;

        if (!cfg.visible) return;
        visibleEntries.push({ entry, cfg, model });

        const isPrimaryModel =
          entry.kind === 'primary' ||
          (entry.kind === 'parental' && isSameAsParental && sceneEntries.length === 1);
        const baseThick = isPrimaryModel ? 0.44 : 0.41;

        entry.chains.forEach((ch) => {
          if (!chainAllowed(ch, entry.isLocalUpload)) return;
          const customChainHex = cfg.chainColors[ch] || '#2563EB';

          if (colorScheme === 'plddt') {
            model.setStyle(
              { chain: ch },
              {
                cartoon: {
                  style: cfg.style === 'tube' ? 'trace' : 'ribbon',
                  opacity: cfg.opacity,
                  thickness: baseThick,
                  colorfunc: (atom: any) => getPlddtColor(atom?.b),
                },
              }
            );
          } else if (colorScheme === 'chains') {
            // Pure user-defined per-chain coloring across full chains
            model.setStyle(
              { chain: ch },
              buildBackboneSpec(customChainHex, cfg.opacity, baseThick, cfg.style)
            );
          } else {
            // 'cdr' mode:
            // - Primary candidate FR uses its configured chain color (default Cobalt/Cyan or user custom)
            //   and CDR1-3 loops highlight in the unified 6-color CDR palette.
            // - Parental & extra overlay structures render in their configured per-chain colors
            //   with slightly emphasized CDR loop thickness for effortless visual comparison.
            model.setStyle(
              { chain: ch },
              buildBackboneSpec(customChainHex, cfg.opacity, baseThick, cfg.style)
            );
          }
        });

        // CDR loop highlight in 'cdr' color mode
        if (colorScheme === 'cdr' && !entry.isLocalUpload) {
          if (chainAllowed('A', false)) {
            cdrs.vh.forEach((c) => {
              const token = getCdrColorToken('VH', c.name);
              const cdrHex = isPrimaryModel ? token.hex : cfg.chainColors.A || '#EA580C';
              model.setStyle(
                { chain: 'A', resi: toResiRange(c) },
                buildBackboneSpec(
                  cdrHex,
                  isPrimaryModel ? cfg.opacity : Math.min(1, cfg.opacity + 0.14),
                  isPrimaryModel ? 0.58 : 0.5,
                  cfg.style
                )
              );
            });
          }
          if (chainAllowed('B', false)) {
            cdrs.vl.forEach((c) => {
              const token = getCdrColorToken('VL', c.name);
              const cdrHex = isPrimaryModel ? token.hex : cfg.chainColors.B || '#F59E0B';
              model.setStyle(
                { chain: 'B', resi: toResiRange(c) },
                buildBackboneSpec(
                  cdrHex,
                  isPrimaryModel ? cfg.opacity : Math.min(1, cfg.opacity + 0.14),
                  isPrimaryModel ? 0.58 : 0.5,
                  cfg.style
                )
              );
            });
          }
        }
      });

      const parentalModel = modelsById.parental;
      const primaryModel = modelsById.primary || parentalModel;
      const parentalEntry = sceneEntries.find((e) => e.id === 'parental');
      const primaryEntry = sceneEntries.find((e) => e.id === 'primary');
      const parentalCfg = parentalEntry ? getEntryVisual(parentalEntry, 0) : null;
      const primaryCfg = primaryEntry ? getEntryVisual(primaryEntry, 1) : null;

      // ==================== CDR ATOMIC SIDECHAINS ====================
      if (showCdrSidechains) {
        const applyCdrSticks = (chainType: 'VH' | 'VL', chainId: 'A' | 'B', intervals: CdrInterval[]) => {
          if (!chainAllowed(chainId, false)) return;
          intervals.forEach((c) => {
            const tok = getCdrColorToken(chainType, c.name);
            const sel = { chain: chainId, resi: toResiRange(c) };
            visibleEntries.forEach(({ entry, cfg, model }) => {
              if (entry.isLocalUpload) return;
              const isPrim = entry.kind === 'primary';
              const stickCarbonHex =
                colorScheme === 'chains'
                  ? cfg.chainColors[chainId] || tok.hex
                  : isPrim
                    ? tok.hex
                    : cfg.chainColors[chainId] || '#EA580C';
              model.setStyle(
                sel,
                {
                  stick: {
                    radius: isPrim ? 0.16 : 0.13,
                    opacity: Math.max(0.75, cfg.opacity),
                    colorfunc: (atom: any) => {
                      const e = (atom?.elem || 'C').toUpperCase();
                      if (e === 'N') return '#2563EB';
                      if (e === 'O') return '#EF4444';
                      if (e === 'S') return '#EAB308';
                      return entry.kind === 'parental' && colorScheme !== 'chains'
                        ? getParentalGhostAtomColor(atom?.elem)
                        : stickCarbonHex;
                    },
                  },
                },
                true
              );
            });
          });
        };
        applyCdrSticks('VH', 'A', cdrs.vh);
        applyCdrSticks('VL', 'B', cdrs.vl);
      }

      // ==================== ATOMIC BALL-AND-STICK FOR MUTATIONS & 0001 PARENTAL SIDECHAINS ====================
      if (showAtomicMuts && displayedSites.length > 0) {
        const showParentalMuts = Boolean(parentalModel && parentalCfg?.visible);
        const showPrimaryMuts = Boolean(!isSameAsParental && primaryModel && primaryCfg?.visible);

        for (const mut of displayedSites) {
          if (!chainAllowed(mut.pdbChain, false)) continue;
          const sel = { chain: mut.pdbChain, resi: mut.pos };

          if (showParentalMuts && parentalModel && parentalCfg) {
            parentalModel.setStyle(
              sel,
              {
                stick: {
                  radius: isSameAsParental ? 0.21 : 0.17,
                  opacity: isSameAsParental ? 1.0 : Math.max(0.82, parentalCfg.opacity),
                  colorfunc: (atom: any) => getParentalGhostAtomColor(atom?.elem),
                },
                sphere: {
                  scale: isSameAsParental ? 0.26 : 0.22,
                  opacity: isSameAsParental ? 1.0 : Math.max(0.82, parentalCfg.opacity),
                  colorfunc: (atom: any) => getParentalGhostAtomColor(atom?.elem),
                },
              },
              true
            );
          }

          if (showPrimaryMuts && primaryModel) {
            primaryModel.setStyle(
              sel,
              {
                stick: {
                  radius: 0.21,
                  colorfunc: (atom: any) => getCandidateAtomColor(atom?.elem),
                },
                sphere: {
                  scale: 0.26,
                  colorfunc: (atom: any) => getCandidateAtomColor(atom?.elem),
                },
              },
              true
            );
          }

          if (showContacts) {
            const targetModel = showPrimaryMuts ? primaryModel : showParentalMuts ? parentalModel : null;
            if (targetModel) {
              targetModel.setStyle(
                { within: { distance: 4.5, sel }, not: sel },
                {
                  line: {
                    linewidth: 1.5,
                    colorfunc: (atom: any) => {
                      const e = (atom?.elem || 'C').toUpperCase();
                      if (e === 'N') return '#3B82F6';
                      if (e === 'O') return '#EF4444';
                      if (e === 'S') return '#EAB308';
                      return darkCanvas ? '#94A3B8' : '#64748B';
                    },
                  },
                },
                true
              );
            }
          }

          if (showLabels) {
            const labelModel = showPrimaryMuts ? primaryModel : showParentalMuts ? parentalModel : null;
            if (labelModel) {
              const atoms = labelModel.selectedAtoms({ ...sel, atom: 'CA' });
              if (atoms && atoms.length > 0) {
                const a = atoms[0];
                const chainPrefix = isVhh ? 'VHH' : mut.chain;
                const parAA = mut.parentalAA || mut.mutAA;
                const displayLbl = isSameAsParental
                  ? `${chainPrefix}:${parAA}${mut.pos} (0001)`
                  : isHumanizedBaseline
                    ? `${chainPrefix}:${parAA}${mut.pos}→${mut.humAA}`
                    : `${chainPrefix}:${mut.label} [0001:${parAA}]`;

                viewer.addLabel(displayLbl, {
                  position: { x: a.x, y: a.y, z: a.z },
                  font: 'JetBrains Mono, monospace',
                  fontSize: 10.5,
                  fontColor: isSameAsParental
                    ? darkCanvas
                      ? '#FFEDD5'
                      : '#9A3412'
                    : darkCanvas
                      ? '#ECFDF5'
                      : '#064E3B',
                  backgroundColor: isSameAsParental
                    ? darkCanvas
                      ? 'rgba(154, 52, 18, 0.90)'
                      : 'rgba(255, 247, 237, 0.96)'
                    : darkCanvas
                      ? 'rgba(6, 78, 59, 0.90)'
                      : 'rgba(236, 253, 245, 0.96)',
                  borderColor: isSameAsParental ? '#EA580C' : '#059669',
                  borderThickness: 1,
                  backgroundOpacity: 0.95,
                  inFront: true,
                  showBackground: true,
                });
              }
            }
          }
        }
      }

      // Interactive Atom Hover Inspection across ALL visible superposed structures
      visibleEntries.forEach(({ entry, cfg, model }) => {
        if (!model || typeof model.setHoverable !== 'function') return;
        model.setHoverable(
          {},
          true,
          (atom: any) => {
            if (!atom) return;
            const ch = atom.chain || 'A';
            setHoveredAtom({
              modelLabel: entry.label,
              modelColor: cfg.chainColors[ch] || cfg.chainColors.A || '#2563EB',
              chain: ch,
              resn: atom.resn || 'RES',
              resi: Number(atom.resi) || 0,
              atom: atom.atom || 'CA',
              bFactor: typeof atom.b === 'number' ? atom.b : undefined,
              region: entry.isLocalUpload
                ? `Chain ${ch}`
                : classifyRegion(ch, Number(atom.resi) || 0, cdrs, isVhh),
            });
          },
          () => {
            setHoveredAtom(null);
          }
        );
      });

      if (shouldZoomToFit || !prevView) {
        viewer.zoomTo();
        lastSceneSigRef.current = sceneSig;
        setActiveFocus('ALL');
      } else {
        try {
          viewer.setView(prevView);
        } catch {
          viewer.zoomTo();
        }
      }
      viewer.render();
      if (isSpinning) viewer.spin('y', 0.55);
    } catch (e) {
      console.error('3Dmol render error:', e);
    }
  }, [
    viewerReady,
    sceneEntries,
    effectiveReference,
    kabschById,
    visualConfigs,
    cdrs,
    displayedSites,
    showAtomicMuts,
    showCdrSidechains,
    showContacts,
    showLabels,
    colorScheme,
    effectiveChainFilter,
    darkCanvas,
    isSameAsParental,
    isHumanizedBaseline,
    isVhh,
  ]);

  // Handle container resize cleanly
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (viewerRef.current) {
        try {
          viewerRef.current.resize();
          viewerRef.current.render();
        } catch {
          // ignore
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const focusSite = (mut: BackMutationSite) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const key = isVhh ? mut.fullLabel.replace(/^VH:/, 'VHH:') : mut.fullLabel;
    setActiveFocus(key);
    viewer.zoomTo({ chain: mut.pdbChain, resi: mut.pos }, 450, true);
    viewer.render();
  };

  const focusCdrLoop = (chain: 'VH' | 'VL', cdr: CdrInterval) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const resis: number[] = [];
    for (let r = cdr.start; r <= cdr.end; r += 1) resis.push(r);
    const token = getCdrColorToken(chain, cdr.name);
    const label = isVhh ? token.vhhShortLabel : token.shortLabel;
    setActiveFocus(label);
    viewer.zoomTo({ chain: chain === 'VH' ? 'A' : 'B', resi: resis }, 450, true);
    viewer.render();
  };

  const resetCamera = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    setActiveFocus('ALL');
    viewer.zoomTo({}, 350);
    viewer.render();
  };

  const exportSnapshot = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    try {
      const dataUri = viewer.pngURI();
      const a = document.createElement('a');
      a.href = dataUri;
      a.download = `${candidate?.CleanNo || 'antibody'}_af3_superposition.png`;
      a.click();
      toast.success('Exported 3D structural superposition PNG.');
    } catch {
      toast.error('PNG snapshot export failed.');
    }
  };

  const downloadAlignedEntryPdb = (entry: SceneStructureEntry) => {
    const pdbText = kabschById[entry.id]?.alignedCandidatePdb || entry.pdb;
    if (!pdbText) return;
    const blob = new Blob([pdbText], { type: 'chemical/x-pdb;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = entry.label.replace(/[^A-Za-z0-9._-]+/g, '_');
    const refTag = (effectiveReference?.label || 'ref').replace(/[^A-Za-z0-9._-]+/g, '_');
    a.href = url;
    a.download = `${safeName}_aligned_to_${refTag}.pdb`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded aligned PDB: ${entry.label}`);
  };

  const downloadAlignedPdb = () => {
    const target = sceneEntries.find((e) => e.id === 'primary') || sceneEntries[0];
    if (target) downloadAlignedEntryPdb(target);
  };

  const handleLocalPdbFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadLocalOverlayPdb) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (!text.includes('ATOM')) {
        toast.error('Selected file does not contain valid PDB ATOM records.');
        return;
      }
      onUploadLocalOverlayPdb(file.name, text);
    };
    reader.readAsText(file);
  };

  // Candidates available to add to overlay dropdown (excluding already present structures)
  const addableCandidates = useMemo(() => {
    const existingRowKeys = new Set<string>();
    sceneEntries.forEach((e) => {
      if (e.row) existingRowKeys.add(`${e.row.CleanNo || e.row.No}_${e.row.Name}`);
    });
    return allCandidates.filter((r) => {
      if (r.baselineType === 'Parental_Murine' && parentalPdb) return false;
      const k = `${r.CleanNo || r.No}_${r.Name}`;
      return !existingRowKeys.has(k);
    });
  }, [allCandidates, sceneEntries, parentalPdb]);

  const handleAddSelectedCandidate = () => {
    if (!selectedAddCandidateKey || !onToggleOverlayCandidate) return;
    const found = addableCandidates.find(
      (r) => `${r.CleanNo || r.No}_${r.Name}` === selectedAddCandidateKey
    );
    if (!found) return;
    onToggleOverlayCandidate(found);
    setSelectedAddCandidateKey('');
  };

  const cdrFocusButtons = useMemo(() => {
    const list: Array<{
      chain: 'VH' | 'VL';
      interval: CdrInterval;
      label: string;
      hex: string;
      bgHex: string;
      textHex: string;
      borderHex: string;
    }> = [];
    cdrs.vh.forEach((interval) => {
      const tok = getCdrColorToken('VH', interval.name);
      list.push({
        chain: 'VH',
        interval,
        label: isVhh ? tok.vhhShortLabel : tok.shortLabel,
        hex: tok.hex,
        bgHex: tok.bgHex,
        textHex: tok.textHex,
        borderHex: tok.borderHex,
      });
    });
    if (!isVhh) {
      cdrs.vl.forEach((interval) => {
        const tok = getCdrColorToken('VL', interval.name);
        list.push({
          chain: 'VL',
          interval,
          label: tok.shortLabel,
          hex: tok.hex,
          bgHex: tok.bgHex,
          textHex: tok.textHex,
          borderHex: tok.borderHex,
        });
      });
    }
    return list;
  }, [cdrs, isVhh]);

  const cdrMetricCards = useMemo(() => {
    if (!candidate) return [];
    const vhCards = [
      { chain: 'VH' as const, cdrName: 'CDR1', label: isVhh ? 'VHH-CDR1' : 'VH-CDR1', allAtom: candidate.AF3_VH_CDR1_RMSD, ca: candidate.AF3_VH_CDR1_CA_RMSD },
      { chain: 'VH' as const, cdrName: 'CDR2', label: isVhh ? 'VHH-CDR2' : 'VH-CDR2', allAtom: candidate.AF3_VH_CDR2_RMSD, ca: candidate.AF3_VH_CDR2_CA_RMSD },
      { chain: 'VH' as const, cdrName: 'CDR3', label: isVhh ? 'VHH-CDR3' : 'VH-CDR3', allAtom: candidate.AF3_VH_CDR3_RMSD, ca: candidate.AF3_VH_CDR3_CA_RMSD },
    ];
    if (isVhh) return vhCards;
    return [
      ...vhCards,
      { chain: 'VL' as const, cdrName: 'CDR1', label: 'VL-CDR1', allAtom: candidate.AF3_VL_CDR1_RMSD, ca: candidate.AF3_VL_CDR1_CA_RMSD },
      { chain: 'VL' as const, cdrName: 'CDR2', label: 'VL-CDR2', allAtom: candidate.AF3_VL_CDR2_RMSD, ca: candidate.AF3_VL_CDR2_CA_RMSD },
      { chain: 'VL' as const, cdrName: 'CDR3', label: 'VL-CDR3', allAtom: candidate.AF3_VL_CDR3_RMSD, ca: candidate.AF3_VL_CDR3_CA_RMSD },
    ];
  }, [candidate, isVhh]);

  const visibleCount = sceneEntries.filter((e, idx) => e.pdb && getEntryVisual(e, idx).visible).length;

  return (
    <div className="space-y-4">
      {/* Top 3D Control & Scientific Toolbar */}
      <div className="tech-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold text-slate-950">
                3D Structural Superposition (Aligned to {effectiveReference?.label || '0001 Parental'})
              </h3>
              <InfoTooltip
                title="多结构 3D 叠合与自主链配色工作室"
                meaning="支持任意两个或多个抗体结构同时加载，以选定参考结构（默认 0001 Parental，可点击 Set Ref 切换为任意结构）的骨架区 (FR) Cα 为基准进行 Kabsch 刚体叠合。"
                method="可在下方“Superposed Structures & Chain Colors”面板中添加任意候选变体或上传本地 .pdb 文件，并为每个结构的每条链（VH / VL / 自定义链）单独设置颜色、透明度与显示样式（Ribbon / Tube）。切换至 Chain Colors 模式时，全链将严格按自定义链配色渲染。"
                recommended="叠加 3 个及以上结构对比时，建议切换至 Chain Colors 模式并为不同结构的 VH/VL 设定高对比配色，或将参考结构切换为 Tube 线管样式以减少视觉遮挡。"
              />
              <span className="text-xs font-mono text-slate-500">
                {sourceStage === 'stage3_af3_final_pdb' ? 'AF3 Final PDB' : sourceStage || 'PDB'} ·{' '}
                {isVhh ? 'VHH (Chain A)' : 'VHVL (Chain A+B)'} · {visibleCount}/{sceneEntries.length} visible
              </span>
            </div>
            <p className="text-xs font-mono text-slate-600 truncate max-w-2xl">
              {candidate ? `#${shortNo} · ${candidate.Name}` : 'Select a candidate to inspect AlphaFold3 3D structure'}
            </p>
          </div>

          {/* Primary Camera & Export Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsSpinning((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                isSpinning
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
              title="Toggle 360° turntable rotation"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSpinning ? 'animate-spin' : ''}`} />
              Spin
            </button>

            <button
              type="button"
              onClick={() => setDarkCanvas((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              title="Switch light / dark viewport background"
            >
              {darkCanvas ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {darkCanvas ? 'Light' : 'Dark'}
            </button>

            <button
              type="button"
              onClick={resetCamera}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              title="Reset camera zoom to full domain"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>

            <button
              type="button"
              onClick={downloadAlignedPdb}
              disabled={!primaryKabsch?.alignedCandidatePdb}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              title="Download Kabsch-aligned primary candidate PDB file"
            >
              <Download className="w-3.5 h-3.5" />
              Aligned PDB
            </button>

            <button
              type="button"
              onClick={exportSnapshot}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
              title="Export current 3D view as PNG image"
            >
              <Camera className="w-3.5 h-3.5" />
              PNG
            </button>
          </div>
        </div>

        {/* Row 2: Molecular Layer, Coloring Scheme & Chain Controls */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowOverlayManager((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                showOverlayManager
                  ? 'bg-blue-50 border-blue-300 text-blue-900'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
              title="Expand or collapse multi-structure overlay & per-chain color manager"
            >
              <Layers className="w-3.5 h-3.5" />
              Structures &amp; Chain Colors ({sceneEntries.length})
            </button>

            <button
              type="button"
              onClick={() => setShowAtomicMuts((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                showAtomicMuts
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
              title="Toggle heavy-atom CPK Ball-and-Stick sidechains for mutations & 0001 reference residues"
            >
              <Atom className="w-3.5 h-3.5" />
              Mut Atoms
            </button>

            <button
              type="button"
              onClick={() => setShowCdrSidechains((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                showCdrSidechains
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
              title="Display heavy-atom sidechains across CDR1–3 loops"
            >
              CDR Sticks
            </button>

            <button
              type="button"
              onClick={() => setShowContacts((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                showContacts
                  ? 'bg-violet-50 border-violet-300 text-violet-900'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
              title="Show neighboring framework/CDR contact residues within 4.5 Å of mutation sites"
            >
              <Focus className="w-3.5 h-3.5" />
              4.5 Å Pocket
            </button>

            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                showLabels
                  ? 'bg-blue-50 border-blue-300 text-blue-900'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
              title="Toggle residue labels showing Candidate and 0001 Parental amino acids"
            >
              <Tag className="w-3.5 h-3.5" />
              Labels
            </button>
          </div>

          {/* Right: Coloring Scheme & Chain Isolator */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-[11px]">
              {(
                [
                  { id: 'cdr', label: 'CDR Colors' },
                  { id: 'chains', label: 'Chain Colors' },
                  { id: 'plddt', label: 'AF3 pLDDT' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setColorScheme(m.id)}
                  className={`px-2.5 py-1 font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                    colorScheme === m.id
                      ? 'bg-white text-blue-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {!isVhh && (
              <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-[11px]">
                {(
                  [
                    { id: 'ALL', label: 'VH+VL' },
                    { id: 'A', label: 'VH' },
                    { id: 'B', label: 'VL' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setChainFilter(c.id)}
                    className={`px-2 py-1 font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                      chainFilter === c.id
                        ? 'bg-white text-blue-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Row 3: Multi-Structure Overlay & Custom Per-Chain Color Studio */}
        {showOverlayManager && (
          <div className="pt-3 border-t border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="w-3.5 h-3.5 text-blue-700" />
                <span className="text-xs font-bold text-slate-900">
                  Superposed Structures &amp; Per-Chain Colors
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  {colorScheme === 'chains'
                    ? 'Full-chain custom color mode active'
                    : colorScheme === 'cdr'
                      ? 'Primary CDRs use CDR palette · Click Chain Colors to color full chains'
                      : 'AF3 pLDDT confidence mode active'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {onToggleOverlayCandidate && addableCandidates.length > 0 && (
                  <div className="inline-flex items-center gap-1">
                    <select
                      value={selectedAddCandidateKey}
                      onChange={(e) => setSelectedAddCandidateKey(e.target.value)}
                      className="max-w-[210px] px-2 py-1 text-[11px] font-mono bg-slate-50 border border-slate-300 rounded-md text-slate-800 focus:outline-none focus:border-blue-500"
                      title="Select any additional structure to superpose onto the 3D scene"
                    >
                      <option value="">+ Add structure to overlay...</option>
                      {addableCandidates.slice(0, 120).map((r) => {
                        const k = `${r.CleanNo || r.No}_${r.Name}`;
                        const rmsd =
                          r.AF3_total_CDR_RMSD !== null ? ` (${r.AF3_total_CDR_RMSD.toFixed(2)} Å)` : '';
                        return (
                          <option key={k} value={k}>
                            {formatShortCandidateLabel(r)}
                            {rmsd}
                          </option>
                        );
                      })}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddSelectedCandidate}
                      disabled={!selectedAddCandidateKey}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" />
                      Add
                    </button>
                  </div>
                )}

                {onUploadLocalOverlayPdb && (
                  <>
                    <input
                      ref={localFileInputRef}
                      type="file"
                      accept=".pdb,.ent,text/plain"
                      onChange={handleLocalPdbFileSelect}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => localFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                      title="Upload any local .pdb file to superpose onto the current 3D view"
                    >
                      <Upload className="w-3 h-3" />
                      Upload .pdb
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={resetAllChainColors}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  title="Reset all chain colors to defaults"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Colors
                </button>

                {overlayStructures.length > 0 && onClearOverlays && (
                  <button
                    type="button"
                    onClick={onClearOverlays}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                    title="Remove all extra overlaid structures"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear Extras ({overlayStructures.length})
                  </button>
                )}
              </div>
            </div>

            {/* Per-Structure Compact Control Rows */}
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-slate-50/70">
              {sceneEntries.length === 0 ? (
                <div className="px-3 py-2.5 text-xs font-mono text-slate-500">
                  Waiting for PDB structures to load...
                </div>
              ) : (
                sceneEntries.map((entry, idx) => {
                  const cfg = getEntryVisual(entry, idx);
                  const isRef = effectiveReference?.id === entry.id;
                  const alignInfo = kabschById[entry.id];

                  return (
                    <div
                      key={entry.id}
                      className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2.5 transition-colors ${
                        cfg.visible ? 'bg-white' : 'bg-slate-50/80 opacity-65'
                      }`}
                    >
                      {/* Left: Visibility + Structure Name + Ref Anchor */}
                      <div className="flex items-center gap-2 min-w-[200px]">
                        <button
                          type="button"
                          onClick={() => updateEntryVisual(entry.id, { visible: !cfg.visible })}
                          className={`p-1 rounded-md border cursor-pointer transition-colors ${
                            cfg.visible
                              ? 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
                              : 'bg-white border-slate-300 text-slate-400 hover:text-slate-700'
                          }`}
                          title={cfg.visible ? `Hide ${entry.label}` : `Show ${entry.label}`}
                        >
                          {cfg.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="text-xs font-mono font-bold text-slate-900 truncate max-w-[165px]"
                              title={entry.subLabel || entry.label}
                            >
                              {entry.label}
                            </span>
                            {isRef ? (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-orange-700">
                                <Pin className="w-2.5 h-2.5" />
                                REF
                              </span>
                            ) : (
                              entry.pdb && (
                                <button
                                  type="button"
                                  onClick={() => setReferenceId(entry.id)}
                                  className="text-[10px] font-mono font-semibold text-slate-500 hover:text-blue-700 underline underline-offset-2 cursor-pointer whitespace-nowrap"
                                  title={`Align all other structures onto ${entry.label}`}
                                >
                                  Set Ref
                                </button>
                              )
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 tabular-nums">
                            {entry.loading ? (
                              <span className="inline-flex items-center gap-1 text-blue-600">
                                <Loader2 className="w-2.5 h-2.5 animate-spin" /> Loading PDB...
                              </span>
                            ) : entry.error ? (
                              <span className="text-rose-600">{entry.error}</span>
                            ) : isRef ? (
                              <span>Anchor coordinate frame</span>
                            ) : alignInfo ? (
                              <span>
                                FR {alignInfo.frameworkCaRmsd.toFixed(2)} Å
                                {alignInfo.cdrCaRmsd !== null &&
                                  ` · CDR Cα ${alignInfo.cdrCaRmsd.toFixed(2)} Å`}
                              </span>
                            ) : (
                              <span>—</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Middle: Independent Per-Chain Color Pickers */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {entry.chains.map((ch) => {
                          const chHex = cfg.chainColors[ch] || '#2563EB';
                          const isSwatchOpen =
                            openSwatchTarget?.entryId === entry.id && openSwatchTarget?.chain === ch;

                          return (
                            <div key={ch} className="relative inline-flex items-center">
                              <div className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-800">
                                <label
                                  className="relative inline-flex items-center cursor-pointer"
                                  title={`Pick custom color for ${entry.label} ${formatChainDisplay(ch, isVhh, entry.isLocalUpload)} (${chHex})`}
                                >
                                  <span
                                    className="w-4 h-4 rounded-xs border border-black/15 inline-block shrink-0"
                                    style={{ backgroundColor: chHex }}
                                  />
                                  <input
                                    type="color"
                                    value={chHex}
                                    onChange={(e) => {
                                      updateEntryVisual(entry.id, {
                                        chainColorPatch: { [ch]: e.target.value },
                                      });
                                      if (colorScheme === 'plddt') setColorScheme('chains');
                                    }}
                                    className="sr-only"
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenSwatchTarget(
                                      isSwatchOpen ? null : { entryId: entry.id, chain: ch }
                                    )
                                  }
                                  className="font-semibold text-slate-700 hover:text-blue-700 cursor-pointer whitespace-nowrap px-0.5"
                                  title="Quick color presets"
                                >
                                  {formatChainDisplay(ch, isVhh, entry.isLocalUpload)}
                                </button>
                              </div>

                              {isSwatchOpen && (
                                <div className="absolute left-0 top-full mt-1 z-30 p-2 rounded-lg bg-white border border-slate-300 shadow-lg w-[186px] space-y-1.5">
                                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-600">
                                    <span>{formatChainDisplay(ch, isVhh, entry.isLocalUpload)}</span>
                                    <button
                                      type="button"
                                      onClick={() => setOpenSwatchTarget(null)}
                                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-5 gap-1">
                                    {QUICK_CHAIN_SWATCHES.map((sw) => (
                                      <button
                                        key={sw}
                                        type="button"
                                        onClick={() => {
                                          updateEntryVisual(entry.id, {
                                            chainColorPatch: { [ch]: sw },
                                          });
                                          if (colorScheme === 'plddt') setColorScheme('chains');
                                          setOpenSwatchTarget(null);
                                        }}
                                        className={`w-6 h-6 rounded border cursor-pointer transition-transform hover:scale-110 ${
                                          chHex.toLowerCase() === sw.toLowerCase()
                                            ? 'ring-2 ring-blue-600 border-white'
                                            : 'border-black/15'
                                        }`}
                                        style={{ backgroundColor: sw }}
                                        title={sw}
                                      />
                                    ))}
                                  </div>
                                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-1.5">
                                    <span className="text-[10px] font-mono text-slate-500">Custom:</span>
                                    <input
                                      type="color"
                                      value={chHex}
                                      onChange={(e) => {
                                        updateEntryVisual(entry.id, {
                                          chainColorPatch: { [ch]: e.target.value },
                                        });
                                        if (colorScheme === 'plddt') setColorScheme('chains');
                                      }}
                                      className="w-7 h-5 p-0 border border-slate-300 rounded cursor-pointer"
                                    />
                                    <span className="text-[10px] font-mono text-slate-700 uppercase">
                                      {chHex}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Right: Opacity + Ribbon/Tube + Aligned Download + Remove */}
                      <div className="flex items-center gap-2">
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-600">
                          <input
                            type="range"
                            min={20}
                            max={100}
                            step={5}
                            value={Math.round(cfg.opacity * 100)}
                            onChange={(e) =>
                              updateEntryVisual(entry.id, {
                                opacity: Number(e.target.value) / 100,
                              })
                            }
                            className="w-16 accent-blue-600 cursor-pointer"
                            title={`Opacity for ${entry.label}`}
                          />
                          <span className="w-8 text-right tabular-nums">
                            {Math.round(cfg.opacity * 100)}%
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            updateEntryVisual(entry.id, {
                              style: cfg.style === 'cartoon' ? 'tube' : 'cartoon',
                            })
                          }
                          className="px-1.5 py-0.5 rounded bg-slate-50 border border-slate-300 text-[10px] font-mono font-semibold text-slate-700 hover:border-blue-400 cursor-pointer whitespace-nowrap"
                          title="Toggle Ribbon Cartoon vs C-alpha Tube"
                        >
                          {cfg.style === 'cartoon' ? 'Ribbon' : 'Tube'}
                        </button>

                        {entry.pdb && (
                          <button
                            type="button"
                            onClick={() => downloadAlignedEntryPdb(entry)}
                            className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:text-blue-700 hover:border-blue-300 cursor-pointer"
                            title={`Download Kabsch-aligned PDB for ${entry.label}`}
                          >
                            <Download className="w-3 h-3" />
                          </button>
                        )}

                        {entry.kind === 'overlay' && onRemoveOverlay && (
                          <button
                            type="button"
                            onClick={() => onRemoveOverlay(entry.id)}
                            className="p-1 rounded border border-slate-200 bg-white text-slate-500 hover:text-rose-700 hover:border-rose-300 hover:bg-rose-50 cursor-pointer"
                            title={`Remove ${entry.label} from 3D overlay`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Demo fallback notice */}
      {isApproximateDemo && demoNote && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50/90 border border-amber-200 text-xs text-amber-900">
          <strong className="font-semibold">Demo Reference PDB Proxy:</strong> {demoNote}
        </div>
      )}

      {/* Main WebGL Viewport + Legend + Focus Strip */}
      <div className="tech-card rounded-2xl overflow-hidden">
        {/* Live Kabsch Precision & Color Legend */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 text-[11px] font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {colorScheme === 'plddt' ? (
              <>
                <span className="font-semibold text-slate-700">AF3 pLDDT:</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#0053D6] inline-block" />≥90</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#0EA5E9] inline-block" />70–90</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#F59E0B] inline-block" />50–70</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#EA580C] inline-block" />&lt;50</span>
              </>
            ) : colorScheme === 'chains' ? (
              <>
                {sceneEntries.map((entry, idx) => {
                  const cfg = getEntryVisual(entry, idx);
                  if (!cfg.visible || !entry.pdb) return null;
                  return (
                    <span
                      key={entry.id}
                      className="inline-flex items-center gap-1.5 font-semibold text-slate-800"
                    >
                      <span>{entry.label}:</span>
                      {entry.chains.map((ch) => (
                        <span key={ch} className="inline-flex items-center gap-0.5 text-slate-600">
                          <span
                            className="w-2.5 h-2.5 rounded-xs inline-block border border-black/10"
                            style={{ backgroundColor: cfg.chainColors[ch] }}
                          />
                          {ch}
                        </span>
                      ))}
                    </span>
                  );
                })}
              </>
            ) : (
              <>
                {sceneEntries.map((entry, idx) => {
                  const cfg = getEntryVisual(entry, idx);
                  if (!cfg.visible || !entry.pdb) return null;
                  return (
                    <span key={entry.id} className="inline-flex items-center gap-1 text-slate-800 font-semibold">
                      {entry.chains.map((ch) => (
                        <span
                          key={ch}
                          className="w-2.5 h-2.5 rounded-xs inline-block border border-black/10"
                          style={{ backgroundColor: cfg.chainColors[ch] }}
                          title={`${entry.label} ${formatChainDisplay(ch, isVhh, entry.isLocalUpload)}`}
                        />
                      ))}
                      <span>{entry.label}</span>
                    </span>
                  );
                })}
                <span className="text-slate-300">|</span>
                {cdrFocusButtons.map((b) => (
                  <span key={b.label} className="inline-flex items-center gap-1 text-slate-800 font-semibold">
                    <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: b.hex }} />
                    {b.label}
                  </span>
                ))}
              </>
            )}
            <span className="text-slate-300">|</span>
            <span className="inline-flex items-center gap-1 text-slate-700" title="Ball-and-Stick CPK element colors">
              <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" />Var-C
              <span className="w-2 h-2 rounded-full bg-orange-600 inline-block ml-1" />0001-C
              <span className="w-2 h-2 rounded-full bg-blue-600 inline-block ml-1" />N
              <span className="w-2 h-2 rounded-full bg-red-500 inline-block ml-1" />O
              <span className="w-2 h-2 rounded-full bg-yellow-500 inline-block ml-1" />S
            </span>
          </div>

          {primaryKabsch && effectiveReference?.id !== 'primary' && !isSameAsParental && (
            <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
              <span className="text-slate-700">
                FR Cα RMSD: <strong className="text-blue-700">{primaryKabsch.frameworkCaRmsd.toFixed(3)} Å</strong>
              </span>
              {primaryKabsch.cdrCaRmsd !== null && (
                <span className="text-slate-700">
                  CDR Cα RMSD: <strong className="text-rose-700">{primaryKabsch.cdrCaRmsd.toFixed(3)} Å</strong>
                </span>
              )}
              <span className="text-slate-500">{primaryKabsch.matchedFrameworkAtoms} FR Cα</span>
              <InfoTooltip
                title="前端实时 Kabsch FR 叠合读数"
                meaning="基于骨架区 (FR) Cα 原子做刚体叠合后实时计算的 FR Cα RMSD 与 CDR Cα RMSD，用于验证 3D 空间对齐精度（主表中的权威全原子 AF3_total_CDR_RMSD 由后端 AF3 结构分析计算并展示在下方各 CDR 环卡片中）。"
              />
            </div>
          )}
        </div>

        {/* 3Dmol WebGL Canvas */}
        <div className="relative w-full h-[520px] bg-slate-50">
          <div ref={containerRef} className="w-full h-full cursor-crosshair" style={{ position: 'relative' }} />

          {loading && (
            <div className="absolute inset-0 bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-sm text-slate-700 z-10">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
              <span className="font-mono text-xs">Loading AF3 PDB structures...</span>
            </div>
          )}

          {!loading && error && (
            <div className="absolute inset-0 bg-white/90 flex flex-col items-center justify-center p-6 text-center z-10">
              <p className="text-sm font-semibold text-rose-700">AF3 PDB Unavailable</p>
              <p className="text-xs font-mono text-slate-600 mt-1 max-w-md">{error}</p>
            </div>
          )}

          {/* Live Atom Hover Readout HUD */}
          {!loading && !error && hoveredAtom && (
            <div
              className={`pointer-events-none absolute top-3 left-3 px-3 py-1.5 rounded-lg text-xs font-mono border shadow-sm z-10 ${
                darkCanvas
                  ? 'bg-slate-900/92 border-slate-700 text-slate-100'
                  : 'bg-white/95 border-slate-300 text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-bold">
                <span
                  className="w-2.5 h-2.5 rounded-xs inline-block"
                  style={{ backgroundColor: hoveredAtom.modelColor }}
                />
                {hoveredAtom.modelLabel}
              </span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span>
                Chain {hoveredAtom.chain} ({isVhh ? 'VHH' : hoveredAtom.chain === 'B' ? 'VL' : hoveredAtom.chain === 'A' ? 'VH' : hoveredAtom.chain})
              </span>
              <span className="mx-1.5 text-slate-400">·</span>
              <strong>
                {hoveredAtom.resn} {hoveredAtom.resi}
              </strong>
              <span className="mx-1.5 text-slate-400">·</span>
              <span>Atom {hoveredAtom.atom}</span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span className="text-cyan-700 font-semibold">{hoveredAtom.region}</span>
              {hoveredAtom.bFactor !== undefined && (
                <>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span>pLDDT {hoveredAtom.bFactor.toFixed(1)}</span>
                </>
              )}
            </div>
          )}

          {!loading && !error && (
            <div
              className={`pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 rounded-md text-[11px] font-mono border ${
                darkCanvas
                  ? 'bg-slate-900/85 border-slate-700 text-slate-300'
                  : 'bg-white/92 border-slate-200 text-slate-600'
              }`}
            >
              Drag: Rotate · Scroll: Zoom · Right-Drag: Pan · Hover Atom: Inspect
            </div>
          )}
        </div>

        {/* Bottom Camera Focus Strip: CDR Loops & Atomic Sites */}
        <div className="px-4 py-3 bg-white border-t border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 font-mono mr-1">
                CDR Loop Focus:
                <InfoTooltip
                  title="CDR 环快速聚焦镜头 (CDR Loop Focus)"
                  meaning="点击任一 CDR1–3 按钮可将 3D 视角平滑推近至对应抗原结合环及其 ±2 邻域残基；点击 Full Fv / Full VHH 复位全局视角。"
                />
              </span>
              <button
                type="button"
                onClick={resetCamera}
                className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md border cursor-pointer transition-colors ${
                  activeFocus === 'ALL'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {isVhh ? 'Full VHH' : 'Full Fv'}
              </button>
              {cdrFocusButtons.map((b) => {
                const isAct = activeFocus === b.label;
                return (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => focusCdrLoop(b.chain, b.interval)}
                    style={
                      isAct
                        ? { backgroundColor: b.hex, borderColor: b.hex, color: '#FFFFFF' }
                        : { backgroundColor: b.bgHex, borderColor: b.borderHex, color: b.textHex }
                    }
                    className="px-2.5 py-1 text-xs font-mono font-semibold rounded-md border cursor-pointer transition-all hover:opacity-90"
                    title={`Focus camera on ${b.label} (${b.interval.start}–${b.interval.end})`}
                  >
                    {b.label}
                    <span className="ml-1 opacity-75 text-[10px]">
                      {b.interval.start}–{b.interval.end}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="text-[11px] font-mono text-slate-500 truncate max-w-md">
              {sceneEntries.length} structure(s) loaded · Ref: {effectiveReference?.label || '—'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-emerald-800 font-mono mr-1">
              {isSameAsParental
                ? `0001 Framework Diff Sites (${displayedSites.length}):`
                : isHumanizedBaseline
                  ? `0001→0002 Humanization Sites (${displayedSites.length}):`
                  : `Back-Mutation Sites (${displayedSites.length}):`}
            </span>
            {displayedSites.length === 0 ? (
              <span className="text-xs text-slate-500 font-mono">No residue differences detected.</span>
            ) : (
              displayedSites.slice(0, 28).map((m) => {
                const displayLbl = isVhh ? m.fullLabel.replace(/^VH:/, 'VHH:') : m.fullLabel;
                const isAct = activeFocus === displayLbl;
                return (
                  <button
                    key={m.fullLabel}
                    type="button"
                    onClick={() => focusSite(m)}
                    className={`px-2 py-0.5 text-xs font-mono font-semibold rounded-md border cursor-pointer transition-colors ${
                      isAct
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : isSameAsParental
                          ? 'bg-orange-50 border-orange-300 text-orange-900 hover:bg-orange-100'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                    }`}
                    title={`Zoom to ${displayLbl} (0001: ${m.parentalAA || m.mutAA}, 0002: ${m.humAA}, Var: ${m.mutAA})`}
                  >
                    {displayLbl}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Per-CDR AF3 RMSD Cards */}
      {candidate && cdrMetricCards.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-800">
                Per-CDR Loop AF3 RMSD Breakdown (vs. 0001 Parental)
              </span>
              <InfoTooltip
                title="各 CDR 子环 AlphaFold3 结构偏差卡片 (All-Atom / Cα RMSD)"
                meaning="大号数字为全原子 RMSD（含侧链，单位 Å），右侧为骨架 Cα RMSD。色阶含义：≤0.50 Å 极优（翠绿）、0.51–1.00 Å 良好（蓝色）、1.01–1.50 Å 轻度偏移（琥珀）、>1.50 Å 显著偏移（玫红）。"
                recommended="重点检查 VH-CDR3（或 VHH-CDR3）：它是抗原结合最核心的环，点击任意卡片即可立即将 3D 相机聚焦至该环。"
              />
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Click any CDR card to focus 3D camera
            </span>
          </div>
          <div
            className={`grid gap-2.5 ${
              isVhh ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
            }`}
          >
            {cdrMetricCards.map((item) => {
              const tok = getCdrColorToken(item.chain, item.cdrName);
              const val = item.allAtom;
              const tone =
                val === null
                  ? 'text-slate-400'
                  : val <= 0.5
                    ? 'text-emerald-700'
                    : val <= 1.0
                      ? 'text-blue-700'
                      : val <= 1.5
                        ? 'text-amber-700'
                        : 'text-rose-700';
              const interval = (item.chain === 'VH' ? cdrs.vh : cdrs.vl).find(
                (c) => c.name.toUpperCase() === item.cdrName
              );
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => interval && focusCdrLoop(item.chain, interval)}
                  className="text-left bg-white border border-slate-200 hover:border-slate-400 rounded-xl px-3.5 py-2.5 flex flex-col justify-between transition-colors cursor-pointer"
                  title={interval ? `Click to focus ${item.label} (${interval.start}–${interval.end})` : item.label}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold" style={{ color: tok.textHex }}>
                      <span className="w-2 h-2 rounded-xs inline-block" style={{ backgroundColor: tok.hex }} />
                      {item.label}
                    </span>
                    {interval && (
                      <span className="text-[10px] font-mono text-slate-400">
                        {interval.start}–{interval.end}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                    <span className={`text-lg font-bold ${tone}`}>
                      {val !== null ? val.toFixed(2) : '—'}
                      <span className="text-[10px] font-normal text-slate-400 ml-0.5">Å</span>
                    </span>
                    <span className="text-[11px] text-slate-500">
                      AF3 Cα {item.ca !== null ? item.ca.toFixed(2) : '—'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Atomic Sidechain & 0001 Reference Comparison Table */}
      {displayedSites.length > 0 && (
        <div className="tech-card rounded-2xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h4 className="text-xs font-bold text-slate-900">
                {isSameAsParental
                  ? '0001 Parental Framework Difference Residues'
                  : 'Mutation & 0001 Parental Sidechain Comparison'}
              </h4>
              <InfoTooltip
                title="突变位点与 0001 母本原子侧链对照表"
                meaning="列出当前 3D 视图中渲染为球棍模型的每个氨基酸位点，对比 0001 鼠源母本、0002 原始人源化及候选变体的残基类型，并给出 Kabsch 叠合后的精确 Cα 空间位移 (Å)。"
                method="点击任意一行可自动将 3D 镜头平滑拉近至该残基对，便于检查侧链构象回复程度。"
              />
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Click any row to focus camera · {displayedSites.length} site(s)
            </span>
          </div>
          <div className="overflow-x-auto max-h-[210px] overflow-y-auto">
            <table className="w-full text-xs font-mono tabular-nums border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px]">
                <tr>
                  <th className="px-3 py-1.5 text-left font-sans">Site</th>
                  <th className="px-3 py-1.5 text-left font-sans">Region</th>
                  <th className="px-3 py-1.5 text-center font-sans text-orange-800">0001 Parental</th>
                  <th className="px-3 py-1.5 text-center font-sans text-slate-600">0002 Humanized</th>
                  <th className="px-3 py-1.5 text-center font-sans text-emerald-800">Candidate</th>
                  <th className="px-3 py-1.5 text-right font-sans">Cα Shift (Å)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedSites.map((m) => {
                  const displayLbl = isVhh ? m.fullLabel.replace(/^VH:/, 'VHH:') : m.fullLabel;
                  const shift = primaryKabsch?.perResidueCaShift?.[`${m.pdbChain}:${m.pos}`];
                  const region = classifyRegion(m.pdbChain, m.pos, cdrs, isVhh);
                  const isAct = activeFocus === displayLbl;
                  return (
                    <tr
                      key={m.fullLabel}
                      onClick={() => focusSite(m)}
                      className={`cursor-pointer transition-colors ${
                        isAct ? 'bg-emerald-50/80' : 'hover:bg-blue-50/40'
                      }`}
                    >
                      <td className="px-3 py-1.5 font-bold text-slate-900">{displayLbl}</td>
                      <td className="px-3 py-1.5 text-slate-600">{region}</td>
                      <td className="px-3 py-1.5 text-center font-bold text-orange-700">
                        {m.parentalAA || m.mutAA}
                      </td>
                      <td className="px-3 py-1.5 text-center text-slate-600">{m.humAA}</td>
                      <td className="px-3 py-1.5 text-center font-bold text-emerald-700">
                        {isSameAsParental ? m.parentalAA || m.mutAA : m.mutAA}
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-800">
                        {isSameAsParental
                          ? '0.000'
                          : shift !== undefined
                            ? shift.toFixed(3)
                            : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
