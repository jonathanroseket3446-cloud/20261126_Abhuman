#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
项目名称: AI-Driven Antibody Humanization - Stage 1 & 2
脚本名称: 03_analyze_af3_structures.py (AlphaFold3 结构特征与置信度并发提取引擎)
脚本版本: V17.0 (AlphaFold3 Confidence Extraction Edition - 纯物理与智能置信度版)
作者: AI & Zengxin
=========================================================================================

【 📖 核心功能与使用帮助 】

此脚本用于批量解析 AlphaFold3 生成的 PDB 结构 (由 10 脚本转换归档)。
在保留 100% 原生 RMSD 与 DockQ 纯物理 3D 对齐引擎的基础上，动态嗅探 AF3 置信度。

运行命令示例 (可由 Slurm 自动调用)：
    python 03_analyze_af3_structures.py ./stage1_af3_final_pdb \
        --csv ./stage1_antibody_combinations.csv \
        --report ./stage1_antibody_analysis_report_final.txt \
        --output ./stage1_af3_structure_analysis.csv \
        --threads 64

【 👑 V17.0 核心战略升级 (AF3 大一统) 】：
1. 【置信度动态换血 (核心)】：彻底剔除 pError！引入智能嗅探机制，直接读取 AF3 输出的 
   `*_summary_confidences.json`。
2. 【智能单双链分轨】：利用探针动态判断，如果是纳米抗体 (VHH)，则提取 `pTM` (全局折叠)；
   如果是标准抗体 (VH/VL)，则提取 `ipTM` (界面咬合)。两者统一挂载到 `AF3_Score` 列。
3. 【物理引力场坚守】：原有的 DockQ 调用与多层级 FR/CDR Cα 原子 RMSD 对齐矩阵零修改，
   为下游的 06 脚本提供极其纯净、未经模型偏见污染的绝对物理坐标特征。
