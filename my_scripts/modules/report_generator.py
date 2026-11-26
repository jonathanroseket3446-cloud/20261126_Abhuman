# -*- coding: utf-8 -*-
"""
高清制图与排版渲染引擎 (Reporting & Visualization Engine)
功能:
    1. 基于 Matplotlib 绘制紧凑排版的 600 DPI 抗原表位热图 (Epitope Map)。
    2. 基于 python-docx 生成符合商用递交标准、配色专业且逻辑严密的 Word 评估报告。
"""
import os
import pandas as pd
import matplotlib.pyplot as plt
import matplotlib.patches as patches
from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.oxml.ns import qn
from docx.enum.text import WD_ALIGN_PARAGRAPH

def get_region_color(region):
    """为抗原功能区分配高度区分的浅色底图，直观标记易致敏的热点结构域"""
    if 'CDR1' in region: return '#ffcccc'
    if 'CDR2' in region: return '#ccffcc'
    if 'CDR3' in region: return '#ccccff'
    if 'FR' in region: return '#e6e6e6'
    return '#f0f8ff'

def create_epitope_map_chunked(pos_summary, sequence, region_map, output_path, chain_name, chunk_size=100):
    """
    渲染 4 行折叠式的长序列连续热图，高度精简留白。
    已修复：
    1. 强制统一所有分段的 Y 轴比例尺。
    2. 强制 DRB1 Hits 与 All HLA Hits 共用同一个全局最大 Y 轴极值，还原真实占比视觉。
    """
    num_chunks = (len(sequence) + chunk_size - 1) // chunk_size
    fig, axes = plt.subplots(num_chunks * 4, 1, figsize=(16, 4.0 * num_chunks), 
                             gridspec_kw={'height_ratios': [1, 1, 1, 0.6] * num_chunks})
                             
    plt.subplots_adjust(hspace=0.35)
    if num_chunks == 1: axes = axes.reshape(-1)
    
    fig.suptitle(f'Epitope Map - Chain: {chain_name}', fontsize=18, fontweight='bold', y=0.97)

    # ==========================================
    # 🌟 核心提取：计算全局统一的 Y 轴上限
    # ==========================================
    max_score = pos_summary['Epitope_Score'].max()
    
    # 寻找整条序列中 All HLA Hits (全集) 的最大值
    max_all_hits = (pos_summary['S_Count_All'] + pos_summary['M_Count_All']).max()

    # Score 保留独立上限
    ylim_score = max(max_score * 1.1, 1.0)
    # DRB1 和 All HLA 共享这同一个 Hits 上限
    ylim_shared_hits = max(max_all_hits * 1.1, 1.0) 
    # ==========================================

    for c in range(num_chunks):
        start_idx = c * chunk_size
        end_idx = min((c + 1) * chunk_size, len(sequence))
        chunk_seq = sequence[start_idx:end_idx]
        chunk_df = pos_summary.iloc[start_idx:end_idx]
        
        ax_score, ax_hits_score, ax_hits_all, ax_seq = axes[c*4], axes[c*4 + 1], axes[c*4 + 2], axes[c*4 + 3]
        x_positions = chunk_df['Core_Pos'].values
        
        # 1. 绘制绝对风险得分紫柱
        ax_score.bar(x_positions, chunk_df['Epitope_Score'], color='purple', width=0.8)
        ax_score.set_xlim(start_idx + 0.5, start_idx + chunk_size + 0.5)
        ax_score.set_ylim(0, ylim_score)  
        ax_score.set_ylabel('Epitope Score', fontsize=10)
        ax_score.grid(axis='y', linestyle='--', alpha=0.6)
        ax_score.set_xticks([])
        
        # 2. 绘制 DRB1 命中柱状堆叠图
        ax_hits_score.bar(x_positions, chunk_df['S_Count_Score'], color='red', width=0.8, label='Strong (S)' if c==0 else "")
        ax_hits_score.bar(x_positions, chunk_df['M_Count_Score'], bottom=chunk_df['S_Count_Score'], color='orange', width=0.8, label='Medium (M)' if c==0 else "")
        ax_hits_score.set_xlim(start_idx + 0.5, start_idx + chunk_size + 0.5)
        # 🔒 共享上限：还原 DRB1 在全系中的真实物理高度占比
        ax_hits_score.set_ylim(0, ylim_shared_hits)  
        ax_hits_score.set_ylabel('DRB1 Hits', fontsize=10)
        ax_hits_score.grid(axis='y', linestyle='--', alpha=0.6)
        ax_hits_score.set_xticks([])
        if c == 0: ax_hits_score.legend(loc='upper right', ncol=2, fontsize=9)
            
        # 3. 绘制全系 HLA 命中柱状堆叠图
        ax_hits_all.bar(x_positions, chunk_df['S_Count_All'], color='red', width=0.8)
        ax_hits_all.bar(x_positions, chunk_df['M_Count_All'], bottom=chunk_df['S_Count_All'], color='orange', width=0.8)
        ax_hits_all.set_xlim(start_idx + 0.5, start_idx + chunk_size + 0.5)
        # 🔒 共享上限：与 DRB1 保持绝对刻度对齐
        ax_hits_all.set_ylim(0, ylim_shared_hits)  
        ax_hits_all.set_ylabel('All HLA Hits', fontsize=10)
        ax_hits_all.grid(axis='y', linestyle='--', alpha=0.6)
        ax_hits_all.set_xticks([])
            
        # 4. 绘制序列与底层功能区映射图
        ax_seq.set_xlim(start_idx + 0.5, start_idx + chunk_size + 0.5)
        ax_seq.set_ylim(0, 1)
        ax_seq.axis('off')
        
        for i, aa in enumerate(chunk_seq):
            ax_seq.text(start_idx + i + 1, 0.8, aa, ha='center', va='center', fontsize=10, family='monospace')
            
        chunk_regions = region_map[start_idx:end_idx]
        if chunk_regions:
            blocks = []
            current_reg = chunk_regions[0]
            block_start = start_idx + 1
            for i, reg in enumerate(chunk_regions):
                if reg != current_reg:
                    blocks.append((current_reg, block_start, start_idx + i))
                    current_reg = reg
                    block_start = start_idx + i + 1
            blocks.append((current_reg, block_start, start_idx + len(chunk_regions)))
            
            for reg, s, e in blocks:
                width = e - s + 1
                rect = patches.Rectangle((s - 0.5, 0.2), width, 0.4, facecolor=get_region_color(reg), edgecolor='black', linewidth=0.5)
                ax_seq.add_patch(rect)
                ax_seq.text(s + width/2 - 0.5, 0.4, reg, ha='center', va='center', fontsize=9, fontweight='bold')
                
        for tick_pos in range(start_idx + 10, start_idx + chunk_size + 1, 10):
            if tick_pos <= len(sequence):
                ax_seq.plot([tick_pos, tick_pos], [0.15, 0.2], color='black', lw=0.8)
                ax_seq.text(tick_pos, 0.05, str(tick_pos), ha='center', va='top', fontsize=9)

    plt.savefig(output_path, dpi=600, bbox_inches='tight', facecolor='white')
    plt.close()

