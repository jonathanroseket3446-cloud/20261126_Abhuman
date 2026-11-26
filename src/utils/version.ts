export const APP_NAME = 'AbHumanize Studio';
export const APP_VERSION = 'v1.2.0';
export const APP_BUILD_DATE = '2026-11-25';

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
    version: 'v1.2.0',
    date: '2026-11-25',
    title: 'English Flagship UI, Contextual Hover Help & Dedicated Documentation Page',
    items: [
      {
        type: 'Improved',
        text: 'Redesigned the entire interface in clean scientific English with Plus Jakarta Sans + IBM Plex Sans + JetBrains Mono typography, subtle precision dot-grid canvas, and an obsidian structural antibody hero banner.',
      },
      {
        type: 'Added',
        text: 'Introduced Portal-rendered InfoTooltip hover help cards (modeled after TAP_IB) across all Stage 1–5 parameters, CMC thresholds, Slurm telemetry, sequence tracks, and developability metrics.',
      },
      {
        type: 'Improved',
        text: 'Promoted Help & Changelog from a popup dialog into a full-page interactive Help workspace with sticky section navigation, CDR detection architecture reference, CLI parameter matrix, and release history.',
      },
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-11-25',
    title: 'Domain-Track Sequence Alignment, Dreamteam Curation & Word Regeneration',
    items: [
      {
        type: 'Improved',
        text: 'Upgraded sequence viewers with proportional FR/CDR domain architecture bars, 10-aa block grouping, Vernier & mutation tick rails, and a 3-track (Parental / Humanized / Candidate) alignment drawer.',
      },
      {
        type: 'Added',
        text: 'Added direct download, online row-level curation, and local CSV upload override for _top_dreamteam_report.csv with automatic .orig.csv backup and baseline protection.',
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
        text: 'Implemented on-demand ssh2 short-connection backend matching TAP_IB architecture — zero remote daemon installation, invoking existing remote 01–18 scripts untouched.',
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
