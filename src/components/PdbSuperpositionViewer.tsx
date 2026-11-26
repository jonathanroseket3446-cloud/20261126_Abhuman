import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Moon,
  RotateCcw,
  Sun,
  Tag,
} from 'lucide-react';
import { toast } from 'sonner';
import { BackMutationSite, CandidateRow } from '../types';
import { CdrInterval, KabschResult, superposeCandidateOntoParental } from '../utils/kabsch';
import InfoTooltip from './InfoTooltip';

interface PdbSuperpositionViewerProps {
  candidate: CandidateRow | null;
  parentalPdb: string | null;
  candidatePdb: string | null;
  parentalFile?: string;
  candidateFile?: string;
  sourceStage?: string;
  isApproximateDemo?: boolean;
  demoNote?: string;
  loading: boolean;
  error: string | null;
  cdrs: { vh: CdrInterval[]; vl: CdrInterval[] };
  mutations: BackMutationSite[];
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
  loading,
  error,
  cdrs,
  mutations,
}: PdbSuperpositionViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const threeDmolRef = useRef<any>(null);

  const [showParental, setShowParental] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showSurface, setShowSurface] = useState(false);
  const [darkCanvas, setDarkCanvas] = useState(false);
  const [activeFocus, setActiveFocus] = useState<string>('ALL');
  const [viewerReady, setViewerReady] = useState(false);

  const isSameAsParental = candidate?.baselineType === 'Parental_Murine';

  // Run Kabsch 3D rigid-body superposition anchored on conserved Framework C-alpha atoms
  const kabsch: KabschResult | null = useMemo(() => {
    if (!parentalPdb || !candidatePdb) return null;
    if (isSameAsParental) {
      return {
        alignedCandidatePdb: candidatePdb,
        frameworkCaRmsd: 0,
        allCaRmsd: 0,
        cdrCaRmsd: 0,
        matchedFrameworkAtoms: 0,
        perCdrCaRmsd: [],
      };
    }
    try {
      return superposeCandidateOntoParental(parentalPdb, candidatePdb, cdrs);
    } catch {
      return {
        alignedCandidatePdb: candidatePdb,
        frameworkCaRmsd: 0,
        allCaRmsd: 0,
        cdrCaRmsd: null,
        matchedFrameworkAtoms: 0,
        perCdrCaRmsd: [],
      };
    }
  }, [parentalPdb, candidatePdb, cdrs, isSameAsParental]);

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
          viewerRef.current.clear();
        } catch {
          // ignore
        }
        viewerRef.current = null;
      }
    };
  }, []);

  // Re-render WebGL molecular scene whenever PDB data, Kabsch alignment, or visual toggles change
  useEffect(() => {
    const viewer = viewerRef.current;
    const $3Dmol = threeDmolRef.current;
    if (!viewer || !$3Dmol || !viewerReady || !parentalPdb || !kabsch) return;

    try {
      viewer.clear();
      viewer.removeAllSurfaces();
      viewer.removeAllLabels();
      viewer.setBackgroundColor(darkCanvas ? '#0F172A' : '#F8FAFC');

      const cdrVhResi: number[] = [];
      cdrs.vh.forEach((c) => {
        for (let r = c.start; r <= c.end; r += 1) cdrVhResi.push(r);
      });
      const cdrVlResi: number[] = [];
      cdrs.vl.forEach((c) => {
        for (let r = c.start; r <= c.end; r += 1) cdrVlResi.push(r);
      });

      // Model 0: Parental Murine Template (semi-transparent ghost reference)
      const parentalModel = viewer.addModel(parentalPdb, 'pdb');
      if (showParental && !isSameAsParental) {
        parentalModel.setStyle(
          {},
          {
            cartoon: {
              color: darkCanvas ? '#94A3B8' : '#64748B',
              opacity: darkCanvas ? 0.42 : 0.36,
              thickness: 0.35,
            },
          }
        );
        if (cdrVhResi.length > 0) {
          parentalModel.setStyle(
            { chain: 'A', resi: cdrVhResi },
            { cartoon: { color: '#F97316', opacity: 0.65, thickness: 0.45 } }
          );
        }
        if (cdrVlResi.length > 0) {
          parentalModel.setStyle(
            { chain: 'B', resi: cdrVlResi },
            { cartoon: { color: '#FB923C', opacity: 0.65, thickness: 0.45 } }
          );
        }
      } else if (isSameAsParental) {
        parentalModel.setStyle(
          { chain: 'A' },
          { cartoon: { color: '#475569', thickness: 0.42 } }
        );
        parentalModel.setStyle(
          { chain: 'B' },
          { cartoon: { color: '#64748B', thickness: 0.42 } }
        );
        if (cdrVhResi.length > 0) {
          parentalModel.setStyle(
            { chain: 'A', resi: cdrVhResi },
            { cartoon: { color: '#E11D48', thickness: 0.52 } }
          );
        }
        if (cdrVlResi.length > 0) {
          parentalModel.setStyle(
            { chain: 'B', resi: cdrVlResi },
            { cartoon: { color: '#F43F5E', thickness: 0.52 } }
          );
        }
      } else {
        parentalModel.setStyle({}, {});
      }

      // Model 1: Superposed Candidate Variant
      let candidateModel = parentalModel;
      if (!isSameAsParental) {
        candidateModel = viewer.addModel(kabsch.alignedCandidatePdb, 'pdb');
        candidateModel.setStyle(
          { chain: 'A' },
          { cartoon: { color: darkCanvas ? '#3B82F6' : '#2563EB', thickness: 0.42 } }
        );
        candidateModel.setStyle(
          { chain: 'B' },
          { cartoon: { color: darkCanvas ? '#22D3EE' : '#0891B2', thickness: 0.42 } }
        );
        if (cdrVhResi.length > 0) {
          candidateModel.setStyle(
            { chain: 'A', resi: cdrVhResi },
            { cartoon: { color: '#E11D48', thickness: 0.54 } }
          );
        }
        if (cdrVlResi.length > 0) {
          candidateModel.setStyle(
            { chain: 'B', resi: cdrVlResi },
            { cartoon: { color: '#EC4899', thickness: 0.54 } }
          );
        }
      }

      // Highlight every Back-Mutation site with sidechain sticks + CA sphere + optional 3D labels
      for (const mut of mutations) {
        const sel = { chain: mut.pdbChain, resi: mut.pos };
        if (showParental && !isSameAsParental) {
          parentalModel.setStyle(
            sel,
            {
              stick: {
                radius: 0.14,
                color: '#F59E0B',
                opacity: 0.65,
              },
            },
            true
          );
        }
        candidateModel.setStyle(
          sel,
          {
            stick: {
              radius: 0.22,
              color: '#10B981',
            },
          },
          true
        );
        candidateModel.setStyle(
          { ...sel, atom: 'CA' },
          {
            sphere: {
              radius: 0.55,
              color: '#10B981',
            },
          },
          true
        );

        if (showLabels) {
          const atoms = candidateModel.selectedAtoms({ ...sel, atom: 'CA' });
          if (atoms && atoms.length > 0) {
            const a = atoms[0];
            viewer.addLabel(mut.fullLabel, {
              position: { x: a.x, y: a.y, z: a.z },
              font: 'JetBrains Mono, monospace',
              fontSize: 11,
              fontColor: darkCanvas ? '#ECFDF5' : '#064E3B',
              backgroundColor: darkCanvas ? 'rgba(6, 78, 59, 0.88)' : 'rgba(236, 253, 245, 0.94)',
              borderColor: '#10B981',
              borderThickness: 1,
              backgroundOpacity: 0.92,
              inFront: true,
              showBackground: true,
            });
          }
        }
      }

      if (showSurface) {
        viewer.addSurface(
          $3Dmol.SurfaceType.VDW,
          {
            opacity: darkCanvas ? 0.18 : 0.14,
            color: darkCanvas ? '#38BDF8' : '#2563EB',
          },
          { model: isSameAsParental ? 0 : 1 }
        );
      }

      viewer.zoomTo();
      viewer.render();
      setActiveFocus('ALL');
    } catch (e) {
      console.error('3Dmol render error:', e);
    }
  }, [
    viewerReady,
    parentalPdb,
    kabsch,
    cdrs,
    mutations,
    showParental,
    showLabels,
    showSurface,
    darkCanvas,
    isSameAsParental,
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
    setActiveFocus(mut.fullLabel);
    viewer.zoomTo({ chain: mut.pdbChain, resi: mut.pos }, 450, true);
    viewer.render();
  };

  const focusCdrH3 = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const h3 = cdrs.vh.find((c) => c.name === 'CDR3') || cdrs.vh[cdrs.vh.length - 1];
    if (!h3) return;
    const resis: number[] = [];
    for (let r = h3.start; r <= h3.end; r += 1) resis.push(r);
    setActiveFocus('CDR-H3');
    viewer.zoomTo({ chain: 'A', resi: resis }, 450, true);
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
      a.download = `${candidate?.CleanNo || 'antibody'}_3d_superposition.png`;
      a.click();
      toast.success('Exported 3D superposition PNG snapshot.');
    } catch {
      toast.error('Snapshot export failed.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top 3D Control & Telemetry Bar */}
      <div className="tech-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-bold text-slate-950">
              3D Framework-Anchored Superposition
            </h3>
            <InfoTooltip
              title="3D 结构叠合与回复突变空间定位 (Kabsch Alignment)"
              meaning="将选定的人源化候选分子与鼠源母本 (Parental Murine) 在三维空间中进行刚体叠合，直观检验回复突变对 CDR 环构象保真度的恢复效果。"
              method="算法自动排除 CDR1-3 区域，仅以保守骨架区 (Framework) Cα 原子做 Kabsch SVD 最小二乘最优对齐，因此 CDR 环区的细微位移与突变残基侧链取向会真实、无偏地暴露出来。"
              recommended="点击下方绿色突变位点按钮可直接将镜头平滑缩放至该突变残基微环境；橙色半透明骨架为母本 CDR，深红色为候选体 CDR，两者重合度越高代表亲和力保持风险越低。"
            />
            {sourceStage && (
              <span className="text-[11px] font-mono font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                {sourceStage}
              </span>
            )}
          </div>
          <p className="text-xs font-mono text-slate-600 truncate max-w-2xl">
            {candidate ? `Variant #${candidate.CleanNo} · ${candidate.Name}` : 'Select a candidate to inspect 3D structure'}
          </p>
        </div>

        {/* Interactive Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowParental((v) => !v)}
            disabled={isSameAsParental}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-40 ${
              showParental
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {showParental ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            Parental Ghost
          </button>

          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
              showLabels
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            Labels
          </button>

          <button
            type="button"
            onClick={() => setShowSurface((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
              showSurface
                ? 'bg-cyan-50 border-cyan-300 text-cyan-900'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Surface
          </button>

          <button
            type="button"
            onClick={focusCdrH3}
            disabled={cdrs.vh.length === 0}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-40 ${
              activeFocus === 'CDR-H3'
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            CDR-H3
          </button>

          <button
            type="button"
            onClick={() => setDarkCanvas((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            title="Toggle Light / Dark Molecular Viewport"
          >
            {darkCanvas ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {darkCanvas ? 'Lab Light' : 'Dark Lab'}
          </button>

          <button
            type="button"
            onClick={resetCamera}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <button
            type="button"
            onClick={exportSnapshot}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            PNG
          </button>
        </div>
      </div>

      {/* Demo fallback transparency notice */}
      {isApproximateDemo && demoNote && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50/90 border border-amber-200 text-xs text-amber-900 leading-relaxed">
          <strong className="font-semibold">Demo PDB Reference:</strong> {demoNote}
        </div>
      )}

      {/* Main WebGL Viewport + Mutation Inspector Bar */}
      <div className="tech-card rounded-2xl overflow-hidden">
        {/* Live Kabsch Precision Readout Strip */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-800">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" />
              Variant VH
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-800">
              <span className="w-2.5 h-2.5 rounded-xs bg-cyan-600 inline-block" />
              Variant VL
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-800">
              <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block" />
              Variant CDR1–3
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="w-2.5 h-2.5 rounded-xs bg-orange-400/80 inline-block" />
              Parental CDR Ghost
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-800 font-semibold">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
              Back-Mutations ({mutations.length})
            </span>
          </div>

          {kabsch && !isSameAsParental && (
            <div className="flex flex-wrap items-center gap-4 text-[12px]">
              <span className="text-slate-700">
                Framework Cα RMSD:{' '}
                <strong className="text-blue-700">{kabsch.frameworkCaRmsd.toFixed(3)} Å</strong>
              </span>
              {kabsch.cdrCaRmsd !== null && (
                <span className="text-slate-700">
                  CDR Cα RMSD:{' '}
                  <strong className="text-rose-700">{kabsch.cdrCaRmsd.toFixed(3)} Å</strong>
                </span>
              )}
              <span className="text-slate-500">
                Anchor: {kabsch.matchedFrameworkAtoms} FR Cα
              </span>
            </div>
          )}
        </div>

        {/* 3Dmol WebGL Canvas */}
        <div className="relative w-full h-[500px] bg-slate-50">
          <div
            ref={containerRef}
            className="w-full h-full cursor-crosshair"
            style={{ position: 'relative' }}
          />

          {loading && (
            <div className="absolute inset-0 bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-sm text-slate-700 z-10">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
              <span className="font-mono text-xs">Loading Parental &amp; Candidate PDB structures...</span>
            </div>
          )}

          {!loading && error && (
            <div className="absolute inset-0 bg-white/90 flex flex-col items-center justify-center p-6 text-center z-10">
              <p className="text-sm font-semibold text-rose-700">Unable to load PDB structure</p>
              <p className="text-xs font-mono text-slate-600 mt-1 max-w-md">{error}</p>
            </div>
          )}

          {/* Subtle Corner Coordinate & Interaction Hint */}
          {!loading && !error && (
            <div
              className={`pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 rounded-md text-[11px] font-mono border ${
                darkCanvas
                  ? 'bg-slate-900/80 border-slate-700 text-slate-300'
                  : 'bg-white/90 border-slate-200 text-slate-600'
              }`}
            >
              Left-drag: Rotate · Scroll: Zoom · Middle/Right-drag: Pan
            </div>
          )}
        </div>

        {/* Bottom Mutation Site Focus Strip */}
        <div className="px-4 py-3 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 uppercase tracking-wider font-mono">
              Mutation Focus:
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
              Full Fv
            </button>
            {mutations.length === 0 ? (
              <span className="text-xs text-slate-500 font-mono">
                No back-mutations relative to Humanized Original
              </span>
            ) : (
              mutations.map((m) => (
                <button
                  key={m.fullLabel}
                  type="button"
                  onClick={() => focusSite(m)}
                  className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md border cursor-pointer transition-colors ${
                    activeFocus === m.fullLabel
                      ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                  }`}
                >
                  {m.fullLabel}
                </button>
              ))
            )}
          </div>

          {(parentalFile || candidateFile) && (
            <div className="text-[11px] font-mono text-slate-500 truncate max-w-md">
              PDB: {candidateFile || '—'} vs {parentalFile || '—'}
            </div>
          )}
        </div>
      </div>

      {/* Per-CDR Live Structural Metrics Strip (from CSV Stage 3 AF3 or live Kabsch Cα) */}
      {candidate && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {(
            [
              { label: 'VH-CDR1', allAtom: candidate.AF3_VH_CDR1_RMSD, ca: candidate.AF3_VH_CDR1_CA_RMSD },
              { label: 'VH-CDR2', allAtom: candidate.AF3_VH_CDR2_RMSD, ca: candidate.AF3_VH_CDR2_CA_RMSD },
              { label: 'VH-CDR3', allAtom: candidate.AF3_VH_CDR3_RMSD, ca: candidate.AF3_VH_CDR3_CA_RMSD },
              { label: 'VL-CDR1', allAtom: candidate.AF3_VL_CDR1_RMSD, ca: candidate.AF3_VL_CDR1_CA_RMSD },
              { label: 'VL-CDR2', allAtom: candidate.AF3_VL_CDR2_RMSD, ca: candidate.AF3_VL_CDR2_CA_RMSD },
              { label: 'VL-CDR3', allAtom: candidate.AF3_VL_CDR3_RMSD, ca: candidate.AF3_VL_CDR3_CA_RMSD },
            ] as const
          ).map((item) => {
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
            return (
              <div
                key={item.label}
                className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-col justify-between"
              >
                <span className="text-[11px] font-mono font-semibold text-slate-500">{item.label}</span>
                <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                  <span className={`text-lg font-bold ${tone}`}>
                    {val !== null ? `${val.toFixed(2)}` : '—'}
                    <span className="text-[10px] font-normal text-slate-400 ml-0.5">Å</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Cα {item.ca !== null ? item.ca.toFixed(2) : '—'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
