export const APP_NAME = 'AbHumanize Studio';
export const APP_VERSION = 'v2.0.0';
export const APP_BUILD_DATE = '2026-11-30';

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  items: Array<{
    type: 'Added' | 'Improved' | 'Fixed';
    text: string;
  }>;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: 'v2.0.0',
    date: '2026-11-30',
    title: 'Global Typography System, Unified Visual Architecture & Complete Scientific Reference Manual',
    items: [
      {
        type: 'Improved',
        text: 'Upgraded global bilingual typography with Plus Jakarta Sans + IBM Plex Sans + JetBrains Mono + Noto Sans SC unified CJK fallback across monospace tables, tooltips, charts, and alignment matrices, plus optical OpenType kerning and unified heading scale.',
      },
      {
        type: 'Improved',
        text: 'Rebuilt the Help Center into a comprehensive 9-section bilingual Scientific Reference Manual with live scroll-spy navigation, full workspace coverage (Settings, Pipeline, Monitor, Analytics, 3D, Word, Curation, FAQ & Troubleshooting), and an expanded searchable metrics & UI glossary.',
      },
      {
        type: 'Improved',
        text: 'Upgraded InfoTooltip with viewport-aware responsive clamping, scrollable overflow safety, Escape-to-dismiss, and consistent contextual annotations across Settings, Monitor, Pipeline, 3D Superposition, and Word Report controls.',
      },
      {
        type: 'Fixed',
        text: 'Harmonized action button typography, focus rings, cross-tab Help deep-links, and modal keyboard dismissal across all five studio workspaces.',
      },
    ],
  },
  {
    version: 'v1.5.0',
    date: '2026-11-29',
    title: 'Multi-Structure 3D Superposition, Per-Chain Custom Colors & Bastion-Safe Word Transport',
    items: [
      {
        type: 'Added',
        text: 'Upgraded 3D Structural Superposition to support arbitrary 2+ multi-structure overlays (+ Overlay toggle and local .pdb upload), dynamic Reference Anchor switching (Set Ref) with live per-structure Kabsch FR/CDR Cα RMSD, and independent per-chain custom color pickers (VH / VL / auto-detected chains).',
      },
      {
        type: 'Fixed',
        text: 'Resolved remote Word (.docx) preview infinite retry loop by guarding useEffect against active error states and adding explicit Retry controls.',
      },
      {
        type: 'Fixed',
        text: 'Replaced raw ssh.exec("cat") binary streaming with a JumpServer/bastion-safe transfer engine: exact stat byte verification, binary-clean SFTP with idle/total watchdogs, automatic fresh-session 256 KB chunked ASCII Base64 fallback, and ZIP EOCD integrity validation.',
      },
    ],
  },
  {
    version: 'v1.4.0',
    date: '2026-11-28',
    title: 'Frozen Baseline Table & Heatmap Panes, Full-Width Sequence Control & Unified Palette',
    items: [
      {
        type: 'Improved',
        text: 'Implemented frozen sticky headers and pinned 0001 Parental & 0002 Humanized baseline rows in both the Candidate Curated Table and Chart 7 Sub-CDR Loop Fidelity Heatmap with 100% opaque backdrops to eliminate scroll bleed-through.',
      },
      {
        type: 'Improved',
        text: 'Synchronized the 6-region CDR/FR scientific color standard across Pipeline Sequence Intake, 3D Superposition, 3-Track Sequence Drawer, Sub-CDR Heatmap, and Word Report.',
      },
      {
        type: 'Added',
        text: 'Added smooth single-line full-sequence width scaling in the Pipeline alignment viewer and polished 3-zone header architecture with bottom-right brand versioning.',
      },
    ],
  },
  {
    version: 'v1.3.0',
    date: '2026-11-27',
    title: 'Dual Real VHH/VHVL Demo Datasets, 7-Chart Analytics Calibration & 5-Level Word Viewer',
    items: [
      {
        type: 'Added',
        text: 'Bundled dual authentic Demo Datasets (VHH Nanobody & VHVL Dual-Chain Fab) with real CSV metrics, AlphaFold3 PDB structures, and OOXML Word (.docx) reports for instant zero-SSH exploration.',
      },
      {
        type: 'Improved',
        text: 'Expanded Analytics to 7 calibrated interactive charts (Pareto, Immunogenicity vs Structure, 6-Axis Radar, K Trade-Off, Developability, ProGen2 vs Clinical ADA, and Sub-CDR Loop Fidelity Heatmap) with Scope Sync (Table Top N vs Full Dataset) and K-count selectors.',
      },
      {
        type: 'Added',
        text: 'Built a client/server OOXML Word (.docx) Online Viewer featuring a 5-level interactive Outline sidebar, keyword highlighting, high-DPI figure inspection, embedded 3-track alignment matrices, and local .docx upload.',
      },
    ],
  },
  {
    version: 'v1.2.0',
    date: '2026-11-25',
    title: 'Luminous Clinical UI, Contextual Hover Help & Dedicated Documentation Workspace',
    items: [
      {
        type: 'Improved',
        text: 'Redesigned the entire interface on a clinical porcelain/slate bio-tech canvas with Plus Jakarta Sans + IBM Plex Sans + JetBrains Mono typography and cobalt-to-cyan action accents.',
      },
      {
        type: 'Added',
        text: 'Introduced Portal-rendered InfoTooltip hover help cards across Stage 1–5 parameters, CMC thresholds, Slurm telemetry, sequence tracks, and developability metrics.',
      },
      {
        type: 'Improved',
        text: 'Promoted Help & Changelog from a popup dialog into a full-page interactive Help workspace with sticky section navigation and CLI parameter matrix.',
      },
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-11-25',
    title: 'Domain-Track Sequence Alignment, Dreamteam Curation & Remote Word Regeneration',
    items: [
      {
        type: 'Improved',
        text: 'Upgraded sequence viewers with proportional FR/CDR domain architecture bars, 10-aa block grouping, Vernier & mutation tick rails, and a 3-track (Parental / Humanized / Candidate) alignment drawer.',
      },
      {
        type: 'Added',
        text: 'Added direct download, online row-level curation, and local CSV upload override for _top_dreamteam_report.csv with automatic .orig.csv backup and mandatory baseline protection.',
      },
      {
        type: 'Added',
        text: 'Added one-click remote execution of 18_generate_word_report.py to regenerate the Word deliverable from curated Dreamteam candidates while syncing the synthesis FASTA.',
      },
    ],
  },
  {
    version: 'v1.0.0',
    date: '2026-11-24',
    title: 'Initial Release — Antibody Humanization HPC Workbench',
    items: [
      {
        type: 'Added',
        text: 'Implemented on-demand ssh2 short-connection backend — zero remote daemon installation, invoking existing remote 01–18 scripts untouched.',
      },
      {
        type: 'Added',
        text: 'Built multi-file / folder / ZIP intake with automatic VHH vs VHVL detection, Mutation/*_mutation_sites.txt prefix pairing, interactive residue back-mutation locking, and 6-point preflight validation.',
      },
      {
        type: 'Added',
        text: 'Built strictly sequential batch dispatcher with priority ordering, 15s Slurm AF3MSA/AF3Fold & 5-stage checkpoint monitor, stage-level parameter rerun, streaming archive downloads, and interactive analytics dashboard.',
      },
      {
        type: 'Fixed',
        text: 'Aligned batch resume skip-check with _Humanization_Report.docx output filename to prevent redundant reruns of completed targets.',
      },
    ],
  },
];
