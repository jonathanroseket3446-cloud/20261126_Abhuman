import React, { useState } from 'react';
import { Loader2, Plug, RotateCcw, Server, Unplug } from 'lucide-react';
import { toast } from 'sonner';
import { ToolchainSettings } from '../types';
import { DEFAULT_TOOLCHAIN_SETTINGS } from '../utils/defaults';
import InfoTooltip from './InfoTooltip';

interface SettingsPanelProps {
  settings: ToolchainSettings;
  sshConnected: boolean;
  sshHostInfo: string | null;
  onChange: (patch: Partial<ToolchainSettings>) => void;
  onConnect: () => Promise<boolean>;
  onDisconnect: () => Promise<void>;
}

export default function SettingsPanel({
  settings,
  sshConnected,
  sshHostInfo,
  onChange,
  onConnect,
  onDisconnect,
}: SettingsPanelProps) {
  const [connecting, setConnecting] = useState(false);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    try {
      await onConnect();
    } finally {
      setConnecting(false);
    }
  };

  const handleResetPaths = () => {
    onChange({
      remoteBasePath: DEFAULT_TOOLCHAIN_SETTINGS.remoteBasePath,
      scriptDir: DEFAULT_TOOLCHAIN_SETTINGS.scriptDir,
      condaProfile: DEFAULT_TOOLCHAIN_SETTINGS.condaProfile,
      envAntibody: DEFAULT_TOOLCHAIN_SETTINGS.envAntibody,
      envProgen: DEFAULT_TOOLCHAIN_SETTINGS.envProgen,
      envAda: DEFAULT_TOOLCHAIN_SETTINGS.envAda,
      envBiophi: DEFAULT_TOOLCHAIN_SETTINGS.envBiophi,
      oasisDb: DEFAULT_TOOLCHAIN_SETTINGS.oasisDb,
      imgtDbDir: DEFAULT_TOOLCHAIN_SETTINGS.imgtDbDir,
      cpuPartition: DEFAULT_TOOLCHAIN_SETTINGS.cpuPartition,
      cooldownSeconds: DEFAULT_TOOLCHAIN_SETTINGS.cooldownSeconds,
    });
    toast.success('Remote HPC toolchain paths restored to defaults (SSH credentials kept).');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="tech-card tech-accent-bar rounded-2xl p-6">
        <p className="text-xs font-mono tracking-[0.14em] bg-gradient-to-r from-blue-700 to-cyan-600 bg-clip-text text-transparent font-bold">
          On-Demand SSH2 Transport · Zero Remote Daemon
        </p>
        <h1 className="text-2xl font-extrabold text-slate-950 tracking-tight mt-1">
          HPC Cluster Connection &amp; Toolchain Configuration
        </h1>
        <p className="text-sm text-slate-700 mt-1">
          Direct on-demand ssh2 short connections to your HPC login node — zero remote daemon deployment, invoking your existing 01–18 scripts untouched.
        </p>
      </div>

      {/* SSH Connection Section */}
      <form
        onSubmit={handleConnect}
        className="tech-card rounded-2xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200/85">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-blue-600" />
            <h2 className="text-[15px] font-bold text-slate-950">SSH Login Node</h2>
            <InfoTooltip
              title="按需短连接 SSH 策略 (与 TAP_IB 一致)"
              meaning="采用按需建立短连接（ssh2）的方式访问 HPC 登录节点，无需在远程服务器常驻守护进程，直接安全调用您已部署的 01–18 脚本。"
              method="SSH 密码仅暂存于后端 Node.js 内存中，绝不写入浏览器 localStorage；每次查询状态、上传或下载都会开启短会话并在结束后立即释放。"
              recommended="点击 Connect & Verify 会自动检测主机连通性、SCRIPT_DIR 路径是否存在以及 squeue 命令是否可用。"
            />
          </div>
          <div className="text-[13px] font-mono tabular-nums">
            {sshConnected ? (
              <span className="text-emerald-700 font-bold">
                ● Connected {sshHostInfo ? `· ${sshHostInfo}` : ''}
              </span>
            ) : (
              <span className="text-slate-600 font-medium">○ Disconnected</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <label className="block space-y-1.5 md:col-span-2">
            <span className="text-[13px] font-semibold text-slate-800">SSH Host</span>
            <input
              type="text"
              value={settings.sshHost}
              onChange={(e) => onChange({ sshHost: e.target.value })}
              placeholder="e.g. 10.0.0.100 or login.cluster.local"
              className="w-full px-3 py-2 text-sm font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-slate-800">Port</span>
            <input
              type="text"
              value={settings.sshPort}
              onChange={(e) => onChange({ sshPort: e.target.value })}
              placeholder="22"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-slate-800">Username</span>
            <input
              type="text"
              value={settings.sshUser}
              onChange={(e) => onChange({ sshUser: e.target.value })}
              placeholder="zengxin"
              className="w-full px-3 py-2 text-sm font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-slate-800">SSH Password</span>
            <input
              type="password"
              value={settings.sshPass}
              onChange={(e) => onChange({ sshPass: e.target.value })}
              placeholder="Held in memory only (never stored in localStorage)"
              className="w-full px-3 py-2 text-sm font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
          </label>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={connecting}
              className="tech-glow-btn inline-flex items-center gap-2 px-4 py-2 text-[13px] font-semibold text-white rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plug className="w-4 h-4" />}
              {sshConnected ? 'Re-Verify Connection' : 'Connect & Verify'}
            </button>

            {sshConnected && (
              <button
                type="button"
                onClick={onDisconnect}
                className="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Unplug className="w-4 h-4" />
                Disconnect
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Remote Toolchain & Directories */}
      <div className="tech-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-[15px] font-bold text-slate-950">
              Remote Storage &amp; Bioinformatics Toolchain Paths
            </h2>
            <p className="text-[13px] text-slate-600 mt-0.5">
              Injected automatically into each target sandbox&apos;s <code className="font-mono font-semibold text-slate-900">pipeline.env</code> upon submission.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetPaths}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default Paths
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-slate-800">Remote Workspace Base (remoteBasePath)</span>
              <InfoTooltip
                title="远程工作区根目录 (remoteBasePath)"
                meaning="HPC 共享存储上用于存放所有批次任务、输入序列及结果产物的父级目录。"
                method="每次提交都会在 <remoteBasePath>/jobs/<BatchID>/ 下创建独立工作空间，互不干扰。"
                recommended="请确保该路径位于计算节点和登录节点均可共同挂载读写的共享文件系统（如 /share/... 或 /lustre/...）。"
                example="/share/users/zengxin/workspace/humanization"
              />
            </div>
            <input
              type="text"
              value={settings.remoteBasePath}
              onChange={(e) => onChange({ remoteBasePath: e.target.value })}
              className="w-full px-3 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-slate-800">Remote 01–18 Scripts Dir (SCRIPT_DIR)</span>
              <InfoTooltip
                title="远程核心脚本库路径 (SCRIPT_DIR)"
                meaning="指向服务器上您已预置好的 01_generate_combinations.py 至 18_generate_word_report.py 及 sbatch 模板目录。"
                method="系统绝不修改您的原始 01–18 脚本，仅在各靶点目录动态注入 pipeline.env 后直接调用。"
                recommended="连接集群时会自动检测该目录是否存在，若提示缺失请核对服务器绝对路径。"
              />
            </div>
            <input
              type="text"
              value={settings.scriptDir}
              onChange={(e) => onChange({ scriptDir: e.target.value })}
              className="w-full px-3 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-slate-800">Conda Profile Script (conda.sh)</span>
            <input
              type="text"
              value={settings.condaProfile}
              onChange={(e) => onChange({ condaProfile: e.target.value })}
              className="w-full px-3 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-slate-800">BioPhi OASIS Database (OASIS_DB)</span>
            <input
              type="text"
              value={settings.oasisDb}
              onChange={(e) => onChange({ oasisDb: e.target.value })}
              className="w-full px-3 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-slate-800">IMGT Germline Directory (IMGT_DB_DIR)</span>
            <input
              type="text"
              value={settings.imgtDbDir}
              onChange={(e) => onChange({ imgtDbDir: e.target.value })}
              className="w-full px-3 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-slate-800">Slurm CPU Partition</span>
                <InfoTooltip
                  title="Slurm CPU 计算分区 (CPU_PARTITION)"
                  meaning="指定 Stage 1 双基线 CPU MSA 作业提交到哪个 Slurm CPU 分区。"
                  recommended="填写您集群上可用的 CPU 队列名（常见如 cpu、compute、normal 等，可用 sinfo 查看）。"
                  formula="sbatch -p <cpuPartition>"
                />
              </div>
              <input
                type="text"
                value={settings.cpuPartition}
                onChange={(e) => onChange({ cpuPartition: e.target.value })}
                className="w-full px-3 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-slate-800">Cooldown (sec)</span>
                <InfoTooltip
                  title="顺序批间冷却时间 (Cooldown)"
                  meaning="在严格顺序执行模式中，上一个靶点全部完成后等待多少秒再启动下一个靶点。"
                  method="留出缓冲窗口让 NFS 磁盘缓存与 Slurm 调度状态彻底刷新，防止大文件刚落盘即触发下一任务引发拥堵。"
                  recommended="建议值：15–30 秒（默认 15 秒）；若仅做快速小测试可设为 5 秒。"
                />
              </div>
              <input
                type="number"
                min={0}
                max={600}
                value={settings.cooldownSeconds}
                onChange={(e) => onChange({ cooldownSeconds: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full px-3 py-2 text-[13px] font-mono tabular-nums text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </label>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200">
          <p className="text-[13px] font-bold text-slate-900 mb-3">Conda Environments</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Core Pipeline (ENV_ANTIBODY)</span>
              <input
                type="text"
                value={settings.envAntibody}
                onChange={(e) => onChange({ envAntibody: e.target.value })}
                className="w-full px-2.5 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">ProGen2 (ENV_PROGEN)</span>
              <input
                type="text"
                value={settings.envProgen}
                onChange={(e) => onChange({ envProgen: e.target.value })}
                className="w-full px-2.5 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">NetMHCIIpan (ENV_ADA)</span>
              <input
                type="text"
                value={settings.envAda}
                onChange={(e) => onChange({ envAda: e.target.value })}
                className="w-full px-2.5 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">BioPhi OASIS (ENV_BIOPHI)</span>
              <input
                type="text"
                value={settings.envBiophi}
                onChange={(e) => onChange({ envBiophi: e.target.value })}
                className="w-full px-2.5 py-2 text-[13px] font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
