#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
抗体人源化报告生成脚本 (Part 2 - 大一统完美兼容版)
功能: 基于处理后的数据生成 Word 报告，包含序列比对和 CDR 标注。
优化: 
1. 序列部分保留 Courier New 等宽字体。
2. 英文使用 Times New Roman，中文使用宋体。
3. 标题使用黑体，并根据用户要求精确调整字号。
4. 核心改进：比对时拼接 V Germline 和 J Germline 序列，提供更完整的参考。
5. 大一统升级：自适应识别 VHH 与 mAb，并集成 IMGT 本地库进行序列溯源。
6. 终极报表升级：新增 DRB1 免疫风险图表展示、三、序列汇总表输出，去除冗余家族编号。
7. 版式调整：DRB1 参考图高度锁定为 8cm 且保持横纵比，总体数据汇总表行高固定为 0.85cm。
8. Bug修复：彻底分离 VH_Humanized_Original_VL_Humanized_Original，将其标记为"人源基线"且不参与变体编号。
"""

import pandas as pd
import re
import os
import argparse
from Bio.Align import PairwiseAligner
from docx import Document
from docx.shared import RGBColor, Pt, Cm
from docx.oxml.ns import qn
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_ALIGN_VERTICAL, WD_ROW_HEIGHT_RULE

# ==================== 1. 数据解析与比建模块 ====================

def load_imgt_database(imgt_dir):
    """读取 IMGT 目录下的 FASTA 文件，建立基因名到序列的映射字典"""
    imgt_db = {}
    if not os.path.exists(imgt_dir):
        return imgt_db
    
    for filename in os.listdir(imgt_dir):
        if filename.endswith(".fasta") or filename.endswith(".fa"):
            filepath = os.path.join(imgt_dir, filename)
            with open(filepath, 'r', encoding='utf-8') as f:
                header = ""
                seq = []
                for line in f:
                    line = line.strip()
                    if line.startswith(">"):
                        if header:
                            imgt_db[header] = "".join(seq).replace('.', '')
                        parts = line.split('|')
                        if len(parts) >= 2:
                            header = parts[1].strip()
                        else:
                            header = line[1:].split()[0]
                        seq = []
                    else:
                        seq.append(line)
                if header:
                    imgt_db[header] = "".join(seq).replace('.', '')
    return imgt_db

def parse_report_for_indices(report_path):
    """解析 AF3 报告文件，提取每个抗体的 CDR 氨基酸索引"""
    if not os.path.exists(report_path): return {}
    try:
        with open(report_path, 'r', encoding='utf-8') as f:
            content = f.read()
        antibody_blocks = re.split(r'抗体名称: ', content)[1:]
        all_indices = {}
        for block in antibody_blocks:
            lines = block.strip().split('\n')
            header = lines[0].strip()
            indices = {}
            for line in lines:
                m = re.search(r'(CDR[123]) 氨基酸:', line)
                if m:
                    nums = [int(n) for n in re.findall(r'[A-Z](\d+)[A-Z]', line)]
                    if nums: indices[m.group(1)] = (min(nums), max(nums))
            all_indices[header] = indices
        return all_indices
    except Exception as e:
        print(f"Error: 解析报告失败: {e}")
        return {}

def parse_mutations_from_name(name):
    """从变体名称中解析回复突变位点并统计数量"""
    muts = {'VH': [], 'VL': []}
    counts = {'VH': 0, 'VL': 0}
    parts = str(name).split('_')
    current_chain = None
    for part in parts:
        if part == 'VH': 
            current_chain = 'VH'
            continue
        elif part == 'VL': 
            current_chain = 'VL'
            continue
        
        # 💎 终极完全体：完美兼容普通替换(Y90F)、缺失(A87-) 和 插入(-87A)
        match = re.match(r'^[A-Z\-](\d+)[A-Z\-]$', part)
        if match and current_chain:
            muts[current_chain].append(int(match.group(1)))
            counts[current_chain] += 1
    return muts, counts

def align_sequences_optimized(query, target):
    """使用高 Gap 惩罚的全局比对算法"""
    if not query or query == "NA" or not target or target == "NA":
        return query, target
    
    aligner = PairwiseAligner()
    aligner.mode = 'global'
    aligner.match_score = 5
    aligner.mismatch_score = -3
    aligner.open_gap_score = -15
    aligner.extend_gap_score = -2
    
    try:
        alignments = aligner.align(target, query)
        best_alignment = alignments[0]
        return str(best_alignment[1]), str(best_alignment[0])
    except:
        return query, target

def sync_align_murine(q_aligned_base, m_raw):
    """
    V5.3 核心逻辑：基于已对齐的 Query 基准，同步生成 Murine 的对齐序列。
    确保 Match (Murine) 的 Gap 位置与 Query 完全一致。
    """
    if not m_raw or m_raw == "NA":
        return "-" * len(q_aligned_base)
    
    q_raw = q_aligned_base.replace('-', '')
    aligner = PairwiseAligner()
    aligner.mode = 'global'
    aligner.open_gap_score = -15
    aligner.extend_gap_score = -2
    
    try:
        alignments = aligner.align(q_raw, m_raw)
        best = alignments[0]
        q_temp, m_temp = str(best[0]), str(best[1])
        
        m_synced = []
        q_to_m_map = []
        for q_c, m_c in zip(q_temp, m_temp):
            if q_c != '-':
                q_to_m_map.append(m_c)
        
        q_ptr = 0
        for char in q_aligned_base:
            if char == '-':
                m_synced.append('-')
            else:
                if q_ptr < len(q_to_m_map):
                    m_synced.append(q_to_m_map[q_ptr])
                else:
                    m_synced.append('-')
                q_ptr += 1
        
        return "".join(m_synced)
    except:
        return m_raw[:len(q_aligned_base)].ljust(len(q_aligned_base), '-')

# ==================== 2. Word 报告生成模块 ====================

class AntibodyReportGenerator:
    def __init__(self, df, cdr_indices, imgt_db, output_path):
        self.df = df.fillna("NA")
        self.cdr_indices = cdr_indices
        self.imgt_db = imgt_db
        self.output_path = output_path
        self.doc = Document()
        self.variant_data_for_summary = [] # 用于缓存第三部分“序列汇总”的数据
        
        # 页面设置横向，增大排版空间
        section = self.doc.sections[0]
        new_width, new_height = section.page_height, section.page_width
        section.orientation = 1 
        section.page_width = new_width
        section.page_height = new_height
        section.left_margin = Cm(1.5)
        section.right_margin = Cm(1.5)
        
        self._setup_style()
        self.is_vhh = 'AF3_DockQ' not in self.df.columns or (self.df['AF3_DockQ'] == 'NA').all()

    def _set_font(self, run, font_name='Times New Roman', east_asia_font='宋体', size=10.5, bold=False):
        """通用字体设置工具"""
        run.font.name = font_name
        run.font.size = Pt(size)
        run.bold = bold
        r = run._element
        rPr = r.get_or_add_rPr()
        rFonts = rPr.get_or_add_rFonts()
        rFonts.set(qn('w:eastAsia'), east_asia_font)

    def _setup_style(self):
        """初始化文档默认样式"""
        style = self.doc.styles['Normal']
        style.font.name = 'Times New Roman'
        style.font.size = Pt(10.5) 
        style._element.rPr.rFonts.set(qn('w:eastAsia'), '宋体')

    def add_heading_custom(self, text, level=0):
        """自定义标题样式：黑体 + Times New Roman"""
        h = self.doc.add_heading('', level=level)
        run = h.add_run(text)
        if level == 0:
            # 主标题：二号 (22pt)
            self._set_font(run, font_name='Times New Roman', east_asia_font='黑体', size=22, bold=True)
            h.alignment = WD_ALIGN_PARAGRAPH.CENTER
        elif level == 1:
            # 一级标题：四号 (14pt)
            self._set_font(run, font_name='Times New Roman', east_asia_font='黑体', size=14, bold=True)
        elif level == 2:
            # 二级标题：小四 (12pt)
            self._set_font(run, font_name='Times New Roman', east_asia_font='黑体', size=12, bold=True)
        elif level == 3:
            # 三级标题：五号 (10.5pt)
            self._set_font(run, font_name='Times New Roman', east_asia_font='黑体', size=10.5, bold=True)
        return h

    def add_triple_alignment_block(self, paragraph, q_seq, g_seq, m_seq, highlight_indices=None, cdr_indices=None):
        q_aligned, g_aligned = align_sequences_optimized(q_seq, g_seq)
        m_aligned = sync_align_murine(q_aligned, m_seq)
        
        highlight_set = set(highlight_indices) if highlight_indices else set()
        cdr_set = set()
        if cdr_indices:
            for start, end in cdr_indices.values():
                for i in range(start, end + 1): cdr_set.add(i)

        # --- 第一行: Query (Humanized) ---
        run_label = paragraph.add_run("Query (Humanized):")
        self._set_font(run_label, bold=True)
        paragraph.add_run("\n")
        q_pos = 0
        for i, char in enumerate(q_aligned):
            run = paragraph.add_run(char)
            run.font.name = 'Courier New'
            run.font.size = Pt(9)
            if char != '-':
                q_pos += 1
                if q_pos in highlight_set: run.font.highlight_color = 4 
                if q_pos in cdr_set:
                    run.font.color.rgb = RGBColor(255, 0, 0)
                    run.bold = True
        paragraph.add_run("\n")

        # --- 第二行: Match (Germline) ---
        run_label = paragraph.add_run("Match (Germline):")
        self._set_font(run_label, bold=True)
        paragraph.add_run("\n")
        for i, (q_char, g_char) in enumerate(zip(q_aligned, g_aligned)):
            run = paragraph.add_run()
            run.font.name = 'Courier New'
            run.font.size = Pt(9)
            if q_char == g_char and q_char != '-':
                run.text = "*"
            elif q_char == '-' or g_char == '-':
                run.text = "-"
            else:
                run.text = g_char if g_char != 'NA' else " "
        paragraph.add_run("\n")

        # --- 第三行: Match (Murine/VHH) ---
        label_text = "Match (VHH):" if self.is_vhh else "Match (Murine):"
        run_label = paragraph.add_run(label_text)
        self._set_font(run_label, bold=True)
        paragraph.add_run("\n")
        for i, (q_char, m_char) in enumerate(zip(q_aligned, m_aligned)):
            run = paragraph.add_run()
            run.font.name = 'Courier New'
            run.font.size = Pt(9)
            if q_char == m_char and q_char != '-':
                run.text = "*"
            elif q_char == '-' or m_char == '-':
                run.text = "-"
            else:
                run.text = m_char if m_char != 'NA' else " "
        paragraph.add_run("\n")

    def add_murine_only_block(self, paragraph, m_seq, cdr_indices=None):
        cdr_set = set()
        if cdr_indices:
            for start, end in cdr_indices.values():
                for i in range(start, end + 1): cdr_set.add(i)
        
        m_pos = 0
        for char in m_seq:
            run = paragraph.add_run(char)
            run.font.name = 'Courier New'
            run.font.size = Pt(9)
            m_pos += 1
            if m_pos in cdr_set:
                run.font.color.rgb = RGBColor(255, 0, 0)
                run.bold = True
        paragraph.add_run("\n")

    def generate(self):
        self.add_heading_custom('抗体人源化分析报告', 0)        
        p = self.doc.add_paragraph()
        run = p.add_run('报告说明:')
        self._set_font(run, bold=True)
        
        m_name = "VHH" if self.is_vhh else "鼠源"
        desc_text = [
            '\n1. 红色加粗字体: 表示 CDR 区域（Kabat）。',
            '\n2. 绿色背景高亮: 表示回复突变 (Back-mutation) 位点。',
            f'\n3. 比对视图: 采用基准同步比对逻辑，确保变体、人源 Germline 和原始{m_name}序列三行绝对对齐。',
            '\n4. 比打符号: "*" 表示与参考序列一致，"-" 表示 Gap，字母表示参考序列原始残基。',
            '\n5. 默认字体: 序列部分使用 Courier New 等宽字体确保严格对齐。',
            '\n6. 序列推荐: 在功能活性相当的情况下，优先选择 DRB1 Score 低的序列。',
            '\n7. DRB1 Score 参考图:'
        ]
        for line in desc_text:
            run = p.add_run(line)
            self._set_font(run)

        # 💎 插入临床免疫原性参考图表 (高度锁定8cm，自适应锁定横纵比)
        img_filename = "20260322_Clinical_ADA_Correlation_VHH.png" if self.is_vhh else "20260322_Clinical_ADA_Correlation_VH_VL.png"
        script_dir = os.path.dirname(os.path.abspath(__file__))
        img_path = os.path.join(script_dir, img_filename)
        
        if os.path.exists(img_path):
            p_img = self.doc.add_paragraph()
            p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
            run_img = p_img.add_run()
            run_img.add_picture(img_path, height=Cm(8))  # 仅指定高度为8cm，保持比例
        else:
            print(f"[!] 警告: 未找到参考图片 {img_path}，已跳过插入。请确保图片位于 {script_dir} 目录下。")

        self.doc.add_page_break()  # 强制插入分页符，让后续的 Summary 报表独占新的一页

        all_names = self.df['Name'].astype(str).tolist()
        parents = sorted(list(set([n.split('_Parental_Murine')[0] for n in all_names if '_Parental_Murine' in n])))
        if not parents: parents = sorted(list(set([n.split('_')[0] for n in all_names])))

        # =========================================================================
        # 一、Summary 总体数据汇总
        # =========================================================================
        self.add_heading_custom('一、总体数据汇总 (Summary)', level=1)
        
        headers = [
            '变体\n编号', 'No', 'Name', 
            'VH\n突变', 'VL\n突变', 
            'VH Germline', 'VL Germline', 
            '人源化得分\n(Germline)', 'DRB1 Score\n(免疫风险)'
        ]
        table = self.doc.add_table(rows=1, cols=len(headers))
        table.style = 'Table Grid'
        table.autofit = False
        
        # 设置表头行高为精确的 0.85cm
        table.rows[0].height = Cm(0.85)
        table.rows[0].height_rule = WD_ROW_HEIGHT_RULE.EXACTLY

        widths = [Cm(1.4), Cm(2.0), Cm(7.5), Cm(1.0), Cm(1.0), Cm(3.2), Cm(3.2), Cm(2.5), Cm(2.5)]
        for i, width in enumerate(widths):
            table.columns[i].width = width

        hdr = table.rows[0].cells
        for i, t in enumerate(headers):
            hdr[i].width = widths[i]
            hdr[i].vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            run = hdr[i].paragraphs[0].add_run(t)
            self._set_font(run, bold=True, size=9)
            hdr[i].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER

        variant_counter = {}
        for _, df_row in self.df.iterrows():
            name = str(df_row['Name'])
            current_parent = None
            for p_name in parents:
                if name.startswith(p_name):
                    current_parent = p_name
                    break
            
            # 添加新行并严格锁定行高 0.85cm
            new_row = table.add_row()
            new_row.height = Cm(0.85)
            new_row.height_rule = WD_ROW_HEIGHT_RULE.EXACTLY
            cells = new_row.cells
            
            for idx in range(len(widths)): cells[idx].width = widths[idx]
            
            # 生成并缓存变体编号，以便在第三部分序列汇总中使用
            variant_label = ""
            if 'Parental_Murine' in name:
                variant_label = "原始" if self.is_vhh else "鼠源原始"
                cells[0].text = variant_label
                cells[3].text = "0"
                cells[4].text = "0"
            elif 'VH_Humanized_Original_VL_Humanized_Original' in name:
                # 💎 修复：专门剥离 VH_Humanized_Original_VL_Humanized_Original，阻止其进入变体编号计数器
                variant_label = "人源基线"
                cells[0].text = variant_label
                cells[3].text = "0"
                cells[4].text = "0"
            else:
                if current_parent not in variant_counter: variant_counter[current_parent] = 1
                else: variant_counter[current_parent] += 1
                variant_label = f"变体 {variant_counter[current_parent]}"
                cells[0].text = variant_label
                
                _, counts = parse_mutations_from_name(name)
                cells[3].text = str(counts['VH'])
                cells[4].text = str(counts['VL'])
            
            no_val = str(df_row.get('No', '')).replace('="', '').replace('"', '')
            cells[1].text = no_val
            
            formatted_name = name.replace('_', '_\u200B')
            cells[2].text = formatted_name
            
            cells[5].text = str(df_row.get('Heavy V Germline', 'NA'))
            cells[6].text = str(df_row.get('Light V Germline', 'NA'))
            
            germ_val = df_row.get('Germline Content', 'NA')
            if germ_val != 'NA':
                try: cells[7].text = f"{float(germ_val):.1%}"
                except: cells[7].text = str(germ_val)
            else: cells[7].text = "NA"
            
            ada_val = df_row.get('Global_DRB1_Score', 'NA')
            if ada_val != 'NA':
                try: cells[8].text = f"{float(ada_val):.2f}"
                except: cells[8].text = str(ada_val)
            else: cells[8].text = "NA"
            
            # 统一设置表体数据居中与字体
            for cell in cells:
                cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                for paragraph in cell.paragraphs:
                    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    for run in paragraph.runs:
                        self._set_font(run, size=8.5)

            # 💎 缓存给第三部分的序列汇总表格使用
            self.variant_data_for_summary.append({
                '变体编号': variant_label,
                'No': no_val,
                'Name': name,
                'VH': str(df_row.get('VH', 'NA')),
                'VL': str(df_row.get('VL', 'NA')) if not self.is_vhh else None
            })

        # =========================================================================
        # 二、详细分析
        # =========================================================================
        for p_idx, parent in enumerate(parents, 1):
            self.doc.add_page_break()
            # 💎 优化：去除了标题中多余的编号 1
            self.add_heading_custom(f'二、抗体家族分析: {parent}', level=1)
            
            p_data = self.df[self.df['Name'].str.startswith(parent, na=False)]
            murine_rows = p_data[p_data['Name'].str.contains('Parental_Murine', na=False)]
            
            murine_vh = "NA"
            murine_vl = "NA"
            
            if not murine_rows.empty:
                murine_row = murine_rows.iloc[0]
                murine_vh = str(murine_row['VH'])
                murine_vl = str(murine_row['VL'])
                
                title_text = '1. 原始序列 (VHH Sequences)' if self.is_vhh else '1. 鼠源原始序列 (Murine Sequences)'
                self.add_heading_custom(title_text, level=2)
                
                chains = ['VH'] if self.is_vhh else ['VH', 'VL']
                for chain in chains:
                    p_label = self.doc.add_paragraph()
                    run = p_label.add_run(f'>{murine_row["Name"]}_{chain}')
                    self._set_font(run, bold=True)
                    
                    p = self.doc.add_paragraph()
                    m_seq = murine_vh if chain == 'VH' else murine_vl
                    indices = self.cdr_indices.get(f"{parent} {chain}", {})
                    if not indices: indices = self.cdr_indices.get(murine_row['Name'], {})
                    self.add_murine_only_block(p, m_seq, cdr_indices=indices)

            self.add_heading_custom('2. 人源化变体比对 (Humanized Variants Analysis)', level=2)
            variants = p_data[~p_data['Name'].str.contains('Parental_Murine', na=False)]
            
            # 💎 修复：改用独立的变体计数器，遇到人源基线时打印特定标题且不占用变体编号
            v_counter = 1
            for _, v_row in variants.iterrows():
                v_name = str(v_row["Name"])
                
                if 'VH_Humanized_Original_VL_Humanized_Original' in v_name:
                    self.add_heading_custom(f'人源基线: {v_name}', level=3)
                else:
                    self.add_heading_custom(f'变体 {v_counter}: {v_name}', level=3)
                    v_counter += 1
                    
                parsed_muts, _ = parse_mutations_from_name(v_name)
                
                chains = ['VH'] if self.is_vhh else ['VH', 'VL']
                for chain in chains:
                    v_name_col = 'Heavy V Germline' if chain == 'VH' else 'Light V Germline'
                    j_name_col = 'Heavy J Germline' if chain == 'VH' else 'Light J Germline'
                    
                    current_v_name = str(v_row.get(v_name_col, 'NA'))
                    current_j_name = str(v_row.get(j_name_col, 'NA'))
                    
                    current_v_seq = self.imgt_db.get(current_v_name, "NA")
                    current_j_seq = self.imgt_db.get(current_j_name, "NA")
                    
                    current_g_seq = ""
                    if current_v_seq != "NA": current_g_seq += current_v_seq
                    if current_j_seq != "NA": current_g_seq += current_j_seq
                    if not current_g_seq: current_g_seq = "NA"
                    
                    current_q_seq = str(v_row.get(chain, "NA"))
                    current_m_seq = murine_vh if chain == 'VH' else murine_vl
                    
                    indices = self.cdr_indices.get(f"{parent} {chain}", {})
                    if not indices: indices = self.cdr_indices.get(v_name, {})
                    
                    p_label = self.doc.add_paragraph()
                    
                    target_m_name = "VHH" if self.is_vhh else "Murine"
                    run = p_label.add_run(f'[{chain} Chain Alignment vs Germline (V:{current_v_name}, J:{current_j_name}) & {target_m_name}]')
                    self._set_font(run, bold=True)
                    
                    p = self.doc.add_paragraph()
                    self.add_triple_alignment_block(p, current_q_seq, current_g_seq, current_m_seq, highlight_indices=parsed_muts.get(chain, []), cdr_indices=indices)

        # =========================================================================
        # 三、序列汇总 (新增)
        # =========================================================================
        self.doc.add_page_break()
        self.add_heading_custom('三、序列汇总 (Sequence Summary)', level=1)
        
        # 根据 VHH 或 mAb 动态设置表头
        seq_headers = ['变体编号', 'No', 'Name', 'VH'] if self.is_vhh else ['变体编号', 'No', 'Name', 'VH', 'VL']
        table_seq = self.doc.add_table(rows=1, cols=len(seq_headers))
        table_seq.style = 'Table Grid'
        table_seq.autofit = False
        
        # 💎 优化列宽：确保横向页面不越界，且序列部分获得最大宽度展示
        if self.is_vhh:
            seq_widths = [Cm(1.8), Cm(2.2), Cm(7.0), Cm(15.0)]
        else:
            seq_widths = [Cm(1.5), Cm(2.0), Cm(5.5), Cm(8.5), Cm(8.5)]
            
        for i, width in enumerate(seq_widths):
            table_seq.columns[i].width = width
            
        hdr_cells = table_seq.rows[0].cells
        for i, t in enumerate(seq_headers):
            hdr_cells[i].width = seq_widths[i]
            hdr_cells[i].vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            run = hdr_cells[i].paragraphs[0].add_run(t)
            self._set_font(run, bold=True, size=9)
            hdr_cells[i].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
            
        for v_data in self.variant_data_for_summary:
            row_cells = table_seq.add_row().cells
            for idx in range(len(seq_widths)): row_cells[idx].width = seq_widths[idx]
            
            row_cells[0].text = v_data['变体编号']
            row_cells[1].text = str(v_data['No'])
            row_cells[2].text = v_data['Name'].replace('_', '_\u200B')
            row_cells[3].text = v_data['VH']
            
            if not self.is_vhh:
                row_cells[4].text = v_data['VL']
                
            # 统一格式化：前面几列居中，序列列(VH/VL)左对齐且使用 Courier New 等宽字体
            for j, cell in enumerate(row_cells):
                cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                for paragraph in cell.paragraphs:
                    if j >= 3: # 序列列
                        paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
                        for run in paragraph.runs:
                            run.font.name = 'Courier New'
                            run.font.size = Pt(8) # 字号设小，防止换行太碎
                    else: # 基本信息列
                        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                        for run in paragraph.runs:
                            self._set_font(run, size=8.5)

        self.doc.save(self.output_path)


def main():
    parser = argparse.ArgumentParser(description="抗体人源化报告生成工具 (集成 IMGT 与极品排版)")
    parser.add_argument("--csv_file", default="TOP_8_DreamTeam_Report.csv", help="合并后的 CSV 文件路径")
    parser.add_argument("--report_txt", default="stage1_antibody_analysis_report_final.txt", help="AF3 报告文本路径")
    parser.add_argument("--imgt_dir", default="/share/users/zengxin/data/public_db/IMGT_germline/", help="IMGT 数据库目录")
    parser.add_argument("--output_docx", default="antibody_humanization_report_final.docx", help="输出的 Word 文件名")
    
    args = parser.parse_args()

    if not os.path.exists(args.csv_file):
        print(f"Error: 找不到合并后的 CSV 文件 {args.csv_file}")
        return

    print("[*] 正在解析 CDR 索引并生成 Word 报告...")
    df_merged = pd.read_csv(args.csv_file, dtype={'No': str})
    
    # 解析 CDR 和 IMGT 数据库
    cdr_indices = parse_report_for_indices(args.report_txt)
    imgt_db = load_imgt_database(args.imgt_dir)
    
    generator = AntibodyReportGenerator(df_merged, cdr_indices, imgt_db, args.output_docx)
    generator.generate()
    print(f"[+] 任务圆满完成！已生成精美排版文档: {args.output_docx}")

if __name__ == "__main__":
    main()