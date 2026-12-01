import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Box,
  CheckCircle2,
  Compass,
  Cpu,
  Dna,
  FileText,
  HelpCircle,
  History,
  Layers,
  Lock,
  Palette,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { APP_BUILD_DATE, APP_NAME, APP_VERSION, CHANGELOG } from '../utils/version';
import { CDR_COLOR_MAP, FR_COLOR_MAP } from '../utils/cdrColors';

export type HelpSectionId =
  | 'quickstart'
  | 'settings'
  | 'cdr'
  | 'parameters'
  | 'analytics'
  | 'visualizers'
  | 'curation'
  | 'faq'
  | 'changelog';

interface HelpPageProps {
  initialSection?: HelpSectionId | null;
}

interface MetricDocItem {
  category:
    | 'Structure & CDR'
    | 'Humanization & Germline'
    | 'Immunogenicity & Naturalness'
    | 'Developability & CMC'
    | '3D, Sequence & Word'
    | 'UI Buttons & Filters';
  uiLabel: string;
  csvCol: string;
  direction: string;
  meaning: string;
  usage: string;
}

const METRICS_DICTIONARY: MetricDocItem[] = [
  // Structure & CDR
  {
    category: 'Structure & CDR',
    uiLabel: 'Composite Score / Pareto Score',
    csvCol: 'Score / Composite_Score',
    direction: '越高越好 (↑)',
    meaning:
      'Stage 5 终选综合排序分（Pareto Score），耦合结构保真度、人源化程度、免疫原性安全边际、理化成药性与高斯 K 惩罚项。',
    usage: '综合梯队排序主标尺；在帕累托前沿图中位于高人源化与低 RMSD 交界处的候选通常得分领先。',
  },
  {
    category: 'Structure & CDR',
    uiLabel: 'AF3 CDR RMSD (Å) / Stage 3 CDR RMSD',
    csvCol: 'Stage3_CDR_RMSD / AF3_CDR_RMSD',
    direction: '越低越好 (↓)',
    meaning:
      '经 AlphaFold3 精修折叠后，将候选与 0001 母本按框架区 FR Cα 刚体 Kabsch 叠合后，量测到的全部 CDR 环（VHH: H1–H3；VHVL: H1–H3 + L1–L3）主链 Cα 均方根偏差。',
    usage: '亲和力保持的第一结构底线：通常 ≤ 1.0 Å 为极佳，1.0–1.5 Å 为可接受安全区，> 1.8 Å 需重点核查 H3/L3 局部偏移。',
  },
  {
    category: 'Structure & CDR',
    uiLabel: 'Stage 2 MBE Pred RMSD (Å)',
    csvCol: 'Stage2_Pred_RMSD',
    direction: '越低越好 (↓)',
    meaning:
      'Stage 2 多体展开（Multi-Body Expansion）代理模型基于 Stage 1 单/双点能量加和与上位性预测的虚拟 CDR RMSD。',
    usage: '用于和 Stage 3 实测 AF3 CDR RMSD 交叉校验；若两者高度吻合说明该体系突变加和性良好。',
  },
  {
    category: 'Structure & CDR',
    uiLabel: 'AF3 Confidence / pLDDT',
    csvCol: 'Stage3_AF3_Score / Ranking_Score / pLDDT',
    direction: '越高越好 (↑)',
    meaning:
      'AlphaFold3 模型结构置信度（Ranking Score 0–1 或局部残基 pLDDT 0–100）。双链抗体中隐含 VH–VL 界面 ipTM 稳定度。',
    usage: '建议 ≥ 0.85（局部 CDR pLDDT ≥ 80）；若某候选 RMSD 低但置信度骤降，需在 3D 面板切换 AF3 pLDDT 着色复核。',
  },
  {
    category: 'Structure & CDR',
    uiLabel: 'CDR-H1 / H2 / H3 & L1 / L2 / L3 RMSD (Å)',
    csvCol: 'RMSD_CDR_H1..H3, RMSD_CDR_L1..L3',
    direction: '越低越好 (↓)',
    meaning:
      '单个互补决定区环的局部 Cα 偏差。CDR-H3 处于抗原结合口袋核心，是决定亲和力的最敏感环路。',
    usage: '在 Chart 7（Sub-CDR Loop Fidelity Heatmap）中逐行横向扫描，优先淘汰 H3 > 1.5 Å 的高风险分子。',
  },
  {
    category: 'Structure & CDR',
    uiLabel: 'VH–VL Angle Δ (°) / DockQ (仅 VHVL)',
    csvCol: 'VH_VL_Angle_Diff / DockQ',
    direction: 'Angle Δ ↓ | DockQ ↑',
    meaning:
      '双链 Fab 抗体专属指标：衡量人源化后重链与轻链相对取向角偏移（°）及界面封装质量（DockQ 0–1）。VHH 单域抗体自动隐藏。',
    usage: '建议 Angle Δ < 3.0°、DockQ > 0.85，防止因界面扭转导致抗原结合口袋错位。',
  },
  // Humanization & Germline
  {
    category: 'Humanization & Germline',
    uiLabel: 'Total / Heavy / Light Germline Identity (%)',
    csvCol: 'Total_Germline_Id(%) / Heavy_Germline_Id(%) / Light_Germline_Id(%)',
    direction: '越高越好 (↑)',
    meaning:
      '基于 IMGT 人类种系基因库（IGHV/IGKV/IGLV）计算的框架区序列一致性百分比。',
    usage: '临床抗体人源化核心验收指标之一，一般期望框架区一致性 ≥ 85%（VHH 视骆驼科 Hallmark 位点要求可适当放宽至 78–84%）。',
  },
  {
    category: 'Humanization & Germline',
    uiLabel: 'BioPhi OASis Identity & Percentile',
    csvCol: 'OASis_Identity / OASis_Percentile',
    direction: '越高越好 (↑)',
    meaning:
      '基于 Observed Antibody Space 人类天然抗体 9-mer 肽段覆盖率计算的“人类自然度”得分及其在临床获批抗体库中的百分位排名。',
    usage: 'OASis Identity 越高表示非人源 9-mer 片段越少；与 Germline Identity 互补，能捕捉跨框架-CDR 边界的潜在非人源表位。',
  },
  {
    category: 'Humanization & Germline',
    uiLabel: 'Total Mutations (K) / VH & VL Back-Mutations',
    csvCol: 'Total_Muts / VH_Muts / VL_Muts',
    direction: '贴近 Sweet Spot K',
    meaning:
      '相对 0002 全人源化模板保留的母本回复突变位点总数（K）。K 越小人源化程度越高，K 越大越偏向保守维持母本结构。',
    usage: '在 Chart 4（K Trade-Off）中观察拐点，通常在 2–6 个回复突变区间即可达到极佳的“高人源化 + 低 RMSD”甜点。',
  },
  // Immunogenicity & Naturalness
  {
    category: 'Immunogenicity & Naturalness',
    uiLabel: 'Predicted ADA Rate (%)',
    csvCol: 'Predicted_ADA_Rate(%)',
    direction: '越低越好 (↓)',
    meaning:
      '结合 NetMHCIIpan 4.x MHC-II HLA-DRB1 结合肽段密度拟合出的临床抗药抗体（Anti-Drug Antibody）风险预测百分比。',
    usage: '建议优先选择 < 10–15% 的候选；注意对比 0001 母本与 0002 人源化基线的下降幅度。',
  },
  {
    category: 'Immunogenicity & Naturalness',
    uiLabel: 'Global DRB1 Score / T-Cell Epitope Load',
    csvCol: 'Global_DRB1_Score',
    direction: '越低越好 (↓)',
    meaning:
      '覆盖高人群频率 HLA-DRB1 等位基因的强/中结合 T 细胞表位综合负荷分。',
    usage: '用于 Chart 2（Immunogenicity vs Structural Risk）与 ADA Rate 联合排雷。',
  },
  {
    category: 'Immunogenicity & Naturalness',
    uiLabel: 'ProGen2 Perplexity (VH / VL / Avg)',
    csvCol: 'ProGen2_PPL_VH / ProGen2_PPL_VL / ProGen2_PPL_Avg',
    direction: '越低越好 (↓)',
    meaning:
      '大型蛋白质语言模型 ProGen2 评估的序列困惑度（Perplexity）。数值越低代表氨基酸局部组合越符合天然进化规律、表达与折叠稳定性越高。',
    usage: '在 Chart 6（ProGen2 vs Clinical ADA）中寻找左下角（低困惑度 + 低 ADA）双优候选。',
  },
  // Developability & CMC
  {
    category: 'Developability & CMC',
    uiLabel: 'SAP Hydrophobicity / Aggregation Risk',
    csvCol: 'SAP_Score / Hydrophobicity_Patch',
    direction: '越低越好 (↓)',
    meaning:
      '空间聚集倾向（Spatial Aggregation Propensity）或表面疏水斑块得分，反映抗体在高浓度制剂下发生聚集、沉淀或粘度升高的风险。',
    usage: '若回复突变引入了暴露在表面的大体积疏水侧链（F/W/Y/I/L），SAP 会显著上升，应优先剔除。',
  },
  {
    category: 'Developability & CMC',
    uiLabel: 'pI (Isoelectric Point) & Net Charge (pH 7.4)',
    csvCol: 'pI / Net_Charge_pH7.4',
    direction: '临床缓冲窗 (pI 7.0–9.0)',
    meaning:
      '分子等电点与生理 pH 7.4 净电荷。极低或极高 pI 可能影响蛋白 A 纯化、血浆半衰期或制剂溶解度。',
    usage: '多数单抗/纳米抗体理想 pI 位于 7.2–9.0 区间，Chart 5（Developability）自动以参考区间高亮显示。',
  },
  {
    category: 'Developability & CMC',
    uiLabel: 'PTM & Chemical Liability Count',
    csvCol: 'PTM_Count / Liability_Sites',
    direction: '越少越好 (↓)',
    meaning:
      '统计 CDR 及关键框架中的化学不稳定性基序：N-糖基化（N-X-S/T）、脱酰胺（NG/NS/NT）、异构化（DG/DS）、氧化（暴露 M/W）及未配对半胱氨酸。',
    usage: '优先确保人源化过程没有在框架或 CDR 边界新引入 N-糖基化或强脱酰胺基序。',
  },
  // 3D, Sequence & Word
  {
    category: '3D, Sequence & Word',
    uiLabel: 'Multi-Structure + Overlay & Set Ref',
    csvCol: '3D Workspace (3Dmol.js + Kabsch)',
    direction: '任意 2+ 结构动态叠合',
    meaning:
      '在 3D 视图左侧结构列表中点击 + Overlay 可同时叠加任意多个候选 PDB；点击某结构的 Set Ref 可即时切换刚体叠合参考基准，并实时重算其余结构的 FR Cα 与 CDR Cα RMSD。',
    usage: '不仅可对比“候选 vs 0001 母本”，还可直接将 Top #1 与 Top #2 或本地上传的晶体结构（.pdb）互相对照。',
  },
  {
    category: '3D, Sequence & Word',
    uiLabel: 'Custom Per-Chain Colors (VH / VL / Chain)',
    csvCol: '3D Chain Colors Mode',
    direction: '每条链独立调色',
    meaning:
      '在 3D 工具栏切至 Chain Colors 后，点击结构条上的颜色块即可分别为 VH (Chain A)、VL (Chain B) 或任意自定义链指定快捷色板或原生拾色器颜色，并支持一键 Reset Colors。',
    usage: '制作论文或汇报多结构对比图时，可为不同结构的重链/轻链设置高区分度配色并自由调节透明度与 Ribbon/Tube 样式。',
  },
  {
    category: '3D, Sequence & Word',
    uiLabel: 'Word Report 5-Level Outline & Bastion Transfer',
    csvCol: '*_Humanization_Report.docx',
    direction: '在线 5 级大纲 + 完整校验下载',
    meaning:
      '在线解析远程或本地上传的 .docx 报告，自动构建 5 级交互大纲、关键词高亮定位、高清配图与等宽三轨序列矩阵。远程拉取采用 SFTP + 256 KB 分块 Base64 双保险通道与 ZIP EOCD 完整性校验。',
    usage: '彻底消除经由 JumpServer 堡垒机拉取大体积 Word 文件时的二进制截断、卡死或损坏风险。',
  },
  // UI Buttons & Filters
  {
    category: 'UI Buttons & Filters',
    uiLabel: 'Table Scope Sync (Table Top N / Full Dataset)',
    csvCol: 'Analytics Global Scope Switch',
    direction: '全 7 图联动过滤',
    meaning:
      '顶部作用域切换器可将全部 7 张分析图表与当前候选表的搜索、K 筛选及 Top N 视图实时同步，或切回完整数据集全景对比。',
    usage: '聚焦审查前 10 名候选时开启 Table Top N，图表会立刻剔除噪声点并放大高优梯队细节。',
  },
  {
    category: 'UI Buttons & Filters',
    uiLabel: 'Pinned Baselines (0001 & 0002)',
    csvCol: 'Frozen Row #1 & #2',
    direction: '强制置顶保护',
    meaning:
      '0001 Parental（亲本）与 0002 Humanized_Original（初始全人源化）在候选表与 Chart 7 热图中永久冻结于第 1–2 行，随滚动始终可见且禁止删除。',
    usage: '确保在任意排序或删减候选后，下游脚本 18 生成的三向对比表与热图基准绝不丢失。',
  },
  {
    category: 'UI Buttons & Filters',
    uiLabel: 'Sync CSV & Regenerate Word',
    csvCol: '18_generate_word_report.py',
    direction: '远程无损重绘交付物',
    meaning:
      '将您在线筛选精简后的 Dreamteam CSV 写回远程（首次写回前自动备份 .orig.csv），并立即远程触发脚本 18 重新生成对应的 Word 报告与基因合成 FASTA。',
    usage: '人工复核淘汰个别高风险分子后，1–2 分钟即可获得完全同步的最新交付报告，无需重跑 AF3。',
  },
];

