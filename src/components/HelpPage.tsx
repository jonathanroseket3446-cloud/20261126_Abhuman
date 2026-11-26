import React, { useState } from 'react';
import {
  BookOpen,
  Cpu,
  Dna,
  FileText,
  History,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { APP_BUILD_DATE, APP_NAME, APP_VERSION, CHANGELOG } from '../utils/version';
import heroBannerImg from '../assets/images/antibody_glacier_ribbon_1795657453270.jpg';

const HERO_IMG = heroBannerImg;

type HelpSectionId = 'quickstart' | 'cdr' | 'parameters' | 'curation' | 'changelog';

interface HelpPageProps {
  initialSection?: HelpSectionId;
}

const SECTIONS: Array<{ id: HelpSectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'quickstart', label: '01. Pipeline Quickstart', icon: Layers },
  { id: 'cdr', label: '02. CDR & Vernier Detection', icon: Dna },
  { id: 'parameters', label: '03. 5-Stage Parameter Guide', icon: SlidersHorizontal },
  { id: 'curation', label: '04. Dreamteam & Word Regen', icon: FileText },
  { id: 'changelog', label: '05. Version History', icon: History },
];

export default function HelpPage({ initialSection = 'quickstart' }: HelpPageProps) {
  const [activeSection, setActiveSection] = useState<HelpSectionId>(initialSection);

  const scrollToSection = (id: HelpSectionId) => {
    setActiveSection(id);
    const el = document.getElementById(`help-section-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="space-y-8">
      {/* Luminous Glacier-Cobalt Documentation Banner */}
      <div className="tech-card tech-accent-bar relative rounded-2xl overflow-hidden bg-gradient-to-br from-white via-sky-50/45 to-blue-50/75 min-h-[188px] flex items-center">
        <img
          src={HERO_IMG}
          alt="Humanized antibody Fab and VHH variable domain ribbon rendering"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-right opacity-95 pointer-events-none select-none"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-white via-white/93 to-white/15 pointer-events-none" />
        <div className="relative z-10 px-8 py-8 max-w-2xl space-y-2.5">
          <div className="flex items-center gap-2 text-[13px] font-mono font-bold">
            <span className="bg-gradient-to-r from-blue-700 to-cyan-600 bg-clip-text text-transparent">
              {APP_NAME}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-blue-700">{APP_VERSION}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-600 font-medium">Build {APP_BUILD_DATE}</span>
          </div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold text-slate-950 tracking-tight text-balance">
            Documentation, Architecture &amp; Release Notes
          </h1>
          <p className="text-[14.5px] text-slate-700 leading-relaxed">
            Reference manual for VHH &amp; VHVL sequential humanization pipelines, CDR/Vernier parsing parity,
            AlphaFold3 Slurm checkpoints, and curated Word report regeneration.
          </p>
        </div>
      </div>

      {/* 2-Column Documentation Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Sticky Left Index */}
        <aside className="lg:col-span-3 lg:sticky lg:top-20 tech-card rounded-2xl p-3.5 space-y-1">
          <p className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">Contents</p>
          {SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => scrollToSection(sec.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-[13px] font-semibold rounded-lg text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-blue-50 to-cyan-50/60 text-blue-800 ring-1 ring-blue-200/80 shadow-2xs'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{sec.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Main Content Column */}
        <div className="lg:col-span-9 space-y-8">
          {/* 01. Quickstart */}
          <section
            id="help-section-quickstart"
            className="scroll-mt-20 tech-card rounded-2xl p-6 space-y-5"
          >
            <div className="border-b border-slate-200 pb-3.5">
              <h2 className="text-[17px] font-bold text-slate-950">
                01. End-to-End Pipeline Quickstart
              </h2>
              <p className="text-[13px] text-slate-600 mt-1">
                Zero remote daemon deployment — uses on-demand ssh2 connections and preserves your remote 01–18 script library untouched.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  step: 'Step 1 · Cluster Connection',
                  desc: 'Open Settings and enter your HPC login node SSH host, port, username, and password. Click Connect & Verify to validate access to SCRIPT_DIR and Slurm squeue.',
                },
                {
                  step: 'Step 2 · Batch Intake & Preflight',
                  desc: 'Drop multiple 5-line alignment .txt files, folders, or a .zip archive into Pipeline. VHH vs VHVL and Mutation/*_mutation_sites.txt are auto-paired. Click residues to lock mandatory back-mutations.',
                },
                {
                  step: 'Step 3 · Sequential HPC Execution',
                  desc: 'Reorder target priority in the queue and submit. batch_run_all.sh runs each target strictly sequentially with inter-target cooldown, isolating each target inside Targets/<prefix>/ with its own pipeline.env.',
                },
                {
                  step: 'Step 4 · Analytics & Word Delivery',
                  desc: 'Track 5-stage checkpoints and live AF3MSA/AF3Fold Slurm jobs every 15s in Monitor. Open Analytics to inspect _top_dreamteam_report.csv, trim candidates, and regenerate Word + FASTA deliverables.',
                },
              ].map((card) => (
                <div key={card.step} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <p className="text-[14px] font-bold text-slate-950">{card.step}</p>
                  <p className="text-[13.5px] text-slate-700 leading-relaxed">{card.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* 02. CDR & Vernier Detection */}
          <section
            id="help-section-cdr"
            className="scroll-mt-20 tech-card rounded-2xl p-6 space-y-5"
          >
            <div className="border-b border-slate-200 pb-3.5">
              <h2 className="text-[17px] font-bold text-slate-950">
                02. CDR &amp; Vernier Detection Architecture
              </h2>
              <p className="text-[13px] text-slate-600 mt-1">
                Exact algorithmic parity with 01_generate_combinations.py and 18_generate_word_report.py — no heuristic numbering drift.
              </p>
            </div>

            <div className="space-y-4 text-[13.5px] text-slate-700 leading-relaxed">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-bold text-slate-950 flex items-center gap-2">
                  <Dna className="w-4 h-4 text-rose-600" />
                  A. Submission Workbench (5-Line Alignment Input)
                </p>
                <p>
                  Mirrors <code className="font-mono font-semibold text-slate-900">01_generate_combinations.py</code> directly. Each VH or VL block consists of 5 lines: Header, Parental Sequence, Diff Line (<code className="font-mono">+</code> / <code className="font-mono">.</code>), Humanized Sequence, and Feature Line.
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    Contiguous <code className="font-mono font-bold text-rose-700">^</code> runs on Line 5 are extracted sequentially via <code className="font-mono">/\^+/g</code> as <strong className="text-slate-950">CDR1, CDR2, CDR3</strong>.
                  </li>
                  <li>
                    Every <code className="font-mono font-bold text-amber-700">°</code> marker on Line 5 identifies a <strong className="text-slate-950">Vernier zone</strong> structural support residue.
                  </li>
                  <li>
                    Key-area mutation modes (<code className="font-mono">both / dot / plus</code>) evaluate residues within Vernier positions or ±3 aa flanking any CDR or Vernier site.
                  </li>
                </ul>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-bold text-slate-950 flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-blue-600" />
                  B. Analytics 3-Track Sequence Viewer &amp; Word Deliverable
                </p>
                <p>
                  Mirrors <code className="font-mono font-semibold text-slate-900">18_generate_word_report.py</code> (<code className="font-mono">parse_report_for_indices()</code>). When inspecting a remote target in Analytics, the backend reads <code className="font-mono font-semibold text-slate-900">stage1_antibody_analysis_report_final.txt</code> and extracts exact Kabat CDR1–3 residue index bounds (<code className="font-mono">(CDR[123]) 氨基酸:</code>).
                </p>
                <p>
                  Color coding matches your Word report convention: <strong className="text-rose-700">Red Bold</strong> denotes CDR1–3 loops, and <strong className="text-emerald-700">Emerald Highlight</strong> denotes back-mutations relative to <code className="font-mono">Humanized_Original</code>.
                </p>
              </div>
            </div>
          </section>

          {/* 03. 5-Stage Parameter Reference */}
          <section
            id="help-section-parameters"
            className="scroll-mt-20 tech-card rounded-2xl p-6 space-y-5"
          >
            <div className="border-b border-slate-200 pb-3.5">
              <h2 className="text-[17px] font-bold text-slate-950">
                03. Five-Stage Pipeline &amp; Default Presets
              </h2>
              <p className="text-[13px] text-slate-600 mt-1">
                Every parameter in the Pipeline panel also includes an interactive hover tooltip detailing its CLI flag and tuning guidance.
              </p>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                    <th className="py-3 px-4">Stage</th>
                    <th className="py-3 px-4">Core Scripts</th>
                    <th className="py-3 px-4">VHH Default</th>
                    <th className="py-3 px-4">VHVL Default</th>
                    <th className="py-3 px-4">Checkpoint Anchor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-xs text-slate-800">
                  <tr>
                    <td className="py-3 px-4 font-sans font-bold text-slate-950">Stage 1 · Exploration</td>
                    <td className="py-3 px-4">01 / 02 / 03 / AF3</td>
                    <td className="py-3 px-4">k_point_explore, max_k=1, all</td>
                    <td className="py-3 px-4">k_point_explore, max_k=1, all</td>
                    <td className="py-3 px-4 text-slate-600">stage1_af3_structure_analysis.csv</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-sans font-bold text-slate-950">Stage 2 · MBE Pareto</td>
                    <td className="py-3 px-4">06 / 08b / AF3</td>
                    <td className="py-3 px-4">VH≤11, VL≤1, K=3–11</td>
                    <td className="py-3 px-4">VH≤7, VL≤7, K=1–12</td>
                    <td className="py-3 px-4 text-slate-600">stage2_af3_structure_analysis.csv</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-sans font-bold text-slate-950">Stage 3 · AF3 Polish</td>
                    <td className="py-3 px-4">08 / 09 / 12</td>
                    <td className="py-3 px-4">MSA=fresh, top_n=1000</td>
                    <td className="py-3 px-4">MSA=fresh, top_n=1000</td>
                    <td className="py-3 px-4 text-slate-600">stage3_af3_structure_analysis.csv</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-sans font-bold text-slate-950">Stage 4 · Clinical</td>
                    <td className="py-3 px-4">14 / 15 / BioPhi</td>
                    <td className="py-3 px-4">progen2-medium, workers=15</td>
                    <td className="py-3 px-4">progen2-medium, workers=15</td>
                    <td className="py-3 px-4 text-slate-600">stage4c_biophi_oasis.csv</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-sans font-bold text-slate-950">Stage 5 · Delivery</td>
                    <td className="py-3 px-4">16 / 17 / 18</td>
                    <td className="py-3 px-4">top_k=1000, σ=1.5</td>
                    <td className="py-3 px-4">top_k=1000, σ=1.5</td>
                    <td className="py-3 px-4 text-slate-600">*_Humanization_Report.docx</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 04. Dreamteam Curation & Word Regeneration */}
          <section
            id="help-section-curation"
            className="scroll-mt-20 tech-card rounded-2xl p-6 space-y-5"
          >
            <div className="border-b border-slate-200 pb-3.5">
              <h2 className="text-[17px] font-bold text-slate-950">
                04. Curating _top_dreamteam_report.csv &amp; Regenerating Word
              </h2>
              <p className="text-[13px] text-slate-600 mt-1">
                Trim wet-lab finalists directly in the browser or upload an Excel-edited CSV to regenerate the Word deliverable in seconds.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13.5px] text-slate-700 leading-relaxed">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-bold text-slate-950 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Baseline Protection &amp; Automatic Backup
                </p>
                <p>
                  <code className="font-mono font-semibold text-slate-900">Parental_Murine</code> and{' '}
                  <code className="font-mono font-semibold text-slate-900">Humanized_Original</code> baseline rows are locked automatically so <code className="font-mono">18_generate_word_report.py</code> always renders accurate three-way germline/parental alignments.
                </p>
                <p>
                  Before the first overwrite, the server preserves your untouched original CSV as{' '}
                  <code className="font-mono font-semibold text-slate-900">*_top_dreamteam_report.orig.csv</code> (restorable in one click).
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-bold text-slate-950 flex items-center gap-1.5">
                  <Cpu className="w-4 h-4 text-blue-600" />
                  Stage-Level Partial Rerun vs Direct Word Regen
                </p>
                <p>
                  • Use <strong className="text-slate-950">Analytics → Save Trimmed &amp; Regenerate Word</strong> when you only pruned rows from <code className="font-mono">_top_dreamteam_report.csv</code> (runs script 18 directly in ~5–15 seconds and optionally syncs synthesis FASTA).
                </p>
                <p>
                  • Use <strong className="text-slate-950">Monitor → Resume / Stage Rerun</strong> when you want to adjust Stage 2–5 algorithm parameters (such as <code className="font-mono">s5TopK</code> or <code className="font-mono">s3TopN</code>) while keeping upstream AlphaFold3 caches intact.
                </p>
              </div>
            </div>
          </section>

          {/* 05. Version History / Changelog */}
          <section
            id="help-section-changelog"
            className="scroll-mt-20 tech-card rounded-2xl p-6 space-y-5"
          >
            <div className="border-b border-slate-200 pb-3.5 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-[17px] font-bold text-slate-950">
                  05. Version History &amp; Release Notes
                </h2>
                <p className="text-[13px] text-slate-600 mt-1">
                  Chronological record of platform iterations and pipeline compatibility improvements.
                </p>
              </div>
              <span className="text-[13px] font-mono text-blue-700 font-bold">
                Current: {APP_VERSION}
              </span>
            </div>

            <div className="space-y-4">
              {CHANGELOG.map((release) => (
                <div
                  key={release.version}
                  className="border border-slate-200 rounded-xl overflow-hidden bg-white"
                >
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-[15px] font-bold font-mono text-blue-700">
                        {release.version}
                      </span>
                      <span className="text-[14px] font-bold text-slate-950">{release.title}</span>
                    </div>
                    <span className="text-xs font-mono text-slate-600 tabular-nums">
                      {release.date}
                    </span>
                  </div>
                  <ul className="p-4 space-y-2.5 text-[13.5px]">
                    {release.items.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                        <span
                          className={`font-mono text-xs font-bold shrink-0 mt-0.5 ${
                            item.type === 'Added'
                              ? 'text-blue-700'
                              : item.type === 'Improved'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                          }`}
                        >
                          [{item.type}]
                        </span>
                        <span className="text-slate-800">{item.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
