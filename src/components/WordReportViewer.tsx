import React, { useState } from 'react';
import {
  BookOpen,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  RefreshCw,
  Table2,
  X,
} from 'lucide-react';
import { DocxRun, WordPreviewDocument } from '../types';

interface WordReportViewerProps {
  doc: WordPreviewDocument | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onDownloadDocx?: () => void;
  isDemoMode?: boolean;
  hasUnsavedCuration?: boolean;
}

function renderRuns(runs: DocxRun[]) {
  return runs.map((run, idx) => {
    const style: React.CSSProperties = {};
    if (run.color) style.color = run.color;
    if (run.bgColor) {
      style.backgroundColor = run.bgColor;
      style.padding = '0 2px';
      style.borderRadius = '2px';
    }
    return (
      <span
        key={idx}
        style={style}
        className={`${run.bold ? 'font-bold' : ''} ${run.italic ? 'italic' : ''} ${
          run.isMono ? 'font-mono text-[12px]' : ''
        }`}
      >
        {run.text}
      </span>
    );
  });
}

export default function WordReportViewer({
  doc,
  loading,
  error,
  onRefresh,
  onDownloadDocx,
  isDemoMode,
  hasUnsavedCuration,
}: WordReportViewerProps) {
  const [zoomImageSrc, setZoomImageSrc] = useState<string | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);

  const scrollToSection = (id: string) => {
    setActiveSectionId(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Deliverable Header Bar */}
      <div className="tech-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="w-4 h-4 text-blue-700" />
            <h3 className="text-[15px] font-bold text-slate-950">
              Word Report Live Preview (.docx)
            </h3>
            {doc && (
              <span className="text-xs font-mono text-slate-600">{doc.fileName}</span>
            )}
          </div>
          {doc && (
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-slate-600 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                {doc.stats.headings} Sections
              </span>
              <span className="inline-flex items-center gap-1">
                <Table2 className="w-3.5 h-3.5 text-slate-400" />
                {doc.stats.tables} Tables
              </span>
              <span className="inline-flex items-center gap-1">
                <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                {doc.stats.images} Figures
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Preview
          </button>

          {onDownloadDocx && (
            <button
              type="button"
              onClick={onDownloadDocx}
              className="tech-glow-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download .docx
            </button>
          )}
        </div>
      </div>

      {hasUnsavedCuration && (
        <div className="px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          {isDemoMode
            ? 'Demo Mode: You have curated rows in the Dreamteam table. Connect to your remote HPC cluster in Settings to run 18_generate_word_report.py and automatically refresh this Word document.'
            : 'You have unsaved Dreamteam curation changes. Click "Save & Regenerate Word (Script 18)" in the Decision Cockpit to rebuild this Word report.'}
        </div>
      )}

      {loading ? (
        <div className="tech-card rounded-2xl p-14 flex flex-col items-center justify-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          <span className="font-mono text-xs">Parsing Word OOXML tables, alignments, and embedded figures...</span>
        </div>
      ) : error ? (
        <div className="tech-card rounded-2xl p-12 text-center space-y-2">
          <p className="text-sm font-bold text-rose-700">Word report preview unavailable</p>
          <p className="text-xs font-mono text-slate-600 max-w-lg mx-auto">{error}</p>
        </div>
      ) : !doc ? (
        <div className="tech-card rounded-2xl p-12 text-center text-sm text-slate-600">
          No Word report loaded yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Sticky Outline Navigation */}
          {doc.outline.length > 0 && (
            <aside className="lg:col-span-3 lg:sticky lg:top-20 tech-card rounded-2xl p-4 space-y-2 max-h-[75vh] overflow-y-auto">
              <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500 pb-2 border-b border-slate-200">
                Document Outline
              </div>
              <nav className="space-y-1">
                {doc.outline.map((item) => {
                  const active = activeSectionId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => scrollToSection(item.id)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer truncate ${
                        item.level === 1
                          ? 'font-bold text-slate-900'
                          : item.level === 2
                            ? 'pl-4 font-medium text-slate-700'
                            : 'pl-6 text-slate-600'
                      } ${
                        active
                          ? 'bg-blue-50 text-blue-800 border border-blue-200'
                          : 'hover:bg-slate-100'
                      }`}
                      title={item.title}
                    >
                      {item.title}
                    </button>
                  );
                })}
              </nav>
            </aside>
          )}

          {/* Main Paper-Sheet Document Renderer */}
          <div
            className={`${
              doc.outline.length > 0 ? 'lg:col-span-9' : 'lg:col-span-12'
            } bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-4 overflow-hidden`}
          >
            {doc.blocks.map((block, idx) => {
              if (block.type === 'image') {
                return (
                  <div
                    key={idx}
                    className="my-4 border border-slate-200 rounded-xl p-3 bg-slate-50/70 flex flex-col items-center gap-2"
                  >
                    <div className="relative group max-w-full">
                      <img
                        src={block.src}
                        alt={block.alt}
                        className="max-h-[460px] w-auto object-contain rounded-lg bg-white border border-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => setZoomImageSrc(block.src)}
                        className="absolute top-2 right-2 p-1.5 rounded-lg bg-white/90 border border-slate-300 text-slate-700 hover:text-blue-700 shadow-xs opacity-90 group-hover:opacity-100 cursor-pointer"
                        title="Expand Figure"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">{block.alt}</span>
                  </div>
                );
              }

              if (block.type === 'table') {
                return (
                  <div
                    key={idx}
                    className="my-4 overflow-x-auto border border-slate-200 rounded-xl"
                  >
                    <table className="w-full border-collapse text-xs">
                      <tbody>
                        {block.rows.map((row, rIdx) => {
                          const isHeaderRow = rIdx === 0;
                          return (
                            <tr
                              key={rIdx}
                              className={
                                isHeaderRow
                                  ? 'bg-slate-100/90 border-b border-slate-300 font-semibold text-slate-900'
                                  : 'border-b border-slate-100 last:border-b-0 hover:bg-blue-50/30'
                              }
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  style={
                                    !isHeaderRow && cell.bgColor
                                      ? { backgroundColor: cell.bgColor }
                                      : undefined
                                  }
                                  className="px-3 py-2 border-r border-slate-200/70 last:border-r-0 align-top font-mono tabular-nums text-slate-800 whitespace-pre-wrap break-words"
                                >
                                  {cell.paragraphs.length === 0
                                    ? '—'
                                    : cell.paragraphs.map((p, pIdx) => (
                                        <div
                                          key={pIdx}
                                          className={
                                            p.align === 'center'
                                              ? 'text-center'
                                              : p.align === 'right'
                                                ? 'text-right'
                                                : 'text-left'
                                          }
                                        >
                                          {renderRuns(p.runs)}
                                        </div>
                                      ))}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              }

              // Paragraph block
              if (block.headingLevel === 1) {
                return (
                  <h1
                    key={idx}
                    id={block.id}
                    className="scroll-mt-24 text-xl font-extrabold text-slate-950 tracking-tight pt-2 pb-2 border-b border-slate-200"
                  >
                    {renderRuns(block.runs)}
                  </h1>
                );
              }
              if (block.headingLevel === 2) {
                return (
                  <h2
                    key={idx}
                    id={block.id}
                    className="scroll-mt-24 text-base font-bold text-blue-950 pt-4 pb-1 border-b border-slate-100"
                  >
                    {renderRuns(block.runs)}
                  </h2>
                );
              }
              if (block.headingLevel === 3) {
                return (
                  <h3
                    key={idx}
                    id={block.id}
                    className="scroll-mt-24 text-sm font-bold text-slate-900 pt-2"
                  >
                    {renderRuns(block.runs)}
                  </h3>
                );
              }

              if (block.isCodeLike) {
                return (
                  <div
                    key={idx}
                    className="overflow-x-auto bg-slate-50/90 border border-slate-200/80 rounded-lg px-3.5 py-2 font-mono text-[12px] leading-relaxed text-slate-900 whitespace-pre"
                  >
                    {renderRuns(block.runs)}
                  </div>
                );
              }

              return (
                <p
                  key={idx}
                  className={`text-[13.5px] leading-relaxed text-slate-800 whitespace-pre-wrap ${
                    block.align === 'center'
                      ? 'text-center'
                      : block.align === 'right'
                        ? 'text-right'
                        : 'text-left'
                  }`}
                >
                  {renderRuns(block.runs)}
                </p>
              );
            })}
          </div>
        </div>
      )}

      {/* Lightbox Modal for Embedded Figures */}
      {zoomImageSrc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-6"
          onClick={() => setZoomImageSrc(null)}
        >
          <div
            className="relative max-w-5xl max-h-[90vh] bg-white rounded-2xl p-4 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomImageSrc(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-md cursor-pointer hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={zoomImageSrc}
              alt="Expanded Report Figure"
              className="max-h-[82vh] max-w-full object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
}