const NAV_ITEMS: Array<{ id: HelpSectionId; num: string; label: string; sub: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'quickstart', num: '01', label: 'Quickstart & Map', sub: '快速上手与工作台全景', icon: Compass },
  { id: 'settings', num: '02', label: 'Settings & SSH', sub: '集群连接与堡垒机传输', icon: Server },
  { id: 'cdr', num: '03', label: 'CDR & Palette', sub: '序列解析与全局配色标准', icon: Palette },
  { id: 'parameters', num: '04', label: 'Stages & Monitor', sub: '五阶段参数与 Slurm 监控', icon: SlidersHorizontal },
  { id: 'analytics', num: '05', label: 'Charts & Glossary', sub: '7 大分析图表与指标词典', icon: BarChart3 },
  { id: 'visualizers', num: '06', label: '3D, Seq & Word', sub: '多结构叠合与报告查阅', icon: Box },
  { id: 'curation', num: '07', label: 'Curation & Export', sub: '候选精修与报告重绘', icon: ShieldCheck },
  { id: 'faq', num: '08', label: 'Troubleshooting', sub: '常见问题与排障指南', icon: Wrench },
  { id: 'changelog', num: '09', label: 'Release Notes', sub: `版本演进 (${APP_VERSION})`, icon: History },
];

