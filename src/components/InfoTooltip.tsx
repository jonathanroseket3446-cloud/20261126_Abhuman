import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Calculator, CheckCircle2, HelpCircle, Sparkles } from 'lucide-react';

export interface InfoTooltipProps {
  title: string;
  meaning?: string;
  method?: string;
  formula?: string;
  recommended?: string;
  example?: string;
  note?: string;
  /** Compact inline string shorthand when only a brief explanation is needed */
  content?: string;
  size?: number;
  className?: string;
}

export default function InfoTooltip({
  title,
  meaning,
  method,
  formula,
  recommended,
  example,
  note,
  content,
  size = 13,
  className = '',
}: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'top' | 'bottom' }>({
    top: 0,
    left: 0,
    placement: 'top',
  });
  const triggerRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const bodyText = meaning || content;

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tooltipWidth = 372;
    const margin = 14;

    let left = rect.left + rect.width / 2 - tooltipWidth / 2;
    if (left < margin) left = margin;
    if (left + tooltipWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - tooltipWidth - margin);
    }

    const spaceAbove = rect.top;
    const placement: 'top' | 'bottom' = spaceAbove > 270 ? 'top' : 'bottom';
    const top = placement === 'top' ? rect.top - 10 : rect.bottom + 10;

    setCoords({ top, left, placement });
  };

  const handleOpen = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    updatePosition();
    setOpen(true);
  };

  const handleClose = () => {
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 110);
  };

  useEffect(() => {
    if (!open) return;
    const onScroll = () => updatePosition();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  return (
    <span
      ref={triggerRef}
      onMouseEnter={handleOpen}
      onMouseLeave={handleClose}
      onFocus={handleOpen}
      onBlur={handleClose}
      tabIndex={0}
      aria-label={`帮助说明：${title}`}
      className={`inline-flex items-center justify-center text-slate-500 hover:text-blue-600 focus-visible:outline-none focus-visible:text-blue-600 transition-colors cursor-help align-middle ${className}`}
    >
      <HelpCircle style={{ width: size + 1, height: size + 1 }} />
      {open &&
        createPortal(
          <div
            onMouseEnter={handleOpen}
            onMouseLeave={handleClose}
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              width: '396px',
              transform: coords.placement === 'top' ? 'translateY(-100%)' : 'translateY(0)',
              zIndex: 9999,
            }}
            className="bg-white text-slate-900 border border-slate-200 rounded-xl shadow-[0_20px_48px_-12px_rgba(15,23,42,0.2)] p-4 space-y-3 text-left pointer-events-auto"
          >
            {/* Title */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
              <span className="text-[13.5px] font-bold text-slate-950 tracking-tight">{title}</span>
            </div>

            {/* 1. Core Definition */}
            {bodyText && (
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700">
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>参数说明</span>
                </div>
                <p className="text-[13px] text-slate-800 leading-relaxed whitespace-pre-line">
                  {bodyText}
                </p>
              </div>
            )}

            {/* 2. Method / Mechanism */}
            {method && (
              <div className="space-y-1 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1.5 text-xs font-bold text-teal-700">
                  <Calculator className="w-3.5 h-3.5 shrink-0" />
                  <span>底层机制与影响</span>
                </div>
                <p className="text-[13px] text-slate-700 leading-relaxed whitespace-pre-line">
                  {method}
                </p>
              </div>
            )}

            {/* 3. Recommended Values */}
            {recommended && (
              <div className="space-y-1 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>建议值与经验范围</span>
                </div>
                <p className="text-[13px] text-emerald-950 font-medium leading-relaxed whitespace-pre-line bg-emerald-50/90 px-3 py-2 rounded-lg border border-emerald-200">
                  {recommended}
                </p>
              </div>
            )}

            {/* 4. Formula / CLI Flag */}
            {formula && (
              <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-blue-900 break-words whitespace-pre-wrap leading-relaxed">
                <span className="text-slate-500 select-none">脚本参数：</span>
                {formula}
              </div>
            )}

            {/* 5. Example */}
            {example && (
              <div className="space-y-1 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>参考示例</span>
                </div>
                <p className="text-[13px] text-slate-800 leading-relaxed whitespace-pre-line bg-amber-50/75 px-3 py-2 rounded-lg border border-amber-200/80">
                  {example}
                </p>
              </div>
            )}

            {/* Footer Note */}
            {note && (
              <div className="pt-2 text-xs text-slate-600 border-t border-slate-100 leading-relaxed">
                ※ {note}
              </div>
            )}
          </div>,
          document.body
        )}
    </span>
  );
}