def add_df_to_word(df, doc_obj, style='Light Shading Accent 1'):
    """将 DataFrame 嵌入并渲染为 Word 自带的精美内部居中排版表格"""
    if df.empty: return
    table = doc_obj.add_table(rows=1, cols=len(df.columns))
    table.style = style
    table.autofit = True
    
    hdr_cells = table.rows[0].cells
    for i, column in enumerate(df.columns):
        hdr_cells[i].text = str(column)
        p = hdr_cells[i].paragraphs[0]
        p.runs[0].font.bold = True
        p.runs[0].font.name = 'Arial'
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        
    for index, row in df.iterrows():
        row_cells = table.add_row().cells
        for i, value in enumerate(row): 
            if isinstance(value, float): row_cells[i].text = f"{value:.2f}"
            else: row_cells[i].text = str(value)
            
            p = row_cells[i].paragraphs[0]
            for run in p.runs:
                run.font.name = 'Arial'
                run.font.size = Pt(9)
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER

def format_alleles(allele_str, max_show=4):
    """自动隐藏并截断过长的不必要展示序列名，防止表格被恶意拉长"""
    if pd.isna(allele_str) or not str(allele_str): return ""
    alleles = str(allele_str).split(", ")
    if len(alleles) <= max_show: return ", ".join(alleles)
    return ", ".join(alleles[:max_show]) + f" (+{len(alleles)-max_show} others)"

def generate_annotation_summary(sequences, region_maps, output_path):
    """输出格式化等宽字体的 txt 划段日志供核对"""
    with open(output_path, 'w', encoding='utf-8') as f:
        for chain_name, seq in sequences.items():
            f.write("=========================================\n")
            f.write(f"Chain: {chain_name} (Length: {len(seq)} aa)\n")
            f.write("=========================================\n")
            rmap = region_maps[chain_name]
            current_reg = rmap[0]
            start_idx = 0
            for i, reg in enumerate(rmap):
                if reg != current_reg:
                    f.write(f"[{current_reg:^15}] Pos {start_idx+1:<3} - {i:<3} : {seq[start_idx:i]}\n")
                    current_reg = reg
                    start_idx = i
            f.write(f"[{current_reg:^15}] Pos {start_idx+1:<3} - {len(seq):<3} : {seq[start_idx:]}\n\n")