export default function HelpPage({ initialSection }: HelpPageProps) {
  const [activeSection, setActiveSection] = useState<HelpSectionId>(initialSection || 'quickstart');
  const [glossarySearch, setGlossarySearch] = useState('');
  const [glossaryCat, setGlossaryCat] = useState<string>('ALL');

  const scrollTo = (id: HelpSectionId) => {
    setActiveSection(id);
    const el = document.getElementById(`help-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    if (!initialSection) return;
    setActiveSection(initialSection);
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`help-${initialSection}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [initialSection]);

  // Live Scroll-Spy via IntersectionObserver
  useEffect(() => {
    const sections = NAV_ITEMS.map((item) => document.getElementById(`help-${item.id}`)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (sections.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          const matched = visible[0].target.id.replace(/^help-/, '') as HelpSectionId;
          setActiveSection(matched);
        }
      },
      { rootMargin: '-18% 0px -68% 0px', threshold: 0.01 }
    );

    sections.forEach((sec) => observer.observe(sec));
    return () => observer.disconnect();
  }, []);

  const glossaryCategories = useMemo(
    () => [
      'ALL',
      'Structure & CDR',
      'Humanization & Germline',
      'Immunogenicity & Naturalness',
      'Developability & CMC',
      '3D, Sequence & Word',
      'UI Buttons & Filters',
    ],
    []
  );

  const filteredGlossary = useMemo(() => {
    const q = glossarySearch.trim().toLowerCase();
    return METRICS_DICTIONARY.filter((item) => {
      if (glossaryCat !== 'ALL' && item.category !== glossaryCat) return false;
      if (!q) return true;
      return (
        item.uiLabel.toLowerCase().includes(q) ||
        item.csvCol.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        item.usage.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [glossarySearch, glossaryCat]);

  return (
    <div className="space-y-6 pb-12">
      {/* Unified Executive Reference Header */}
      <div className="tech-card tech-accent-bar rounded-2xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl space-y-1.5">
            <p className="studio-kicker">
              {APP_NAME} · {APP_VERSION} · Build {APP_BUILD_DATE}
            </p>
            <h1 className="studio-page-title text-2xl sm:text-[28px] leading-tight">
              Scientific Reference Manual &amp; Operations Guide
            </h1>
            <p className="text-[13.5px] sm:text-sm text-slate-700 leading-relaxed">
              完整覆盖抗体人源化全链路操作说明——包含集群 SSH/堡垒机安全传输、5 行序列解析与统一配色规范、Stage 1–5 算力与 Slurm 监控、7 大交互分析图表与指标词典、多结构 3D 叠合与分链着色、5 级大纲 Word 在线审阅、候选精修重绘及常见排障。
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => scrollTo('analytics')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              指标与界面词典
            </button>
            <button
              type="button"
              onClick={() => scrollTo('faq')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-slate-800 bg-white border border-slate-300 hover:border-blue-400 hover:text-blue-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-slate-500" />
              排障 FAQ
            </button>
          </div>
        </div>

        {/* 4-Tile Quick Capability Index */}
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200/90 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200/90 overflow-hidden">
          <div className="px-4 py-3">
            <p className="text-[11px] font-mono font-semibold text-slate-500">ANTIBODY FORMATS</p>
            <p className="text-[13.5px] font-bold text-slate-950 mt-0.5">VHH Nanobody &amp; VHVL Fab</p>
            <p className="text-xs text-slate-600 mt-0.5">自动识别单/双链结构与独立预设</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-mono font-semibold text-slate-500">HPC TRANSPORT</p>
            <p className="text-[13.5px] font-bold text-slate-950 mt-0.5">SSH2 + SFTP / 256KB Base64</p>
            <p className="text-xs text-slate-600 mt-0.5">零远端驻留守护进程 · 堡垒机防截断</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-mono font-semibold text-slate-500">ANALYTICS &amp; 3D</p>
            <p className="text-[13.5px] font-bold text-slate-950 mt-0.5">7 Charts · 2+ PDB · Per-Chain Color</p>
            <p className="text-xs text-slate-600 mt-0.5">冻结双基线 · 实时 Kabsch RMSD</p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-mono font-semibold text-slate-500">DELIVERABLES</p>
            <p className="text-[13.5px] font-bold text-slate-950 mt-0.5">5-Level Word · CSV · FASTA</p>
            <p className="text-xs text-slate-600 mt-0.5">在线精简候选 · 一键触发脚本 18 重绘</p>
          </div>
        </div>
      </div>

      {/* Main Two-Column Documentation Architecture */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sticky Left Table of Contents with Live Scroll-Spy */}
        <aside className="lg:col-span-3 lg:sticky lg:top-20">
          <div className="tech-card rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/85 bg-gradient-to-r from-slate-50/90 via-white to-sky-50/40 flex items-center justify-between">
              <span className="text-xs font-mono font-bold text-slate-700 tracking-wider">CONTENTS</span>
              <span className="text-[11px] font-mono font-semibold text-blue-700">{APP_VERSION}</span>
            </div>
            <nav className="p-2 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollTo(item.id)}
                    className={`w-full text-left px-3 py-2 rounded-xl transition-all flex items-start gap-2.5 cursor-pointer ${
                      active
                        ? 'bg-blue-50/90 text-blue-800 ring-1 ring-inset ring-blue-200/90'
                        : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        active ? 'text-blue-600' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            active ? 'text-blue-600 font-bold' : 'text-slate-400'
                          }`}
                        >
                          {item.num}
                        </span>
                        <span className="text-[13px] font-semibold truncate">{item.label}</span>
                      </div>
                      <p
                        className={`text-[11.5px] truncate mt-0.5 ${
                          active ? 'text-blue-700/85' : 'text-slate-500'
                        }`}
                      >
                        {item.sub}
                      </p>
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Right Documentation Body */}
        <div className="lg:col-span-9 space-y-6 min-w-0">
          {/* ================================================================ */}
          {/* SECTION 01: QUICKSTART & WORKSPACE MAP */}
          {/* ================================================================ */}
          <section id="help-quickstart" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 01</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  Quickstart &amp; Five-Workspace Architecture（快速上手与工作台全景）
                </h2>
              </div>
              <Compass className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            <p className="text-[13.5px] text-slate-700 leading-relaxed">
              {APP_NAME} 将高性能计算（HPC / Slurm）五阶段抗体人源化工程整合为一个统一的可视化工作台。无论您连接真实集群执行生产批次，还是零配置打开内置的真实 VHH / VHVL 演示数据集或离线本地文件，均可按照以下 5 步标准流程闭环完成：
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {[
                {
                  step: 'Step 1 · Settings（集群连接与工具链）',
                  desc: '填写 HPC 登录节点 SSH 信息（支持直连或 JumpServer 堡垒机），点击 Connect & Verify 自动校验远程 SCRIPT_DIR 与 squeue 可用性。SSH 密码仅驻留后端内存，绝不写入浏览器本地存储。',
                },
                {
                  step: 'Step 2 · Pipeline（靶点建队与强制位点锁定）',
                  desc: '拖入多个标准 5 行比对文件 (.txt)、*_mutation_sites.txt、文件夹或 .zip 压缩包。系统自动识别 VHH / VHVL 并按前缀配对突变文件；在全宽序列视图中点击高亮残基即可双向锁定强制回复突变，通过 6 项防坑体检后一键按优先级串行提交。',
                },
                {
                  step: 'Step 3 · Monitor（实时 Slurm 队列与断点续跑）',
                  desc: '每 15 秒自动同步每个靶点的 5 阶段检查点锚点（S1–S5）及 Slurm AF3MSA / AF3Fold 的运行中/排队中计数。支持查看实时日志、按任意阶段精准重跑（保护上游 AF3 缓存）及流式打包下载交付物。',
                },
                {
                  step: 'Step 4 · Analytics（7 大图表、多结构 3D 与 Word 交付）',
                  desc: '从 Monitor 一键跳转进入分析室，或直接切换内置 VHH / VHVL 真实演示数据集，或拖入本地 CSV / PDB / DOCX 离线审阅。在线筛选淘汰风险分子后，可一键同步远程 CSV 并调用脚本 18 重绘 Word 报告与基因合成 FASTA。',
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="p-4 rounded-xl bg-slate-50/75 border border-slate-200/85 space-y-1.5"
                >
                  <p className="text-[13.5px] font-bold text-slate-950">{card.step}</p>
                  <p className="text-[12.5px] text-slate-700 leading-relaxed">{card.desc}</p>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200/80 text-[13px] text-slate-800 space-y-1">
              <p className="font-bold text-blue-950">零 SSH 快速体验模式（Dual Real Demo &amp; Offline Inspector）</p>
              <p className="leading-relaxed">
                未连接集群时，直接进入顶部 <strong className="text-slate-950">Analytics</strong> 标签页即可自由切换两套真实完整案例（<strong className="font-mono">VHH Nanobody</strong> 单域纳米抗体与 <strong className="font-mono">VHVL Dual-Chain</strong> 双链单抗），体验全部 7 张图表、多结构 3D 叠合、三轨序列抽屉与 5 级大纲 Word 在线预览；也支持直接上传本地 CSV、PDB 与 .docx 文件进行离线审阅。
              </p>
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 02: CLUSTER SETTINGS, SSH & BASTION TRANSPORT */}
          {/* ================================================================ */}
          <section id="help-settings" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 02</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  Cluster Settings, SSH2 &amp; JumpServer Binary-Safe Transport（集群配置与安全传输）
                </h2>
              </div>
              <Server className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-white border border-slate-200/90 space-y-2">
                <p className="text-[13.5px] font-bold text-slate-950">按需短连接架构（Zero Remote Daemon）</p>
                <ul className="text-[12.5px] text-slate-700 space-y-1.5 leading-relaxed list-disc pl-4">
                  <li>无需在远程 HPC 服务器部署任何常驻 Agent 或开放额外端口。</li>
                  <li>后端在执行探测、提交或拉取文件时即时建立 ssh2 短会话，任务完成后立即释放并启用 <code className="font-mono text-blue-800">keepaliveInterval</code> 保活。</li>
                  <li>原始 <code className="font-mono text-blue-800">01–18</code> 生信脚本在 <code className="font-mono text-blue-800">SCRIPT_DIR</code> 中保持只读零侵入，仅在每个靶点沙盒目录内自动生成独立的 <code className="font-mono text-blue-800">pipeline.env</code> 与串行调度器 <code className="font-mono text-blue-800">batch_run_all.sh</code>。</li>
                </ul>
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200/90 space-y-2">
                <p className="text-[13.5px] font-bold text-slate-950">JumpServer 堡垒机大文件防截断引擎（v1.5+）</p>
                <ul className="text-[12.5px] text-slate-700 space-y-1.5 leading-relaxed list-disc pl-4">
                  <li>针对经过企业堡垒机（如 JumpServer）拉取数 MB 级 <code className="font-mono text-blue-800">.docx</code> 时传统原始二进制 <code className="font-mono">cat</code> 容易挂死或混入终端控制符的问题，后端已升级为三层校验传输：</li>
                  <li>① 先通过远程 <code className="font-mono">stat</code> 获取精确字节数；② 优先走二进制安全的 SFTP 通道（带 20s 空闲超时与 120s 总时长看门狗）；③ 若 SFTP 不可用或中途停滞，自动开启全新独立会话以 <strong>256 KB 分块纯 ASCII Base64</strong> 逐段安全拉取。</li>
                  <li>对所有 <code className="font-mono">.docx</code> 强制校验 ZIP 魔数头（<code className="font-mono">PK\x03\x04</code>）与中央目录结尾（EOCD）签名并写入精确 <code className="font-mono">Content-Length</code>，确保预览与下载 100% 完整。</li>
                </ul>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-3.5">配置项</th>
                    <th className="py-2.5 px-3.5">对应环境变量</th>
                    <th className="py-2.5 px-3.5">作用说明</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  <tr>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">Remote Workspace Base</td>
                    <td className="py-2.5 px-3.5 font-mono text-blue-800">remoteBasePath</td>
                    <td className="py-2.5 px-3.5">HPC 共享存储根目录，批次隔离存放于 <code className="font-mono">&lt;base&gt;/jobs/&lt;BatchID&gt;/</code>。</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">Pipeline Scripts Dir</td>
                    <td className="py-2.5 px-3.5 font-mono text-blue-800">SCRIPT_DIR</td>
                    <td className="py-2.5 px-3.5">远程预置的 <code className="font-mono">01–18</code> Python/Bash 流程脚本目录。</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">4 Conda Environments</td>
                    <td className="py-2.5 px-3.5 font-mono text-blue-800">ENV_ANTIBODY / PROGEN / ADA / BIOPHI</td>
                    <td className="py-2.5 px-3.5">各阶段自动激活对应的主流程、ProGen2、NetMHCIIpan 与 BioPhi 独立环境。</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">Databases &amp; Partition</td>
                    <td className="py-2.5 px-3.5 font-mono text-blue-800">OASIS_DB / IMGT_DB_DIR / CPU_PARTITION</td>
                    <td className="py-2.5 px-3.5">OASis 9-mer 数据库、IMGT 人类种系库路径，以及 Stage 1 CPU MSA 分区与批间冷却秒数。</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 03: SEQUENCE INTAKE, CDR PARSING & UNIFIED PALETTE */}
          {/* ================================================================ */}
          <section id="help-cdr" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 03</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  5-Line Alignment Syntax, CDR/Vernier Rules &amp; Unified Color Standard（序列解析与全局配色规范）
                </h2>
              </div>
              <Palette className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200 space-y-2">
                <p className="text-[13px] font-bold text-slate-950">标准 5 行比对输入规范（与脚本 01 完全一致）</p>
                <pre className="p-3 rounded-lg bg-white border border-slate-200 text-[11.5px] font-mono text-slate-800 overflow-x-auto leading-relaxed">
{`>Parental_VH        (Line 1: 亲本模板序列)
QVQLQESGGGLVQAGGSLRLSCAASGRTFSSYAMGWFRQAPG...
>Humanized_VH       (Line 2: 初始全人源化序列)
QVQLVESGGGLVQPGGSLRLSCAASGRTFSSYAMGWFRQAPG...
    .        +           ^^^^^^^^^^  °      (Line 3/5: 差异符与特征符)`}
                </pre>
                <ul className="text-[12px] text-slate-700 space-y-1 leading-relaxed">
                  <li><code className="font-mono font-bold text-rose-700">^</code> 连续脱字符自动映射为 <strong>CDR1 / CDR2 / CDR3</strong> 坐标区间。</li>
                  <li><code className="font-mono font-bold text-amber-700">°</code> 度数符号标记对 CDR 构象至关重要的 <strong>Vernier 支撑位点</strong>。</li>
                  <li><code className="font-mono font-bold text-blue-700">+</code> / <code className="font-mono font-bold text-slate-700">.</code> 分别对应强化学差异与保守差异，由 <code className="font-mono">--mode</code> 控制候选突变池范围。</li>
                  <li>若输入包含 <code className="font-mono">VL</code> 轻链块则自动判定为 <strong>VHVL</strong>，否则判定为 <strong>VHH</strong>；同前缀的 <code className="font-mono">*_mutation_sites.txt</code> 自动配对绑定。</li>
                </ul>
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-2.5">
                <p className="text-[13px] font-bold text-slate-950">交互式残基锁定 &amp; 单行全宽序列控制</p>
                <ul className="text-[12.5px] text-slate-700 space-y-1.5 leading-relaxed list-disc pl-4">
                  <li><strong>双向同步锁点</strong>：在序列视图中直接点击高亮的差异位点即可锁定/解锁强制回复突变（钴蓝角标），与下方文本框实时同步，提交时自动写入该靶点的强制突变文件。</li>
                  <li><strong>无缝单行/分行调节</strong>：拖动序列区顶部的每行残基宽度滑块，可从 30 aa 平滑拉至整条序列全长单行铺平展示，无需频繁换行即可纵览全链。</li>
                  <li><strong>区段聚光灯</strong>：点击顶部 Domain Topology Map 的任意 FR 或 CDR 色块可即时高亮聚焦该结构域。</li>
                </ul>
              </div>
            </div>

            {/* Global Unified 6-Region Scientific Color Standard */}
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13.5px] font-bold text-slate-950">
                  全局 6 区段统一科学色标（同步贯穿 Pipeline · 3D 叠合 · 三轨序列 · 热图 · Word 报告）
                </p>
                <span className="text-xs font-mono text-slate-500">src/utils/cdrColors.ts · Single Source of Truth</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {Object.values(CDR_COLOR_MAP).map((tok) => (
                  <div
                    key={tok.key}
                    className="p-2.5 rounded-xl border flex items-center gap-2.5 bg-white"
                    style={{ borderColor: tok.borderHex }}
                  >
                    <span
                      className="w-6 h-6 rounded-md shrink-0 shadow-2xs"
                      style={{ backgroundColor: tok.hex }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-mono font-bold text-slate-900 truncate">{tok.shortLabel}</p>
                      <p className="text-[11px] font-mono text-slate-500">{tok.hex}</p>
                    </div>
                  </div>
                ))}
                {(['VH', 'VL'] as const).map((chain) => {
                  const fr = FR_COLOR_MAP[chain];
                  return (
                    <div
                      key={chain}
                      className="p-2.5 rounded-xl border flex items-center gap-2.5 bg-white"
                      style={{ borderColor: fr.borderHex }}
                    >
                      <span
                        className="w-6 h-6 rounded-md shrink-0 shadow-2xs"
                        style={{ backgroundColor: fr.hexLight }}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-mono font-bold text-slate-900 truncate">{chain} Framework</p>
                        <p className="text-[11px] font-mono text-slate-500">{fr.hexLight}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 04: FIVE-STAGE PARAMETERS & SLURM MONITOR */}
          {/* ================================================================ */}
          <section id="help-parameters" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 04</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  Five-Stage Compute Parameters, Preflight &amp; Slurm Monitor（五阶段参数与集群监控）
                </h2>
              </div>
              <SlidersHorizontal className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-3.5">阶段</th>
                    <th className="py-2.5 px-3.5">核心计算任务</th>
                    <th className="py-2.5 px-3.5">关键参数与默认建议（VHH / VHVL）</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  <tr>
                    <td className="py-2.5 px-3.5 font-mono font-bold text-blue-700 whitespace-nowrap">Stage 1</td>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">组合探索与 AF3 双基线折叠</td>
                    <td className="py-2.5 px-3.5">
                      <code className="font-mono">run_type=k_point_explore</code>, <code className="font-mono">max_k=1</code>, <code className="font-mono">mode=all</code>。常规项目 1 阶单点（约 15–40 个 AF3 任务）即可精准训练 MBE 代理模型。
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3.5 font-mono font-bold text-blue-700 whitespace-nowrap">Stage 2</td>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">MBE 多体展开重组与 CMC 初筛</td>
                    <td className="py-2.5 px-3.5">
                      VHH 默认 <code className="font-mono">max_vh=11, min_muts=3, max_muts=11</code>；VHVL 默认 <code className="font-mono">max_vh=7, max_vl=7, min_muts=1, max_muts=12</code>。结合高斯 K 甜点（<code className="font-mono">sweet_spot_k</code> / <code className="font-mono">sigma</code>）平衡人源化与亲和力。
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3.5 font-mono font-bold text-blue-700 whitespace-nowrap">Stage 3</td>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">精英采样与 AlphaFold3 精修折叠</td>
                    <td className="py-2.5 px-3.5">
                      选取 Top N 精英组合执行高精度 AF3 折叠（支持 MSA 复用策略 <code className="font-mono">s3MsaStrategy</code> 提速），产出实测 <code className="font-mono">Stage3_CDR_RMSD</code>、各单环 RMSD 与 PDB 坐标。
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3.5 font-mono font-bold text-blue-700 whitespace-nowrap">Stage 4</td>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">临床免疫原性与语言模型自然度</td>
                    <td className="py-2.5 px-3.5">
                      并行调度 <strong>NetMHCIIpan 4.x</strong>（HLA-DRB1 与预测 ADA 率）、<strong>ProGen2</strong>（序列困惑度）与 <strong>BioPhi OASis</strong>（人源 9-mer 覆盖率）。
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3.5 font-mono font-bold text-blue-700 whitespace-nowrap">Stage 5</td>
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900">Dreamteam 帕累托终选与 Word 交付</td>
                    <td className="py-2.5 px-3.5">
                      按 <code className="font-mono">s5TopK</code> 筛选最终梯队，自动执行 <code className="font-mono">18_generate_word_report.py</code> 输出含高分辨率图表、三轨对齐与合成 FASTA 的 <code className="font-mono">*_Humanization_Report.docx</code>。
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50/75 border border-slate-200 space-y-1.5">
                <p className="text-[13px] font-bold text-slate-950">提交前 6 项防坑自动体检（Preflight Checks）</p>
                <p className="text-[12.5px] text-slate-700 leading-relaxed">
                  提交前自动校验：① 5 行格式完整性；② 母本与人源化链长一致；③ 重名与 Slurm 8 字符 ID 冲突；④ 强制位点坐标与氨基酸真实性；⑤ Stage 2 突变上下限区间；⑥ Stage 1 预计 JSON 算力规模。存在警告或阻塞项时支持一键 <strong>Auto-Fix</strong> 修正参数。
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50/75 border border-slate-200 space-y-1.5">
                <p className="text-[13px] font-bold text-slate-950">Monitor 断点续跑与按阶段精准重跑</p>
                <p className="text-[12.5px] text-slate-700 leading-relaxed">
                  任务意外中断时选 <strong>0 · Smart Checkpoint Resume</strong> 即可跳过已完成阶段；若仅需调整终选名额 <code className="font-mono">top_k</code> 或重新出报告，点击 <strong>Resume / Tune</strong> 选择从 <strong>Stage 5</strong> 重跑，完整保留上游耗时数小时的 AF3 结构缓存，数分钟完成交付。
                </p>
              </div>
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 05: ALL 7 ANALYTICS CHARTS & COMPLETE METRICS GLOSSARY */}
          {/* ================================================================ */}
          <section id="help-analytics" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-6">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 05</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  Analytics: All 7 Interactive Charts &amp; Complete Metrics Dictionary（7 大图表与全量指标词典）
                </h2>
              </div>
              <BarChart3 className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            {/* 7 Charts Compact Reference Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {[
                {
                  num: 'Chart 01',
                  name: 'Pareto Frontier（人源化-结构保真帕累托前沿）',
                  desc: 'X 轴总人源化率（Germline ID %），Y 轴 AF3 CDR RMSD（Å）。一眼识别位于右下角黄金区域（高人源化 + 低结构偏移）的非支配帕累托最优梯队。',
                },
                {
                  num: 'Chart 02',
                  name: 'Immunogenicity vs Structural Risk（免疫原性与结构双险象限）',
                  desc: '联合对照临床预测 ADA 率（%）或 DRB1 负荷与 CDR RMSD，快速排查“结构很准但免疫原性爆表”的潜在临床隐患。',
                },
                {
                  num: 'Chart 03',
                  name: '6-Axis Multi-Objective Radar（六维雷达全景对比）',
                  desc: '将 Top 候选与 0001 母本 / 0002 初始人源化归一化映射至 6 个核心维度（结构、种系、OASis、低免疫原性、自然度、成药性），直观辨识水桶短板。',
                },
                {
                  num: 'Chart 04',
                  name: 'Mutation Count K Trade-Off（回复突变数 K 权衡曲线）',
                  desc: '按回复突变数量 K 分组统计各梯队 RMSD 与人源化收益变化，帮助确定投入产出比最高的“Sweet Spot K”拐点。',
                },
                {
                  num: 'Chart 05',
                  name: 'Developability & CMC Space（成药性与理化窗口）',
                  desc: '检视 pI 等电点、SAP 表面疏水聚集倾向与 PTM 化学修饰风险，标出临床制剂友好缓冲窗口（pI 7.0–9.0）。',
                },
                {
                  num: 'Chart 06',
                  name: 'ProGen2 Naturalness vs Clinical ADA（语言模型自然度与 ADA）',
                  desc: '交叉评估 ProGen2 困惑度（越低越符合天然折叠与表达规律）与 Predicted ADA Rate，筛选低免疫原性且易表达的黄金分子。',
                },
                {
                  num: 'Chart 07',
                  name: 'Sub-CDR Loop Fidelity Heatmap（亚区 CDR 环保真热图 · 双基线冻结）',
                  desc: '以全局统一色标逐环展示 CDR-H1/H2/H3（及 VHVL 的 L1/L2/L3）局部 RMSD 与 VH-VL 夹角。顶部表头与 0001/0002 基线行永久不透明冻结，滚动零透字，重点严防 H3 偏移。',
                },
              ].map((c) => (
                <div
                  key={c.num}
                  className={`p-3.5 rounded-xl bg-slate-50/75 border border-slate-200/85 space-y-1 ${
                    c.num === 'Chart 07' ? 'md:col-span-2' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono font-bold text-blue-700">{c.num}</span>
                    <span className="text-[13px] font-bold text-slate-950">{c.name}</span>
                  </div>
                  <p className="text-[12.5px] text-slate-700 leading-relaxed">{c.desc}</p>
                </div>
              ))}
            </div>

            {/* Interactive Searchable Metrics & UI Labels Dictionary */}
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-bold text-slate-950">
                    Metrics, CSV Columns &amp; UI Controls Dictionary（全量指标、列名与控件词典）
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    支持按中英文指标名、CSV 原始列名、方向或功能关键字实时检索（共收录 {METRICS_DICTIONARY.length} 项核心词条）。
                  </p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={glossarySearch}
                    onChange={(e) => setGlossarySearch(e.target.value)}
                    placeholder="搜索 RMSD / OASis / ADA / Overlay / SFTP..."
                    className="w-full pl-8 pr-3 py-1.5 text-[13px] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              {/* Category Filter Strip */}
              <div className="flex flex-wrap items-center gap-1.5">
                {glossaryCategories.map((cat) => {
                  const active = glossaryCat === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setGlossaryCat(cat)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-blue-700'
                      }`}
                    >
                      {cat === 'ALL' ? `All (${METRICS_DICTIONARY.length})` : cat}
                    </button>
                  );
                })}
              </div>

              {/* Dictionary Cards */}
              {filteredGlossary.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-slate-200">
                  未匹配到相关词条，请尝试更换关键字或切换为 All 分类。
                </div>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                  {filteredGlossary.map((item) => (
                    <div key={`${item.category}-${item.uiLabel}`} className="p-4 space-y-1.5 hover:bg-slate-50/60 transition-colors">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-[13.5px] font-bold text-slate-950">{item.uiLabel}</span>
                          <code className="text-[11.5px] font-mono text-blue-800 bg-blue-50/80 px-1.5 py-0.5 rounded border border-blue-100">
                            {item.csvCol}
                          </code>
                        </div>
                        <span className="text-[11.5px] font-mono font-semibold text-emerald-800 whitespace-nowrap">
                          {item.direction}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-slate-700 leading-relaxed">{item.meaning}</p>
                      <p className="text-[12px] text-slate-600 leading-relaxed">
                        <strong className="text-slate-800">工程判读建议：</strong>
                        {item.usage}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 06: 3D MULTI-STRUCTURE, SEQUENCE DRAWER & WORD VIEWER */}
          {/* ================================================================ */}
          <section id="help-visualizers" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 06</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  Multi-Structure 3D Superposition, 3-Track Sequence &amp; Word Viewer（多结构 3D 与报告审阅）
                </h2>
              </div>
              <Box className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            <div className="space-y-4">
              {/* 3D Superposition Guide */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-slate-50/90 to-sky-50/40 border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Box className="w-4 h-4 text-blue-600" />
                  <h3 className="text-[14.5px] font-bold text-slate-950">
                    3D 多结构自由叠合与分链自定义配色（v1.5+ 全新升级）
                  </h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px] text-slate-700 leading-relaxed">
                  <ul className="space-y-1.5 list-disc pl-4">
                    <li><strong>任意 2+ 结构叠加</strong>：点击左侧候选卡片上的 <strong className="font-mono text-blue-700">+ Overlay</strong> 按钮，可将任意两个或多个候选结构同时叠加至同一 3D 视口；亦支持点击 <strong>Upload .pdb</strong> 导入本地晶体结构或外部建模文件参与对照。</li>
                    <li><strong>动态切换参考锚点（Set Ref）</strong>：在已叠加结构条中点击任意结构的 <strong>Set Ref</strong>，即可将其设为 Kabsch 刚体框架叠合的新参考基准，其余结构即时重算并刷新 <strong>FR Cα RMSD</strong> 与 <strong>CDR Cα RMSD</strong>。</li>
                  </ul>
                  <ul className="space-y-1.5 list-disc pl-4">
                    <li><strong>分链独立调色（Chain Colors）</strong>：支持 <code className="font-mono">CDR Colors</code>（统一 6 色 CDR 标准）、<code className="font-mono">Chain Colors</code>（按链独立配色）与 <code className="font-mono">AF3 pLDDT</code>（置信度热色）三种模式。点击色块可分别为 <code className="font-mono">VH (A)</code>、<code className="font-mono">VL (B)</code> 或自动检测到的任意链挑选快捷色或原生色盘颜色，并支持一键 <strong>Reset Colors</strong>。</li>
                    <li><strong>相机视角锁定与单结构独立控制</strong>：支持逐个控制每个叠加结构的显示/隐藏、透明度与 Ribbon/Tube 样式；每次切换配色或显隐均自动保存并还原 WebGL 相机视角，绝不跳回默认角度。</li>
                  </ul>
                </div>
              </div>

              {/* 3-Track Sequence & Word Report Viewer */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
                  <div className="flex items-center gap-2">
                    <Dna className="w-4 h-4 text-blue-600" />
                    <h3 className="text-[14px] font-bold text-slate-950">3-Track Sequence Drawer（三轨序列对比抽屉）</h3>
                  </div>
                  <p className="text-[12.5px] text-slate-700 leading-relaxed">
                    在候选表点击任意行或序列按钮，即可展开 <strong>0001 Parental / 0002 Humanized / Candidate</strong> 三轨逐位对照视图：高亮标出所有回复突变位点、Vernier 支撑位点与 CDR1–3 边界，一键导出该分子的 VH/VL FASTA 序列。
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <h3 className="text-[14px] font-bold text-slate-950">Word Report Online Viewer（5 级大纲在线阅览器）</h3>
                  </div>
                  <p className="text-[12.5px] text-slate-700 leading-relaxed">
                    直接解析远程或本地拖入的 <code className="font-mono">*_Humanization_Report.docx</code>：左侧自动生成 <strong>5 级层级大纲</strong>支持锚点平滑跳转，顶部支持全文关键词搜索与高亮定位，原生还原表格、高清配图与等宽三轨对齐矩阵；下载通道经 SFTP/分块 Base64 校验确保文件完整无损。
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 07: CANDIDATE CURATION, LOSSLESS SYNC & EXPORT */}
          {/* ================================================================ */}
          <section id="help-curation" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 07</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  Candidate Curation, Atomic Backup &amp; Report Regeneration（候选精修与无损重绘）
                </h2>
              </div>
              <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            <div className="space-y-3 text-[13px] text-slate-700 leading-relaxed">
              <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200/85 space-y-1.5">
                <p className="font-bold text-emerald-950 flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-emerald-700" />
                  双基线永久置顶与不可删保护（Mandatory Baseline Pinning）
                </p>
                <p>
                  <code className="font-mono font-semibold text-slate-900">0001 Parental</code> 与{' '}
                  <code className="font-mono font-semibold text-slate-900">0002 Humanized_Original</code> 在所有排序、筛选、搜索与批量删减操作中均强制冻结于第 #1–#2 行并禁用删除，确保下游{' '}
                  <code className="font-mono">18_generate_word_report.py</code> 的三向对照表、热图差值与基线折线严格准确。
                </p>
              </div>

              <ul className="space-y-2 list-disc pl-5">
                <li>
                  <strong>在线勾选精简 / 本地 CSV 覆盖</strong>：在 Analytics 候选表中勾选需剔除的高风险候选并移除，或上传外部审校后的 <code className="font-mono">*_top_dreamteam_report.csv</code> 覆盖，所有未展示列均完整无损保留。
                </li>
                <li>
                  <strong>自动原档备份与一键回滚</strong>：首次向远程覆盖写回精简 CSV 前，后端自动将原始未改动文件备份为 <code className="font-mono">*_top_dreamteam_report.orig.csv</code>，随时可一键恢复原始全量候选名单。
                </li>
                <li>
                  <strong>一键重绘 Word 与合成 FASTA</strong>：点击 <strong>Sync CSV &amp; Regenerate Word</strong> 后，远程自动运行脚本 18 按新梯队重新生成 Word 报告与基因合成序列文件，无需重跑 Stage 1–4 算力任务。
                </li>
              </ul>
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 08: TROUBLESHOOTING & FAQ */}
          {/* ================================================================ */}
          <section id="help-faq" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 08</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  Troubleshooting &amp; Frequently Asked Questions（常见问题与排障指南）
                </h2>
              </div>
              <Wrench className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
              {[
                {
                  q: '经 JumpServer 堡垒机预览或下载较大 Word (.docx) 报告时耗时较长或偶发网络波动怎么办？',
                  a: '系统已内置 SFTP + 256 KB 分块 Base64 自动回退与 ZIP 完整性校验，且后端具备短时解析缓存。若首次拉取遇瞬时网络中断，页面会清晰展示报错详情并提供 Retry Loading Preview 按钮（不再无限死循环重试）；点击重试即可快速恢复，也可以直接在 Word 标签页上传本地已下载的 .docx 进行离线秒开预览。',
                },
                {
                  q: '为什么 0001 Parental 和 0002 Humanized_Original 无法勾选删除？',
                  a: '这两个分子是全链路对比与下游 18_generate_word_report.py 计算差值（ΔRMSD、ΔGermline、三轨对齐基准）的必需锚点。强制冻结置顶与禁删机制可避免误删导致 Word 重绘失败。',
                },
                {
                  q: '离线只上传了 CSV 文件，可以查看 3D 叠合结构吗？',
                  a: '可以。在 3D Superposition 面板顶部点击 Upload .pdb 即可直接加载本地 AlphaFold3 或晶体结构 .pdb 文件，并支持同时上传多个结构执行自由叠合、Set Ref 参考切换与分链自定义着色。',
                },
                {
                  q: '如何快速修改最终交付的候选数量（例如从 Top 10 改为 Top 15）而不浪费已跑完的 AlphaFold3 算力？',
                  a: '前往 Monitor 页面，找到对应靶点点击 Resume / Tune，将入口阶段设为 Stage 5（保留 S1–S4），调大 Stage 5 的 top_k 后点击 Save & Launch Now，数分钟内即可生成新的终选名单与 Word 报告。',
                },
                {
                  q: 'VHH 与 VHVL 两种抗体在界面上有哪些自动差异化适配？',
                  a: '系统根据输入序列是否含 VL 块（或结果表是否存在有效轻链列）自动识别格式：VHH 自动隐藏轻链 CDR-L1/L2/L3、VL 突变数、VH–VL 夹角与 DockQ 指标，并默认启用 VHH 专属 Stage 2 突变区间（max_vh=11, min_muts=3）；VHVL 则完整启用双链指标与双链色标。',
                },
              ].map((faq) => (
                <div key={faq.q} className="p-4 space-y-1.5">
                  <p className="text-[13.5px] font-bold text-slate-950 flex items-start gap-2">
                    <HelpCircle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <span>{faq.q}</span>
                  </p>
                  <p className="text-[12.5px] text-slate-700 leading-relaxed pl-6">{faq.a}</p>
                </div>
              ))}
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 09: VERSION HISTORY & RELEASE NOTES */}
          {/* ================================================================ */}
          <section id="help-changelog" className="scroll-mt-20 tech-card rounded-2xl p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/85">
              <div>
                <p className="text-[11px] font-mono font-bold text-blue-700 tracking-wider">SECTION 09</p>
                <h2 className="studio-section-title text-lg sm:text-[19px] mt-0.5">
                  Version History &amp; Release Notes（全局版本演进记录）
                </h2>
              </div>
              <History className="w-5 h-5 text-blue-600 shrink-0 mt-1" />
            </div>

            <div className="space-y-4">
              {CHANGELOG.map((entry, idx) => (
                <div
                  key={entry.version}
                  className={`p-4 sm:p-5 rounded-xl border ${
                    idx === 0
                      ? 'bg-gradient-to-br from-blue-50/55 via-white to-sky-50/40 border-blue-200/90'
                      : 'bg-white border-slate-200/90'
                  } space-y-3`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-slate-200/75">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span className="text-sm font-mono font-extrabold text-blue-700">{entry.version}</span>
                      <h3 className="text-[14.5px] font-bold text-slate-950">{entry.title}</h3>
                    </div>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">{entry.date}</span>
                  </div>
                  <ul className="space-y-2">
                    {entry.items.map((it, i) => {
                      const tagCls =
                        it.type === 'Added'
                          ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                          : it.type === 'Improved'
                            ? 'text-blue-800 bg-blue-50 border-blue-200'
                            : 'text-amber-800 bg-amber-50 border-amber-200';
                      return (
                        <li key={i} className="flex items-start gap-2.5 text-[12.5px] text-slate-700 leading-relaxed">
                          <span
                            className={`px-1.5 py-0.5 text-[10.5px] font-mono font-bold rounded border shrink-0 mt-0.5 ${tagCls}`}
                          >
                            {it.type}
                          </span>
                          <span>{it.text}</span>
                        </li>
                      );
                    })}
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