=========================================================================================
"""

import os
import sys
import re
import pandas as pd
import numpy as np
import argparse
import json  # <--- V17.0 新增: 解析 AF3 置信度
from pathlib import Path
from multiprocessing import Pool, cpu_count
from Bio import PDB
from Bio.PDB import Superimposer
import subprocess
import warnings

# 忽略 Biopython 解析 PDB 时的断链警告
warnings.filterwarnings("ignore", category=PDB.PDBExceptions.PDBConstructionWarning)

EPSILON = 1e-6

# =========================================================================
# 1. 序列区间解析与链嗅探模块
# =========================================================================

def get_chain_ids(structure):
    """提取结构中所有链的 ID 并拼接为字符串 (用于 DockQ 动态映射)"""
    return "".join([chain.id for chain in structure.get_chains()])

def parse_report_for_indices(report_path):
    """
    解析 01 脚本生成的分析报告，提取每条序列真实的 CDR 和 FR 区段索引。
    这是实现极其精准的“局部 RMSD 对齐”的基石。
    """
    if not os.path.exists(report_path): 
        print(f"[!] 警告: 未找到报告文件 {report_path}，无法执行精准 CDR 截取。")
        return {}
        
    with open(report_path, 'r', encoding='utf-8') as f: 
        content = f.read()
        
    antibody_blocks = re.split(r'抗体名称: ', content)[1:]
    all_indices = {}
    
    for block in antibody_blocks:
        lines = block.strip().split('\n')
        if not lines: continue
        header = lines[0].strip()
        indices = {}
        for line in lines:
            m = re.search(r'(CDR[123]) 氨基酸:', line)
            if m:
                cdr_type = m.group(1)
                nums = [int(n) for n in re.findall(r'[A-Z](\d+)[A-Z]', line)]
                if nums: 
                    # 转换为 0-based 索引
                    indices[cdr_type] = (min(nums) - 1, max(nums) - 1)
        all_indices[header] = indices
    return all_indices

def get_14_regions(seq, cdr_indices):
    """将全长序列精准切割为 FR1, CDR1, FR2, CDR2, FR3, CDR3, FR4 七个特征区段"""
    if not seq or pd.isna(seq) or seq == "NA" or seq == "":
        return {f'FR{i}': "" for i in range(1, 5)} | {f'CDR{i}': "" for i in range(1, 4)}
        
    regions = {}
    curr = 0
    seq_len = len(seq)
    
    for i in range(1, 4):
        cdr_key = f'CDR{i}'
        fr_key = f'FR{i}'
        if cdr_key in cdr_indices:
            s, e = cdr_indices[cdr_key]
            s = max(0, min(s, seq_len))
            e = max(0, min(e, seq_len - 1))
            regions[fr_key] = seq[curr:s]
            regions[cdr_key] = seq[s:e+1]
            curr = e + 1
        else:
            regions[fr_key] = ""
            regions[cdr_key] = ""
            
    regions['FR4'] = seq[curr:] if curr < seq_len else ""
    return regions

# =========================================================================
# 2. 3D 结构运算核心
# =========================================================================

def calculate_rmsd(atoms1, atoms2):
    """底层数学计算：计算两组原子坐标的均方根偏差 (RMSD)"""
    if not atoms1 or not atoms2 or len(atoms1) != len(atoms2) or len(atoms1) == 0: 
        return 0.0000
    c1 = np.array([a.get_coord() for a in atoms1])
    c2 = np.array([b.get_coord() for b in atoms2])
    rmsd_val = np.sqrt(np.mean(np.sum((c1 - c2)**2, axis=1)))
    return round(rmsd_val, 4) if rmsd_val >= EPSILON else 0.0000

def process_row(args):
    """
    单条序列处理引擎 (适配多进程并发)：
    1. 动态嗅探并提取 AF3 置信度 (pTM/ipTM)。
    2. 计算 RMSD (FR区骨架对齐，CDR区计算位移)。
    3. 计算 DockQ (调取外部指令评估抗体界面)。
    """
    row, pdb_dir, templates, all_cdr_indices = args
    name = str(row['Name'])
    vh_seq = str(row.get('VH', ""))
    vl_seq = str(row.get('VL', ""))
    
    # 💎 探针判断是否为纳米抗体 (VHH/仅重链)
    is_vhh = not vl_seq or pd.isna(vl_seq) or vl_seq == "NA" or vl_seq == ""

    # ---------------------------------------------------------
    # 锚定 CDR 索引
    # ---------------------------------------------------------
    vh_key, vl_key = None, None
    for k in all_cdr_indices:
        base_k = k.rsplit(' ', 1)[0]
        if base_k in name or name.startswith(base_k):
            if k.endswith(' VH'): vh_key = k
            if k.endswith(' VL'): vl_key = k
    
    vh_idx = all_cdr_indices.get(vh_key, {}) if vh_key else {}
    vl_idx = all_cdr_indices.get(vl_key, {}) if vl_key else {}
    
    match_base = re.match(r'^(.*?)(_VH_|_VL_|_Parental_Murine|$)', name)
    base = match_base.group(1) if match_base else name

    vh_regions = get_14_regions(vh_seq, vh_idx)
    vl_regions = get_14_regions(vl_seq, vl_idx)
    
    # ---------------------------------------------------------
    # 初始化结果字典 (💎 V17.0: 彻底移除 pError，初始化 AF3_Score)
    # ---------------------------------------------------------
    res = {}
    for i in range(1, 4):
        res[f"VH_FR{i}"] = vh_regions.get(f'FR{i}', "")
        res[f"VH_CDR{i}"] = vh_regions.get(f'CDR{i}', "")
        res[f"VL_FR{i}"] = vl_regions.get(f'FR{i}', "")
        res[f"VL_CDR{i}"] = vl_regions.get(f'CDR{i}', "")
    res["VH_FR4"] = vh_regions.get('FR4', "")
    res["VL_FR4"] = vl_regions.get('FR4', "")

    res.update({
        "template": "NA", "predict": "NA", "DockQ": "NA", "iRMSD": "NA", 
        "LRMSD": "NA", "fnat": "NA", "AF3_Score": "NA"
    })
    
    for c in ['VH', 'VL']:
        for i in range(1, 4):
            res[f"{c}_CDR{i}_RMSD"] = "NA"
            res[f"{c}_CDR{i}_CA_RMSD"] = "NA"
        res[f"total_{c}_CDR_RMSD"] = "NA"
        res[f"total_{c}_CDR_CA_RMSD"] = "NA"
    res["total_CDR_RMSD"] = "NA"
    res["total_CDR_CA_RMSD"] = "NA"

    # ---------------------------------------------------------
    # 核心特征提取与 3D 比对逻辑
    # ---------------------------------------------------------
    if base in templates:
        temp = templates[base]
        
        # 提取当前序列的 9 位数编号并寻找对应的 PDB 文件
        nums = re.findall(r'\d+', str(row['No']))
        clean_no = int(nums[0]) if nums else 0
        pdb_path = Path(pdb_dir) / f"{clean_no:09d}_{name}.pdb"
        
        if pdb_path.exists():
            res["predict"] = str(pdb_path)
            res["template"] = temp['path']
            
            # 💎 [V17.0 核心破局点]: 动态嗅探 AlphaFold3 置信度 JSON
            conf_json_path = Path(pdb_dir) / f"{clean_no:09d}_{name}_summary_confidences.json"
            if conf_json_path.exists():
                try:
                    with open(conf_json_path, 'r') as jf:
                        conf_data = json.load(jf)
                    
                    # 动态单双链判定提取 (VHH 提取 pTM, VH/VL 提取 ipTM)
                    if is_vhh:
                        res["AF3_Score"] = round(float(conf_data.get("ptm", 0.0)), 3)
                    else:
                        res["AF3_Score"] = round(float(conf_data.get("iptm", 0.0)), 3)
                except Exception:
                    pass # 维持初始的 "NA"
            
            # --- 以下进入绝对纯粹的 3D 物理引力场计算，0 修改！ ---
            parser = PDB.PDBParser(QUIET=True)
            try:
                pred_s = parser.get_structure('p', str(pdb_path))[0]
                ref_s = temp['struct']
                
                pred_res = list(pred_s.get_residues())
                ref_res = list(ref_s.get_residues())
                
                vh_len, vl_len = temp['vh_len'], temp['vl_len']
                
                # 序列过短（可能发生截断），放弃评估
                if len(pred_res) < vh_len: 
                    return res

                # ================= 1. 重链 (VH) 比对 =================
                ref_vh = ref_res[:vh_len]
                pred_vh = pred_res[:vh_len]
                si = Superimposer()
                vh_all_r, vh_all_p, vh_ca_r, vh_ca_p = [], [], [], []

                # 使用 FR (框架区) 的 Cα 原子进行整体空间重合 (Superimpose)
                r_ca_fr, p_ca_fr = [], []
                curr_pos = 0
                for i in range(1, 5):
                    fr_l = len(vh_regions[f'FR{i}'])
                    for idx in range(curr_pos, curr_pos + fr_l):
                        if idx < len(ref_vh) and 'CA' in ref_vh[idx] and 'CA' in pred_vh[idx]:
                            r_ca_fr.append(ref_vh[idx]['CA'])
                            p_ca_fr.append(pred_vh[idx]['CA'])
                    if i < 4: curr_pos += (fr_l + len(vh_regions[f'CDR{i}']))
                    else: curr_pos += fr_l
                
                if r_ca_fr:
                    si.set_atoms(r_ca_fr, p_ca_fr)
                    si.apply(pred_vh) # 旋转并平移预测结构，对齐骨架
                    
                    # 骨架对齐后，计算 CDR 区域的真实位移偏差 (RMSD)
                    curr_pos = 0
                    for i in range(1, 4):
                        curr_pos += len(vh_regions[f'FR{i}'])
                        l = len(vh_regions[f'CDR{i}'])
                        r_at, p_at, r_c, p_c = [], [], [], []
                        for idx in range(curr_pos, curr_pos + l):
                            if idx < len(ref_vh) and idx < len(pred_vh):
                                rr, pr = ref_vh[idx], pred_vh[idx]
                                common_atoms = set(rr.child_dict.keys()) & set(pr.child_dict.keys())
                                for atom_name in sorted(common_atoms): 
                                    r_at.append(rr[atom_name])
                                    p_at.append(pr[atom_name])
                                if 'CA' in rr and 'CA' in pr: 
                                    r_c.append(rr['CA'])
                                    p_c.append(pr['CA'])
                        res[f"VH_CDR{i}_RMSD"] = calculate_rmsd(r_at, p_at)
                        res[f"VH_CDR{i}_CA_RMSD"] = calculate_rmsd(r_c, p_c)
                        vh_all_r.extend(r_at); vh_all_p.extend(p_at)
                        vh_ca_r.extend(r_c); vh_ca_p.extend(p_c)
                        curr_pos += l
                    res["total_VH_CDR_RMSD"] = calculate_rmsd(vh_all_r, vh_all_p)
                    res["total_VH_CDR_CA_RMSD"] = calculate_rmsd(vh_ca_r, vh_ca_p)

                # ================= 2. 轻链 (VL) 比对 =================
                vl_all_r, vl_all_p, vl_ca_r, vl_ca_p = [], [], [], []
                if not is_vhh and len(pred_res) >= (vh_len + vl_len):
                    ref_vl = ref_res[vh_len:vh_len+vl_len]
                    pred_vl = pred_res[vh_len:vh_len+vl_len]
                    
                    r_ca_fr_vl, p_ca_fr_vl = [], []
                    curr_pos = 0
                    for i in range(1, 5):
                        fr_l = len(vl_regions[f'FR{i}'])
                        for idx in range(curr_pos, curr_pos + fr_l):
                            if idx < len(ref_vl) and 'CA' in ref_vl[idx] and 'CA' in pred_vl[idx]:
                                r_ca_fr_vl.append(ref_vl[idx]['CA'])
                                p_ca_fr_vl.append(pred_vl[idx]['CA'])
                        if i < 4: curr_pos += (fr_l + len(vl_regions[f'CDR{i}']))
                        else: curr_pos += fr_l
                    
                    if r_ca_fr_vl:
                        si.set_atoms(r_ca_fr_vl, p_ca_fr_vl)
                        si.apply(pred_vl)
                        
                        curr_pos = 0
                        for i in range(1, 4):
                            curr_pos += len(vl_regions[f'FR{i}'])
                            l = len(vl_regions[f'CDR{i}'])
                            r_at, p_at, r_c, p_c = [], [], [], []
                            for idx in range(curr_pos, curr_pos + l):
                                if idx < len(ref_vl) and idx < len(pred_vl):
                                    rr, pr = ref_vl[idx], pred_vl[idx]
                                    common_atoms = set(rr.child_dict.keys()) & set(pr.child_dict.keys())
                                    for atom_name in sorted(common_atoms): 
                                        r_at.append(rr[atom_name])
                                        p_at.append(pr[atom_name])
                                    if 'CA' in rr and 'CA' in pr: 
                                        r_c.append(rr['CA'])
                                        p_c.append(pr['CA'])
                            res[f"VL_CDR{i}_RMSD"] = calculate_rmsd(r_at, p_at)
                            res[f"VL_CDR{i}_CA_RMSD"] = calculate_rmsd(r_c, p_c)
                            vl_all_r.extend(r_at); vl_all_p.extend(p_at)
                            vl_ca_r.extend(r_c); vl_ca_p.extend(p_c)
                            curr_pos += l
                        res["total_VL_CDR_RMSD"] = calculate_rmsd(vl_all_r, vl_all_p)
                        res["total_VL_CDR_CA_RMSD"] = calculate_rmsd(vl_ca_r, vl_ca_p)

                # ================= 3. DockQ 计算 (重轻链复合体界面) =================
                if not is_vhh:
                    try:
                        # 💎 动态链映射引擎：自动嗅探预测产物与模板的链 ID
                        pred_chains = get_chain_ids(pred_s) # 通常是 HL 或 AB
                        ref_chains = get_chain_ids(ref_s)   # 可能是 AB 或 HL
                        mapping_str = f"{pred_chains}:{ref_chains}"
                        
                        # 调用外部 DockQ 程序评测 VH-VL 界面咬合度
                        dq_res = subprocess.run(
                            ["DockQ", temp['path'], str(pdb_path), "--mapping", mapping_str],
                            capture_output=True, text=True, timeout=20, check=True
                        )
                        m = re.search(r"DockQ:\s*(\d+\.\d+)\n.*?iRMSD:\s*(\d+\.\d+)\n.*?LRMSD:\s*(\d+\.\d+)\n.*?fnat:\s*(\d+\.\d+)", dq_res.stdout, re.DOTALL)
                        if m:
                            res.update({
                                "DockQ": round(float(m.group(1)), 4), 
                                "iRMSD": round(float(m.group(2)), 4), 
                                "LRMSD": round(float(m.group(3)), 4), 
                                "fnat": round(float(m.group(4)), 4)
                            })
                    except Exception: 
                        pass # DockQ 失败不应阻断骨架特征计算主流程
                
                # 汇总全局 CDR RMSD
                combined_all_r = vh_all_r + (vl_all_r if not is_vhh else [])
                combined_all_p = vh_all_p + (vl_all_p if not is_vhh else [])
                res["total_CDR_RMSD"] = calculate_rmsd(combined_all_r, combined_all_p)
                res["total_CDR_CA_RMSD"] = calculate_rmsd(vh_ca_r + (vl_ca_r if not is_vhh else []), vh_ca_p + (vl_ca_p if not is_vhh else []))

            except Exception as e:
                # 捕获解析异常，防止单条脏数据毒死整个池子
                pass

    return res

# =========================================================================
# 3. 主控枢纽流
# =========================================================================

def main():
    parser = argparse.ArgumentParser(
        description="AlphaFold3 结构特征与置信度动态提取引擎 (V17.0)",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter
    )
    # 💎 默认路径及默认输出文件均已无缝变更为 AF3 标准
    parser.add_argument("pdb_dir", type=str, nargs='?', default="./stage1_af3_final_pdb", help="包含 AF3 PDB 结果和 confidences JSON 文件的目录路径")
    parser.add_argument("--csv", type=str, default="stage1_antibody_combinations.csv", help="输入变体组合名单 CSV")
    parser.add_argument("--report", type=str, default="stage1_antibody_analysis_report_final.txt", help="CDR 物理索引报告")
    parser.add_argument("--output", type=str, default="stage1_af3_structure_analysis.csv", help="输出汇总结构特征宽表")
    parser.add_argument("--threads", type=int, default=cpu_count(), help="并行线程数，建议调满")
    args = parser.parse_args()

    print(f"\n\033[36m[*] =================== AlphaFold3 结构特征并发提取启动 ===================\033[0m")
    all_cdr_indices = parse_report_for_indices(args.report)
    
    try: 
        df = pd.read_csv(args.csv, encoding='utf-8-sig')
    except UnicodeDecodeError: 
        df = pd.read_csv(args.csv)
        
    templates = {}
    p = PDB.PDBParser(QUIET=True)
    
    print("[*] 正在扫描 PDB 库并加载原始对照基点 (Parental & Humanized_Original) ...")
    for _, row in df.iterrows():
        name_str = str(row['Name'])
        # 提取 0 点基准结构供后续 RMSD 比对
        if name_str.endswith("Parental_Murine") or name_str.endswith("VH_Humanized_Original_VL_Humanized_Original"):
            match_base = re.match(r'^(.*?)(_VH_|_VL_|_Parental_Murine|$)', name_str)
            base = match_base.group(1) if match_base else name_str
            
            nums = re.findall(r'\d+', str(row['No']))
            clean_no = int(nums[0]) if nums else 0
            pdb_path = Path(args.pdb_dir) / f"{clean_no:09d}_{name_str}.pdb"
            
            if pdb_path.exists() and base not in templates:
                try:
                    s = p.get_structure('s', str(pdb_path))[0]
                    vh_len = len(str(row.get('VH', ""))) if pd.notna(row.get('VH')) and str(row.get('VH')) not in ["nan", "NA", ""] else 0
                    vl_len = len(str(row.get('VL', ""))) if pd.notna(row.get('VL')) and str(row.get('VL')) not in ["nan", "NA", ""] else 0
                    templates[base] = {"path": str(pdb_path), "struct": s, "vh_len": vh_len, "vl_len": vl_len}
                except Exception as e: 
                    print(f"[!] Error: 加载模板 PDB {pdb_path} 失败: {e}")

    print(f"[*] 启动高通量并行计算 (线程池: {args.threads})，开始极速提取 RMSD, DockQ 与 AF3_Score ...")
    w_args = [(row, args.pdb_dir, templates, all_cdr_indices) for _, row in df.iterrows()]
    
    # 启用多进程高通量处理
    with Pool(args.threads) as pool:
        results = pool.map(process_row, w_args)
    
    res_df = pd.DataFrame(results)
    
    # 获取原始 CSV 的理化特征列，以便缝合
    pi_cols = [col for col in df.columns if col not in ["No", "Name", "VH", "VL"]]
    
    # 💎 锁定工业级表头顺序：使用 AF3_Score 强势替代 pError，并钉在特征矩阵最前排
    cols_order = ["No", "Name", "VH", "VL"] + pi_cols + [
        "AF3_Score", "template", "predict", "DockQ", "iRMSD", "LRMSD", "fnat",
        "VH_FR1", "VH_CDR1", "VH_FR2", "VH_CDR2", "VH_FR3", "VH_CDR3", "VH_FR4",
        "VL_FR1", "VL_CDR1", "VL_FR2", "VL_CDR2", "VL_FR3", "VL_CDR3", "VL_FR4",
        "VH_CDR1_RMSD", "VH_CDR2_RMSD", "VH_CDR3_RMSD",
        "VL_CDR1_RMSD", "VL_CDR2_RMSD", "VL_CDR3_RMSD",
        "total_VH_CDR_RMSD", "total_VL_CDR_RMSD", "total_CDR_RMSD",
        "VH_CDR1_CA_RMSD", "VH_CDR2_CA_RMSD", "VH_CDR3_CA_RMSD",
        "VL_CDR1_CA_RMSD", "VL_CDR2_CA_RMSD", "VL_CDR3_CA_RMSD",
        "total_VH_CDR_CA_RMSD", "total_VL_CDR_CA_RMSD", "total_CDR_CA_RMSD"
    ]
    
    final_df = pd.concat([df, res_df], axis=1)
    
    # 填充缺失列
    for col in cols_order:
        if col not in final_df.columns: 
            final_df[col] = "NA"
    
    # 强制重新施加 Excel 9 位数保护壳 (防吞零)
    def format_no(val):
        s = re.sub(r'[^0-9]', '', str(val))
        if s: return f'="{int(s):09d}"'
        return val
    final_df['No'] = final_df['No'].apply(format_no)
    
    final_df[cols_order].to_csv(args.output, index=False, encoding='utf-8-sig')
    
    print(f"\n\033[32m[+] 结构特征提取完毕！原生 AF3_Score (VHH提取pTM, VH/VL提取ipTM) 提取成功，数值越大越好。\033[0m")
    print(f"    - 纯物理特征宽表已安全下发至: {args.output}")

if __name__ == "__main__":
    import traceback
    try:
        # 强制 Python 立即输出，不要等缓冲区满，防止被 kill 时毫无痕迹
        import builtins
        original_print = builtins.print
        def flushed_print(*args, **kwargs):
            kwargs['flush'] = True
            original_print(*args, **kwargs)
        builtins.print = flushed_print
        
        main()
        
    except Exception as e:
        print("\n\033[1;31m[!] 03_analyze 脚本遭遇致命崩溃，运行终止！\033[0m")
        print("\033[1;31m========== 崩溃堆栈信息 ==========\033[0m")
        traceback.print_exc()
        print("\033[1;31m=================================\033[0m")
        sys.exit(1)