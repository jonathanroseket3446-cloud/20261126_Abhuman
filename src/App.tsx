import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Toaster, toast } from 'sonner';
import { AntibodyType, TargetPipelineParams, ToolchainSettings } from './types';
import {
  loadSavedPresets,
  loadSavedSettings,
  savePresets,
  saveSettings,
} from './utils/defaults';
import { APP_BUILD_DATE, APP_NAME, APP_VERSION } from './utils/version';
import PipelineSubmit from './components/PipelineSubmit';
import TasksMonitor from './components/TasksMonitor';
import ResultsDashboard from './components/ResultsDashboard';
import SettingsPanel from './components/SettingsPanel';
import HelpPage from './components/HelpPage';

type NavTab = 'submit' | 'tasks' | 'results' | 'settings' | 'help';
type HelpSectionId = 'quickstart' | 'cdr' | 'parameters' | 'curation' | 'changelog';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('submit');
  const [helpSection, setHelpSection] = useState<HelpSectionId>('quickstart');
  const [settings, setSettings] = useState<ToolchainSettings>(() => loadSavedSettings());
  const [presets, setPresets] = useState<{
    vhh: TargetPipelineParams;
    vhvl: TargetPipelineParams;
  }>(() => loadSavedPresets());

  const [sshConnected, setSshConnected] = useState(false);
  const [sshHostInfo, setSshHostInfo] = useState<string | null>(null);
  const [highlightBatchId, setHighlightBatchId] = useState<string | null>(null);
  const [remoteResultCtx, setRemoteResultCtx] = useState<{
    batchId: string;
    targetPrefix: string;
    antibodyType: AntibodyType | 'Unknown';
  } | null>(null);

  const checkSshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ssh/status');
      if (!res.ok) return;
      const data = await res.json();
      setSshConnected(Boolean(data.connected));
      setSshHostInfo(data.connected ? `${data.user}@${data.host}` : null);
    } catch {
      setSshConnected(false);
    }
  }, []);

  useEffect(() => {
    checkSshStatus();
  }, [checkSshStatus]);

  const handleUpdateSettings = (patch: Partial<ToolchainSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const handleUpdateVhhPreset = (nextVhh: TargetPipelineParams) => {
    setPresets((prev) => {
      savePresets(nextVhh, prev.vhvl);
      return { ...prev, vhh: nextVhh };
    });
  };

  const handleUpdateVhvlPreset = (nextVhvl: TargetPipelineParams) => {
    setPresets((prev) => {
      savePresets(prev.vhh, nextVhvl);
      return { ...prev, vhvl: nextVhvl };
    });
  };

  const handleConnect = async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/ssh/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sshHost: settings.sshHost,
          sshPort: settings.sshPort,
          sshUser: settings.sshUser,
          sshPass: settings.sshPass,
          scriptDir: settings.scriptDir,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'SSH connection failed');
      }

      setSshConnected(true);
      setSshHostInfo(`${settings.sshUser}@${data.hostname || settings.sshHost}`);
      const notes: string[] = [];
      if (data.scriptDirExists === false) notes.push('Remote 01–18 script directory not found (check SCRIPT_DIR)');
      if (data.slurmAvailable === false) notes.push('squeue command not detected on login node');

      if (notes.length > 0) {
        toast.warning(`Connected to ${data.hostname || settings.sshHost} with notices: ${notes.join('; ')}`);
      } else {
        toast.success(`Connected to ${data.hostname || settings.sshHost} (script library & Slurm verified).`);
      }
      return true;
    } catch (err: any) {
      setSshConnected(false);
      setSshHostInfo(null);
      toast.error(err.message || 'SSH connection failed.');
      return false;
    }
  };

  const handleDisconnect = async () => {
    try {
      await fetch('/api/ssh/disconnect', { method: 'POST' });
    } catch {
      // ignore
    }
    setSshConnected(false);
    setSshHostInfo(null);
    toast.success('Disconnected from HPC cluster.');
  };

  const openHelpSection = (section: HelpSectionId) => {
    setHelpSection(section);
    setActiveTab('help');
    window.setTimeout(() => {
      const el = document.getElementById(`help-section-${section}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 60);
  };

  const navItems: Array<{ key: NavTab; label: string }> = [
    { key: 'submit', label: 'Pipeline' },
    { key: 'tasks', label: 'Monitor' },
    { key: 'results', label: 'Analytics' },
    { key: 'settings', label: 'Settings' },
    { key: 'help', label: 'Help' },
  ];

  return (
    <div className="min-h-screen lab-grid-bg text-slate-900 flex flex-col">
      <Toaster position="top-right" richColors />

      {/* Strict 3-Zone Luminous Bio-Tech Top Bar */}
      <header className="sticky top-0 z-30 h-15 bg-white/88 backdrop-blur-xl border-b border-slate-200/85 shadow-[0_1px_16px_-6px_rgba(37,99,235,0.1)]">
        <div className="max-w-[1440px] mx-auto h-full px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark (Single clean element) */}
          <button
            type="button"
            onClick={() => setActiveTab('submit')}
            className="text-[17px] font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0 cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            AbHumanize{' '}
            <span className="bg-gradient-to-r from-blue-600 to-cyan-500 bg-clip-text text-transparent">
              Studio
            </span>
          </button>

          {/* Zone 2: Navigation (5 single-line items) */}
          <nav className="flex items-center gap-8 h-full">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    if (item.key === 'help') {
                      setHelpSection('quickstart');
                    }
                    setActiveTab(item.key);
                  }}
                  className={`relative h-full inline-flex items-center text-[14px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-blue-700' : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-gradient-to-r from-blue-600 to-cyan-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Cluster CTA */}
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`px-4 py-2 text-[13px] font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer font-mono ${
              sshConnected
                ? 'bg-emerald-50 border border-emerald-300 text-emerald-900 hover:bg-emerald-100/80 shadow-2xs'
                : 'tech-glow-btn text-white'
            }`}
          >
            {sshConnected ? `● ${sshHostInfo || 'Connected'}` : 'Connect Cluster'}
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          {activeTab === 'submit' && (
            <PipelineSubmit
              settings={settings}
              sshConnected={sshConnected}
              vhhPreset={presets.vhh}
              vhvlPreset={presets.vhvl}
              onUpdateVhhPreset={handleUpdateVhhPreset}
              onUpdateVhvlPreset={handleUpdateVhvlPreset}
              onSubmitted={(batchId) => {
                setHighlightBatchId(batchId);
                setActiveTab('tasks');
              }}
              onGoToSettings={() => setActiveTab('settings')}
            />
          )}

          {activeTab === 'tasks' && (
            <TasksMonitor
              settings={settings}
              sshConnected={sshConnected}
              vhhPreset={presets.vhh}
              vhvlPreset={presets.vhvl}
              highlightBatchId={highlightBatchId}
              onOpenResults={(ctx) => {
                setRemoteResultCtx(ctx);
                setActiveTab('results');
              }}
              onGoToSettings={() => setActiveTab('settings')}
            />
          )}

          {activeTab === 'results' && (
            <ResultsDashboard
              settings={settings}
              remoteContext={remoteResultCtx}
              onClearRemoteContext={() => setRemoteResultCtx(null)}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPanel
              settings={settings}
              sshConnected={sshConnected}
              sshHostInfo={sshHostInfo}
              onChange={handleUpdateSettings}
              onConnect={handleConnect}
              onDisconnect={handleDisconnect}
            />
          )}

          {activeTab === 'help' && (
            <HelpPage key={helpSection} initialSection={helpSection} />
          )}
        </motion.div>
      </main>

      {/* Quiet Version & Documentation Footer */}
      <footer className="border-t border-slate-200/85 bg-white/85 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 font-mono">
          <span>
            {APP_NAME} {APP_VERSION} · Build {APP_BUILD_DATE}
          </span>
          <div className="flex items-center gap-3 font-sans font-medium">
            <button
              type="button"
              onClick={() => openHelpSection('quickstart')}
              className="hover:text-blue-700 cursor-pointer transition-colors"
            >
              Documentation
            </button>
            <span className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => openHelpSection('cdr')}
              className="hover:text-blue-700 cursor-pointer transition-colors"
            >
              CDR Architecture
            </button>
            <span className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => openHelpSection('changelog')}
              className="hover:text-blue-700 cursor-pointer transition-colors"
            >
              Release Notes
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
