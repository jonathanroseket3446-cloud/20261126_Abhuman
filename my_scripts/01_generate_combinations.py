#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
抗体人源化分析与饱和回复突变生成工具 (Antibody Master Processor)
脚本版本: V17.0 (AlphaFold3 JSON Engine Edition - 纯净覆写与全局定序版)
=========================================================================================

【 📖 核心功能与使用帮助 】

此脚本是流水线的最上游数据源，负责解析比对文件，圈定靶点，并生成所需的突变组合序列。

运行命令示例：
    python 01_generate_combinations.py alignment_input.txt \
        --mode all \
        --limit 500 \
        --run_type k_point_explore \
        --max_k 3

【 👑 V17.0 核心战略升级 (AF3 大一统) 】：
1. 【底层 JSON 换血】：摒弃分散的 FASTA 输出，直接原生封装 `dialect: alphafold3` 协议的 JSON 阵列。
2. 【智能单双链适配】：继承强大的 VHH/VHVL 探针，自动适配单体 (链 A) 或复合物 (链 A+B)。
3. 【防幽灵污染机制】：每次运行前，自动侦测并彻底清空 `stage1_af3_json` 目录，防止旧数据污染。
4. 【全局绝对定序】：突变深度从小到大 -> 先重链后轻链 -> 物理位置从小到大，
   锁定 9 位数文件名的绝对唯一性，完美配合下游的缓存穿透与 MSA 窃取。