def generate_word_report(antibody_name, df_table1, chain_data, global_score, predicted_ada, global_coverage, output_dir):
    """组装并生成企业级别的报告文书"""
    doc = Document()
    style = doc.styles['Normal']
    style.font.name = '微软雅黑'
    style.font.size = Pt(10.5)
    style._element.rPr.rFonts.set(qn('w:eastAsia'), '微软雅黑')
    
    doc.add_heading(f'Epibase® HLA Class II Profile for {antibody_name}', 0)
    doc.add_heading('1. OVERALL SUMMARY', level=1)
    
    if global_score < 1000: risk_level, risk_color = "Low Risk", RGBColor(0, 176, 80)
    elif global_score < 2500: risk_level, risk_color = "Medium Risk", RGBColor(255, 192, 0)
    else: risk_level, risk_color = "High Risk", RGBColor(255, 0, 0)

    p = doc.add_paragraph()
    p.add_run(f"The sequence of {antibody_name} was analysed for the presence of putative HLA class II restricted epitopes (Th epitopes). ").bold = False
    
    run_score = p.add_run(f"The Global Score for the entire molecule is {global_score:.4f} ")
    run_score.bold = True
    run_risk = p.add_run(f"({risk_level}). ")
    run_risk.bold = True
    run_risk.font.color.rgb = risk_color
    
    p.add_run(f"Predicted Clinical ADA Incidence: {predicted_ada:.2f}%. ").bold = True
    p.add_run(f"The estimated Global Population Coverage is {global_coverage:.2f}%.").bold = True
    
    # 极具学术克制美感的浅灰色说明斜体文字，提升专业严谨度
    p_warn = doc.add_paragraph()
    run_warn1 = p_warn.add_run("Important Note: ")
    run_warn1.bold = True
    run_warn1.font.color.rgb = RGBColor(128, 128, 128)
    run_warn2 = p_warn.add_run("Critical epitopes are defined as Strong binders from all loci (DRB, DQ, DP) and Medium binders from DRB loci. However, the Global Score and Chain Scores are calculated exclusively based on DRB1 allele frequencies.")
    run_warn2.font.italic = True
    run_warn2.font.color.rgb = RGBColor(128, 128, 128)
    
    doc.add_heading('Table 1: Summary Matrix (Hits by Gene Family)', level=2)
    df_table1 = df_table1[['Gene_Family', 'S', 'M', 'Chain']]
    add_df_to_word(df_table1, doc)

    doc.add_heading('2. CHAIN-SPECIFIC ANALYSIS', level=1)
    for cd in chain_data:
        chain_name = cd['chain']
        doc.add_heading(f"Chain: {chain_name}", level=2)
        
        p_score = doc.add_paragraph()
        p_score.add_run("Chain Score: ").bold = True
        p_score.add_run(f"{cd['score']:.4f}  |  ")
        p_score.add_run("Chain Population Coverage: ").bold = True
        p_score.add_run(f"{cd['coverage']:.2f}%")
        
        if not cd['df_region'].empty:
            doc.add_heading('Table: Score Distribution by Region', level=3)
            p_exp = doc.add_paragraph("Note: Percentage (%) indicates the contribution of each region to the total score of this chain.")
            p_exp.runs[0].font.italic = True
            add_df_to_word(cd['df_region'], doc)
            
        if 'map_path' in cd and os.path.exists(cd['map_path']):
            doc.add_paragraph()
            doc.add_picture(cd['map_path'], width=Inches(6.5))
            
        if not cd['t4'].empty:
            doc.add_heading('Table: Top 5 Critical Epitopes', level=3)
            top5 = cd['t4'].sort_values('Epitope_Score', ascending=False).head(5).copy()
            top5['Risk_Alleles'] = top5['Risk_Alleles'].apply(format_alleles)
            top5_display = top5[['Core_Pos', 'Region', 'Core', 'Epitope_Score', 'Risk_Alleles']]
            add_df_to_word(top5_display, doc)
            
        doc.add_paragraph()
    
    word_path = os.path.join(output_dir, f"{antibody_name}_ADA_Report.docx")
    doc.save(word_path)
    return word_path