=========================================================================================
"""

import os
import re
import itertools
import sys
import csv
import argparse
import shutil
import json  # <--- V17.0 新增: 用于生成 AlphaFold3 配置文件
from Bio.SeqUtils.ProtParam import ProteinAnalysis

# =========================================================================
# 1. 序列解析与特征提取引擎
# =========================================================================

def analyze_chain_detailed(name, orig_seq, diff_line, hum_seq, feat_line, mode="all"):
    """
    深度解析抗体单链（VH或VL）的结构特征与突变位点。
    """
    if not hum_seq or hum_seq == "NA" or not orig_seq or orig_seq == "NA":
        return {
            "name": name or "Empty", "hum_seq": "NA", "orig_seq": "NA",
            "vernier": [], "cdrs": [], "cdr_adj": {k: [] for k in ["L1", "L2", "L3", "R1", "R2", "R3"]},
            "vernier_adj": {k: [] for k in ["L1", "L2", "L3", "R1", "R2", "R3"]},
            "none_cdr_vernier": [], "none_all": [], "mutations_all": [], "target_mutations": []
        }

    seq_len = len(hum_seq)
    
    def get_aa_label(idx):
        """生成氨基酸展示标签，格式：人源化AA + 位置 + 原始AA (如 Q1E)"""
        if 0 <= idx < seq_len and idx < len(orig_seq):
            return f"{hum_seq[idx]}{idx+1}{orig_seq[idx]}"
        return None

    # --- 1.1 结构区域识别 ---
    cdr_regions = []
    for match in re.finditer(r'\^+', feat_line):
        cdr_regions.append((match.start(), match.end()))
    
    vernier_indices = [i for i, char in enumerate(feat_line) if char == '°']
    
    cdr_adj = {f"L{i}": set() for i in range(1, 4)}
    cdr_adj.update({f"R{i}": set() for i in range(1, 4)})
    vernier_adj = {f"L{i}": set() for i in range(1, 4)}
    vernier_adj.update({f"R{i}": set() for i in range(1, 4)})

    for start, end in cdr_regions:
        for i in range(1, 4):
            if start - i >= 0: cdr_adj[f"L{i}"].add(start - i)
            if end + i - 1 < seq_len: cdr_adj[f"R{i}"].add(end + i - 1)

    for v_idx in vernier_indices:
        for i in range(1, 4):
            if v_idx - i >= 0: vernier_adj[f"L{i}"].add(v_idx - i)
            if v_idx + i < seq_len: vernier_adj[f"R{i}"].add(v_idx + i)

    key_indices = set(vernier_indices)
    for s in cdr_adj.values(): key_indices.update(s)
    for s in vernier_adj.values(): key_indices.update(s)

    all_special_indices = key_indices.copy()
    for start, end in cdr_regions:
        all_special_indices.update(range(start, end))

    # --- 1.2 突变位点分析与靶点筛选 ---
    target_mutations = []
    mutations_all = []
    for idx in range(seq_len):
        diff = diff_line[idx] if idx < len(diff_line) else " "
        if diff in ['+', '.']:
            label = get_aa_label(idx)
            m_type = "plus" if diff == "+" else "dot"
            categories = []
            if idx in vernier_indices: categories.append("vernier")
            for i in range(1, 4):
                if idx in cdr_adj[f"L{i}"]: categories.append(f"cdr_L{i}")
                if idx in cdr_adj[f"R{i}"]: categories.append(f"cdr_R{i}")
                if idx in vernier_adj[f"L{i}"]: categories.append(f"vernier_L{i}")
                if idx in vernier_adj[f"R{i}"]: categories.append(f"vernier_R{i}")
            
            is_key_area = (idx in key_indices)
            if not categories and idx not in all_special_indices:
                categories.append("other")
            
            mut_info = {
                "label": label, "type": m_type, "categories": categories, 
                "pos": idx, "orig_aa": orig_seq[idx]
            }
            mutations_all.append(mut_info)
            
            if label is not None and hum_seq[idx] != orig_seq[idx]:
                if mode == "dot":
                    if is_key_area and diff == '.': target_mutations.append(mut_info)
                elif mode == "plus":
                    if is_key_area and diff == '+': target_mutations.append(mut_info)
                elif mode == "both":
                    if is_key_area: target_mutations.append(mut_info)
                elif mode == "all":
                    target_mutations.append(mut_info)

    return {
        "name": name,
        "hum_seq": hum_seq,
        "orig_seq": orig_seq,
        "vernier": [get_aa_label(i) for i in vernier_indices],
        "cdrs": [[get_aa_label(i) for i in range(start, end)] for start, end in cdr_regions],
        "cdr_adj": {k: [get_aa_label(i) for i in sorted(list(v))] for k, v in cdr_adj.items()},
        "vernier_adj": {k: [get_aa_label(i) for i in sorted(list(v))] for k, v in vernier_adj.items()},
        "none_cdr_vernier": [get_aa_label(i) for i in range(seq_len) if i not in set(vernier_indices) and not any(start <= i < end for start, end in cdr_regions)],
        "none_all": [get_aa_label(i) for i in range(seq_len) if i not in all_special_indices],
        "mutations_all": mutations_all,
        "target_mutations": target_mutations
    }


def predict_n_glycosylation_sites(sequence):
    """提取 N-糖基化基序作为成药性拦截标准"""
    glycosylation_sites = []
    if not sequence or sequence == "NA": return []
    for match in re.finditer(r'N[^P][ST]', sequence):
        position = match.start() + 1
        residue = sequence[match.start():match.start()+3]
        glycosylation_sites.append(f'{position}({residue})')
    return glycosylation_sites


def analyze_physicochemical(sequence):
    """评估抗体序列的基础理化性质与可开发性指标"""
    if not sequence or sequence == "NA":
        return {
            'Length': "NA", 'MW': "NA", 'pI': "NA", 'GRAVY': "NA",
            'Instability': "NA", 'Charge_pH7.4': "NA", 'Glyco_Count': "NA", 'Glyco_Sites': "NA"
        }
    try:
        analyzed_seq = ProteinAnalysis(sequence)
        glycosylation_sites = predict_n_glycosylation_sites(sequence)
        return {
            'Length': len(sequence),
            'MW': round(analyzed_seq.molecular_weight(), 2),
            'pI': round(analyzed_seq.isoelectric_point(), 2),
            'GRAVY': round(analyzed_seq.gravy(), 3),
            'Instability': round(analyzed_seq.instability_index(), 2),
            'Charge_pH7.4': round(analyzed_seq.charge_at_pH(7.4), 2),
            'Glyco_Count': len(glycosylation_sites),
            'Glyco_Sites': ", ".join(glycosylation_sites) if glycosylation_sites else "None"
        }
    except:
        return {
            'Length': len(sequence), 'MW': "Error", 'pI': "Error", 'GRAVY': "Error",
            'Instability': "Error", 'Charge_pH7.4': "Error", 'Glyco_Count': "Error", 'Glyco_Sites': "Error"
        }


# =========================================================================
# 2. 突变构建学引擎
# =========================================================================

def generate_combinations(hum_seq, muts, limit=500, type="combination"):
    """基于单链提取全组合或单点突变积木块"""
    if not hum_seq or hum_seq == "NA":
        return ["NA"], ["NA"], 0
    combos = [hum_seq]
    labels = ["Humanized_Original"]
    count = 0
    if type == "single":
        theoretical_total = len(muts)
        for m in muts:
            count += 1
            if count > limit: break
            seq_list = list(hum_seq)
            seq_list[m['pos']] = m['orig_aa']
            combos.append("".join(seq_list))
            labels.append(m['label'])
    else:
        theoretical_total = 2 ** len(muts)
        for r in range(1, len(muts) + 1):
            for combo in itertools.combinations(muts, r):
                count += 1
                if count >= limit: break
                seq_list = list(hum_seq)
                lbls = []
                for m in combo:
                    seq_list[m['pos']] = m['orig_aa']
                    lbls.append(m['label'])
                combos.append("".join(seq_list))
                labels.append("_".join(lbls))
            if count >= limit: break
    return combos, labels, theoretical_total

def generate_k_point_combinations(vh_seq_base, vl_seq_base, vh_mut_pool, vl_mut_pool, max_k=3):
    """
    跨链合并突变池，生成 1 到 max_k 点的全局饱和组合回复突变序列。
    用于投喂给 Stage 2 形成 MBE 物理引力场。
    """
    global_pool = [('VH', m['pos'], m['orig_aa'], m['label']) for m in vh_mut_pool] + \
                  [('VL', m['pos'], m['orig_aa'], m['label']) for m in vl_mut_pool]
    
    generated_variants = []
    vh_list_base = list(vh_seq_base) if vh_seq_base != "NA" else []
    vl_list_base = list(vl_seq_base) if vl_seq_base != "NA" else []
    
    for k in range(1, max_k + 1):
        for combo in itertools.combinations(global_pool, k):
            curr_vh = vh_list_base[:]
            curr_vl = vl_list_base[:]
            vh_lbls = []
            vl_lbls = []
            
            for chain, idx, mut_aa, label in combo:
                if chain == 'VH':
                    curr_vh[idx] = mut_aa
                    vh_lbls.append(label)
                elif chain == 'VL':
                    curr_vl[idx] = mut_aa
                    vl_lbls.append(label)
            
            vhl = "_".join(vh_lbls) if vh_lbls else "Humanized_Original"
            vll = "_".join(vl_lbls) if vl_lbls else "Humanized_Original"
            
            generated_variants.append({
                'vh_seq': "".join(curr_vh) if curr_vh else "NA",
                'vl_seq': "".join(curr_vl) if curr_vl else "NA",
                'vh_label': vhl,
                'vl_label': vll
            })
            
    return generated_variants


def load_selected_sites(file_path):
    """允许用户干预：读取人工指定的高优位点"""
    sites_dict = {}
    if not os.path.exists(file_path):
        print(f"警告: 未找到 {file_path} 文件。")
        return sites_dict
    with open(file_path, 'r') as f:
        for line in f:
            line = line.strip()
            if not line: continue
            parts = line.split(':')
            if len(parts) == 3:
                base, c_type, label = parts
                if base not in sites_dict: sites_dict[base] = {'VH': [], 'VL': []}
                sites_dict[base][c_type].append(label)
    return sites_dict


# =========================================================================
# 3. 🎯 全局绝对定序枢纽 (The Global Deterministic Sorting Engine)
# =========================================================================

def variant_sort_key(var):
    """
    多主键定序防爆算法：用于全局规范任何模式下生成的突变序列的先后次序。
    保障流水线在不同机器、多次运行下，产生的 No 编号与特征 100% 死锁一致。
    """
    vh_lbl = var['vh_lbl']
    vl_lbl = var['vl_lbl']
    
    # 剥离 "Humanized_Original" 占位符，转换为纯突变 List
    vh_muts = vh_lbl.split('_') if vh_lbl and vh_lbl != "Humanized_Original" else []
    vl_muts = vl_lbl.split('_') if vl_lbl and vl_lbl != "Humanized_Original" else []
    
    # 过滤空字符串防错
    vh_muts = [m for m in vh_muts if m]
    vl_muts = [m for m in vl_muts if m]
    
    # 主键 1: 突变总数 K 值从小到大 (K=1 优先排在 K=2 前面)
    k_val = len(vh_muts) + len(vl_muts)
    
    # 主键 2: 重链 (VH) 优先。为了让重链突变多的排在前面，我们取其负值。
    vh_k = len(vh_muts)
    
    # 主键 3 & 4: 物理空间位置从小到大
    def extract_pos(mut_str):
        nums = re.findall(r'\d+', mut_str)
        return int(nums[0]) if nums else 0
        
    vh_pos = tuple(sorted([extract_pos(m) for m in vh_muts]))
    vl_pos = tuple(sorted([extract_pos(m) for m in vl_muts]))
    
    # 返回构建好的多维比较元组
    return (k_val, -vh_k, vh_pos, vl_pos, vh_lbl, vl_lbl)


# =========================================================================
# 4. 主控管道流
# =========================================================================

def main():
    parser = argparse.ArgumentParser(
        description="抗体人源化深度分析与饱和回复突变生成工具 (V17.0 AlphaFold3 JSON Engine)",
        formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument("input", help="输入的抗体序列比令人文件 (txt 格式)")
    parser.add_argument("-m", "--mode", choices=["dot", "plus", "both", "all"], default="all",
                        help="回复突变筛选模式 (默认: all)")
    parser.add_argument("-l", "--limit", type=int, default=500, 
                        help="每个链的最大回复组合上限 (默认: 500)")
    parser.add_argument("--run_type", choices=["single", "combination", "single_combination", "k_point_explore"], default="single",
                        help="生成模式: single (单点), combination (全组合), single_combination (读取位点全组合), k_point_explore (跨链1-k点探索)")
    parser.add_argument("--max_k", type=int, default=3, 
                        help="k_point_explore 模式下的最大组合突变数 (默认: 3)")
    parser.add_argument("--sites_file", default="stage1_selected_sites.txt", help="single_combination 模式下读取的位点文件 (默认: stage1_selected_sites.txt)")
    
    args = parser.parse_args()

    if not os.path.exists(args.input):
        print(f"错误: 找不到输入文件 {args.input}")
        return

    with open(args.input, 'r') as f:
        lines = [line.strip('\n') for line in f.readlines()]

    # 抽取比对基底块
    chain_blocks = []
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line: i += 1; continue
        if " VH" in line or " VL" in line:
            if i + 4 < len(lines):
                name = line
                orig_seq = lines[i+1].strip()
                diff_line = lines[i+2]
                hum_seq = lines[i+3].strip()
                feat_line = lines[i+4]
                base = re.split(r' VH| VL', name)[0]
                chain_type = "VH" if " VH" in name else "VL"
                chain_blocks.append({
                    "base": base, "type": chain_type, "name": name,
                    "orig": orig_seq, "diff": diff_line, "hum": hum_seq, "feat": feat_line
                })
                i += 5; continue
        i += 1

    external_sites = {}
    if args.run_type == "single_combination":
        external_sites = load_selected_sites(args.sites_file)

    antibody_pairs = []
    processed_bases = []
    selected_sites_lines = []

    for block in chain_blocks:
        base = block["base"]
        if base in processed_bases: continue
        
        vh_data = next((b for b in chain_blocks if b["base"] == base and b["type"] == "VH"), None)
        vl_data = next((b for b in chain_blocks if b["base"] == base and b["type"] == "VL"), None)
        
        vh = analyze_chain_detailed(vh_data["name"], vh_data["orig"], vh_data["diff"], vh_data["hum"], vh_data["feat"], mode=args.mode)
        if vl_data:
            vl = analyze_chain_detailed(vl_data["name"], vl_data["orig"], vl_data["diff"], vl_data["hum"], vl_data["feat"], mode=args.mode)
        else:
            vl = analyze_chain_detailed(f"{base} VL (Empty)", "NA", "NA", "NA", "NA", mode=args.mode)
            
        prefix = base.split(' ')[0]
        if args.run_type == "single_combination" and prefix in external_sites:
            target_vh_labels = external_sites[prefix].get('VH', [])
            target_vl_labels = external_sites[prefix].get('VL', [])
            vh['target_mutations'] = [m for m in vh['mutations_all'] if m['label'] in target_vh_labels]
            vl['target_mutations'] = [m for m in vl['mutations_all'] if m['label'] in target_vl_labels]

        antibody_pairs.append((vh, vl))
        processed_bases.append(base)

        for m in vh['target_mutations']:
            if m['label']: selected_sites_lines.append(f"{prefix}:VH:{m['label']}")
        for m in vl['target_mutations']:
            if m['label']: selected_sites_lines.append(f"{prefix}:VL:{m['label']}")

    # 强制覆盖模式写入文本文件
    if args.run_type != "single_combination":
        with open("stage1_selected_sites.txt", "w") as f:
            f.write("\n".join(selected_sites_lines) + "\n")

    # --- 1. 生成详细结构分析报告 (直接继承原有逻辑) ---
    report_lines = []
    for vh, vl in antibody_pairs:
        for res in [vh, vl]:
            if res['hum_seq'] == "NA": continue
            report_lines.append(f"抗体名称: {res['name']}")
            report_lines.append("-" * 60)
            report_lines.append(f"Vernier 氨基酸: {', '.join([x for x in res['vernier'] if x])}")
            for idx, cdr in enumerate(res['cdrs']):
                report_lines.append(f"CDR{idx+1} 氨基酸: {', '.join([x for x in cdr if x])}")
            for j in range(1, 4): report_lines.append(f"CDR 左侧{j}位氨基酸: {', '.join([x for x in res['cdr_adj'][f'L{j}'] if x])}")
            for j in range(1, 4): report_lines.append(f"CDR 右侧{j}位氨基酸: {', '.join([x for x in res['cdr_adj'][f'R{j}'] if x])}")
            for j in range(1, 4): report_lines.append(f"Vernier 左侧{j}位氨基酸: {', '.join([x for x in res['vernier_adj'][f'L{j}'] if x])}")
            for j in range(1, 4): report_lines.append(f"Vernier 右侧{j}位氨基酸: {', '.join([x for x in res['vernier_adj'][f'R{j}'] if x])}")
            report_lines.append(f"非 CDR 和 Vernier 氨基酸: {', '.join([x for x in res['none_cdr_vernier'] if x])}")
            report_lines.append(f"非 CDR 和 Vernier 和 CDR左右侧各3位 和 Vernier左右侧各3位氨基酸: {', '.join([x for x in res['none_all'] if x])}")
            report_lines.append("=" * 20 + " 突变细分统计 " + "=" * 20)
            def get_muts(cat, m_type, m_list):
                return [m['label'] for m in m_list if cat in m['categories'] and m['type'] == m_type and m['label'] is not None and m['label'][0] != m['label'][-1]]
            report_lines.append(f"Vernier 且为 '+' 的位点: {', '.join(get_muts('vernier', 'plus', res['mutations_all'])) or '无'}")
            report_lines.append(f"Vernier 且为 '.' 的位点: {', '.join(get_muts('vernier', 'dot', res['mutations_all'])) or '无'}")
            for side in ['L', 'R']:
                for j in range(1, 4):
                    label = "左" if side == 'L' else "右"
                    report_lines.append(f"CDR {label}侧{j}位且为 '+' 的位点: {', '.join(get_muts(f'cdr_{side}{j}', 'plus', res['mutations_all'])) or '无'}")
            for side in ['L', 'R']:
                for j in range(1, 4):
                    label = "左" if side == 'L' else "右"
                    report_lines.append(f"CDR {label}侧{j}位且为 '.' 的位点: {', '.join(get_muts(f'cdr_{side}{j}', 'dot', res['mutations_all'])) or '无'}")
            for side in ['L', 'R']:
                for j in range(1, 4):
                    label = "左" if side == 'L' else "右"
                    report_lines.append(f"Vernier {label}侧{j}位且为 '+' 的位点: {', '.join(get_muts(f'vernier_{side}{j}', 'plus', res['mutations_all'])) or '无'}")
            for side in ['L', 'R']:
                for j in range(1, 4):
                    label = "左" if side == 'L' else "右"
                    report_lines.append(f"Vernier {label}侧{j}位且为 '.' 的位点: {', '.join(get_muts(f'vernier_{side}{j}', 'dot', res['mutations_all'])) or '无'}")
            report_lines.append(f"非上述突变且为 '+' 的位点: {', '.join(get_muts('other', 'plus', res['mutations_all'])) or '无'}")
            report_lines.append(f"非上述突变且为 '.' 的位点: {', '.join(get_muts('other', 'dot', res['mutations_all'])) or '无'}")
            report_lines.append("\n")

    # 强制覆盖模式
    with open("stage1_antibody_analysis_report_final.txt", "w") as f:
        f.write("\n".join(report_lines))

    # --- 2. 核心大重构：解耦生成与写入，执行【全局绝对定序】与【AF3 JSON 换装】 ---
    csv_data = []
    fasta_lines = []
    summary_lines = []
    global_no = 1
    current_dir = os.getcwd()
    
    # 💎 升级为 AF3 专属的 JSON 下发目录
    af3_json_dir = os.path.join(current_dir, "stage1_af3_json")
    
    # 防幽灵污染机制：检测到目录存在则连根拔起，重新创建纯净目录
    if os.path.exists(af3_json_dir):
        print(f"[*] 侦测到旧目录 {af3_json_dir}，正在执行彻底清空以防幽灵文件污染...")
        shutil.rmtree(af3_json_dir)
    os.makedirs(af3_json_dir)

    for vh_res, vl_res in antibody_pairs:
        base_name = vh_res['name'].split(' ')[0]
        
        # 定义一个统一下发存盘的兵工厂辅助函数
        def save_entry(no, name, vh_seq, vl_seq):
            nonlocal global_no
            if vh_seq != "NA": vh_seq = vh_seq.replace("-", "")
            if vl_seq != "NA": vl_seq = vl_seq.replace("-", "")

            # 直接生成 Excel 保护公式格式
            no_str_csv = f'="{no:09d}"'
            clean_no = f"{no:09d}"
            
            vh_pi = analyze_physicochemical(vh_seq)
            vl_pi = analyze_physicochemical(vl_seq)
            csv_vh = (vh_seq if vh_seq != "NA" else "")
            csv_vl = (vl_seq if vl_seq != "NA" else "")
            
            row_data = [no_str_csv, name, csv_vh, csv_vl]
            for p in vh_pi.values(): row_data.append(p)
            for p in vl_pi.values(): row_data.append(p)
            csv_data.append(row_data)
            
            # 兼容保留全局的组合大 FASTA 文件备份 (供人工查阅核对)
            fasta_entry = f">{clean_no}_{name}_VH\n{vh_seq}\n"
            if vl_seq != "NA": fasta_entry += f">{clean_no}_{name}_VL\n{vl_seq}\n"
            fasta_lines.append(fasta_entry.strip())
            
            # --- 💎 V17.0 换装: 动态生成 AlphaFold3 标准 JSON 配置 ---
            af3_seqs = []
            
            # 动态适配单双链：若存在 VH，赋予链 A
            if vh_seq != "NA" and vh_seq: 
                af3_seqs.append({"protein": {"id": ["A"], "sequence": vh_seq, "modifications": []}})
            # 若存在 VL，赋予链 B (完美兼容 VHH)
            if vl_seq != "NA" and vl_seq: 
                af3_seqs.append({"protein": {"id": ["B"], "sequence": vl_seq, "modifications": []}})

            af3_data = {
                "name": f"{clean_no}_{name}",
                "modelSeeds": [1],
                "sequences": af3_seqs,
                "bondedAtomPairs": [],
                "dialect": "alphafold3",
                "version": 1
            }
            
            # 以 9 位数严格定序文件名，强制覆写保存 JSON
            with open(os.path.join(af3_json_dir, f"{clean_no}_{name}.json"), "w") as sf: 
                json.dump(af3_data, sf, indent=2)
                
            global_no += 1

        # ---------------------------------------------------------
        # A. 永远锁定序列 1 号：Parental/Murine (野生型基线)
        # ---------------------------------------------------------
        save_entry(global_no, f"{base_name}_Parental_Murine", vh_res['orig_seq'], vl_res['orig_seq'])
        
        # ---------------------------------------------------------
        # B. 永远锁定序列 2 号：Humanized_Original (纯净框架)
        # ---------------------------------------------------------
        save_entry(global_no, f"{base_name}_VH_Humanized_Original_VL_Humanized_Original", vh_res['hum_seq'], vl_res['hum_seq'])
        
        # ---------------------------------------------------------
        # C. 启动缓存池，积攒所有的生成突变
        # ---------------------------------------------------------
        variants_pool = []

        if args.run_type == "k_point_explore":
            k_variants = generate_k_point_combinations(
                vh_res['hum_seq'], vl_res['hum_seq'], 
                vh_res['target_mutations'], vl_res['target_mutations'], 
                max_k=args.max_k
            )
            for var in k_variants:
                variants_pool.append({
                    'vh_seq': var['vh_seq'], 'vl_seq': var['vl_seq'],
                    'vh_lbl': var['vh_label'], 'vl_lbl': var['vl_label']
                })
                
            summary_lines.append(f"抗体对: {base_name} [模式: {args.mode}, 类型: {args.run_type}, max_k: {args.max_k}]")
            summary_lines.append(f"  全局筛选位点总数: {len(vh_res['target_mutations']) + len(vl_res['target_mutations'])}")
            summary_lines.append(f"  跨链组合后总序列数(不含Original): {len(k_variants)}")
            summary_lines.append("-" * 40)
            
        else:
            gen_type = "combination" if args.run_type == "single_combination" else args.run_type
            vh_combos, vh_lbls, vh_theo = generate_combinations(vh_res['hum_seq'], vh_res['target_mutations'], limit=args.limit, type=gen_type)
            vl_combos, vl_lbls, vl_theo = generate_combinations(vl_res['hum_seq'], vl_res['target_mutations'], limit=args.limit, type=gen_type)
            
            summary_lines.append(f"抗体对: {base_name} [模式: {args.mode}, 类型: {args.run_type}]")
            summary_lines.append(f"  VH 筛选位点数: {len(vh_res['target_mutations'])} (理论组合: {vh_theo}, 实际提取: {len(vh_combos)})")
            summary_lines.append(f"  VL 筛选位点数: {len(vl_res['target_mutations'])} (理论组合: {vl_theo}, 实际提取: {len(vl_combos)})")
            
            if args.run_type == "single":
                for vhs, vhl in zip(vh_combos, vh_lbls):
                    if vhl == "Humanized_Original": continue
                    variants_pool.append({'vh_seq': vhs, 'vl_seq': vl_combos[0], 'vh_lbl': vhl, 'vl_lbl': vl_lbls[0]})
                for vls, vll in zip(vl_combos, vl_lbls):
                    if vll == "Humanized_Original": continue
                    variants_pool.append({'vh_seq': vh_combos[0], 'vl_seq': vls, 'vh_lbl': vh_lbls[0], 'vl_lbl': vll})
            else:
                pair_count = len(vh_combos) * len(vl_combos)
                summary_lines.append(f"  配对后总序列数(含Original): {pair_count}")
                for (vhs, vhl), (vls, vll) in itertools.product(zip(vh_combos, vh_lbls), zip(vl_combos, vl_lbls)):
                    if vhl == "Humanized_Original" and vll == "Humanized_Original": continue
                    variants_pool.append({'vh_seq': vhs, 'vl_seq': vls, 'vh_lbl': vhl, 'vl_lbl': vll})
            summary_lines.append("-" * 40)

        # ---------------------------------------------------------
        # D. 执行多主键【全局绝对定序】
        # ---------------------------------------------------------
        def variant_sort_key_internal(var):
            vh_lbl = var['vh_lbl']
            vl_lbl = var['vl_lbl']
            vh_muts = [m for m in (vh_lbl.split('_') if vh_lbl and vh_lbl != "Humanized_Original" else []) if m]
            vl_muts = [m for m in (vl_lbl.split('_') if vl_lbl and vl_lbl != "Humanized_Original" else []) if m]
            
            k_val = len(vh_muts) + len(vl_muts)
            vh_k = len(vh_muts)
            
            def extract_pos(mut_str):
                nums = re.findall(r'\d+', mut_str)
                return int(nums[0]) if nums else 0
                
            vh_pos = tuple(sorted([extract_pos(m) for m in vh_muts]))
            vl_pos = tuple(sorted([extract_pos(m) for m in vl_muts]))
            
            return (k_val, -vh_k, vh_pos, vl_pos, vh_lbl, vl_lbl)

        variants_pool.sort(key=variant_sort_key_internal)
        
        # ---------------------------------------------------------
        # E. 定序完毕，依次注入流水号并释放存盘
        # ---------------------------------------------------------
        for var in variants_pool:
            if var['vh_lbl'] == "Humanized_Original" and var['vl_lbl'] == "Humanized_Original":
                continue
            full_name = f"{base_name}_VH_{var['vh_lbl']}_VL_{var['vl_lbl']}"
            save_entry(global_no, full_name, var['vh_seq'], var['vl_seq'])

    # --- 3. CSV 写出 (强制覆写) ---
    headers = ["No", "Name", "VH", "VL"]
    pi_names = ['Length', 'MW', 'pI', 'GRAVY', 'Instability', 'Charge_pH7.4', 'Glyco_Count', 'Glyco_Sites']
    for p in pi_names: headers.append(f"VH_{p}")
    for p in pi_names: headers.append(f"VL_{p}")
    
    with open("stage1_antibody_combinations.csv", "w", newline='', encoding='utf-8-sig') as f:
        writer = csv.writer(f)
        writer.writerow(headers)
        writer.writerows(csv_data)
        
    with open("stage1_antibody_combinations.fasta", "w") as f: 
        f.write("\n".join(fasta_lines))
    with open("stage1_targeted_mutation_summary.txt", "w") as f: 
        f.write("\n".join(summary_lines))

    print(f"\n[+] 处理完成！模式: {args.mode}, 类型: {args.run_type}")
    if args.run_type == "single_combination": print(f"    已从 {args.sites_file} 加载位点并进行全组合回复。")
    elif args.run_type == "k_point_explore": print(f"    已完成全局 1 到 {args.max_k} 点饱合组合生成！")
    else: print(f"    单点突变位点记录已保存至: stage1_selected_sites.txt")
    print(f"[*] AF3 JSON 切片文件已纯净下发至目录 (旧文件已清空): {af3_json_dir}")
    print(f"[*] 【V17.0 JSON 纯净版】: 全局绝对定序与 AF3 JSON 封装已生效，完美对接预测引擎！")

if __name__ == "__main__":
    main()