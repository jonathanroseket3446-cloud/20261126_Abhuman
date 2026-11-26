#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
AlphaFold3 结构深度分析工具 (The AF3 Structural Analyzer - V13.4 满血全景版)
=========================================================================================
功能概述:
  1. 【骨架重叠】: 读取 AF3 PDB 结构，与参考基线进行 3D 骨架对齐，计算 CDR 的 All-atom 与 CA RMSD。
  2. 【原生 pLDDT 提取 (核心升级)】: 解析 AF3 PDB 的 B-factor，精准计算主链 CA 原子的平均 pLDDT。
  3. 【置信度 JSON 榨取 (核心升级)】: 读取 10 脚本顺手牵羊过来的 _summary_confidences.json，
     提取极其昂贵的全局 pTM 与界面结合度 ipTM。
  4. 【自适应 VHH/mAb】: 遇纳米抗体自动切断 DockQ 进程，并智能屏蔽 ipTM 以防报错。
  5. 【双基线兼容】: 自动识别 Parental_Murine 或 Humanized_Original 作为 0 点结构模板。
=========================================================================================
"""

import os
import re
import json
import pandas as pd
import numpy as np
import argparse
from pathlib import Path
from multiprocessing import Pool, cpu_count
from Bio import PDB
from Bio.PDB import Superimposer
import subprocess
import warnings

# 忽略 PDB 解析时不重要的断链警告
warnings.filterwarnings("ignore", category=PDB.PDBExceptions.PDBConstructionWarning)

# 定义极小阈值，用于将浮点数误差归零
EPSILON = 1e-6

# ==================== 报告解析模块 ====================

def parse_report_for_indices(report_path):
    """解析报告文件，提取每个抗体 VH/VL 的 CDR 物理索引 (0-based)"""
    if not os.path.exists(report_path):
        print(f"[!] Warning: CDR索引报告文件未找到: {report_path}。")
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
                    indices[cdr_type] = (min(nums) - 1, max(nums) - 1)
        
        all_indices[header] = indices
    return all_indices

def get_14_regions(seq, cdr_indices):
    """根据 CDR 索引切分抗体序列为 14 个分区 (FR1-4, CDR1-3)"""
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

# ==================== 结构与置信度评估模块 ====================

def calculate_rmsd(atoms1, atoms2):
    """计算两组原子之间的 RMSD"""
    if not atoms1 or not atoms2 or len(atoms1) != len(atoms2) or len(atoms1) == 0: 
        return 0.0000
    
    c1 = np.array([a.get_coord() for a in atoms1])
    c2 = np.array([b.get_coord() for b in atoms2])
    rmsd_val = np.sqrt(np.mean(np.sum((c1 - c2)**2, axis=1)))
    
    return round(rmsd_val, 4) if rmsd_val >= EPSILON else 0.0000

def process_row(args):
    """单条变体全方位物理特征榨取引擎"""
    row, pdb_dir, templates, all_cdr_indices = args
    name = str(row['Name'])
    vh_seq = str(row.get('VH', ""))
    vl_seq = str(row.get('VL', ""))
    
    is_vhh = not vl_seq or pd.isna(vl_seq) or vl_seq == "NA" or vl_seq == ""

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
    
    res = {}
    res["AF3_VH_FR1"] = vh_regions.get('FR1', "")
    res["AF3_VH_CDR1"] = vh_regions.get('CDR1', "")
    res["AF3_VH_FR2"] = vh_regions.get('FR2', "")
    res["AF3_VH_CDR2"] = vh_regions.get('CDR2', "")
    res["AF3_VH_FR3"] = vh_regions.get('FR3', "")
    res["AF3_VH_CDR3"] = vh_regions.get('CDR3', "")
    res["AF3_VH_FR4"] = vh_regions.get('FR4', "")
    
    res["AF3_VL_FR1"] = vl_regions.get('FR1', "")
    res["AF3_VL_CDR1"] = vl_regions.get('CDR1', "")
    res["AF3_VL_FR2"] = vl_regions.get('FR2', "")
    res["AF3_VL_CDR2"] = vl_regions.get('CDR2', "")
    res["AF3_VL_FR3"] = vl_regions.get('FR3', "")
    res["AF3_VL_CDR3"] = vl_regions.get('CDR3', "")
    res["AF3_VL_FR4"] = vl_regions.get('FR4', "")

    # 初始化评估指标为 "NA"
    res.update({
        "AF3_pLDDT": "NA", "AF3_pTM": "NA", "AF3_ipTM": "NA", # 💎 V13.4 核心置信度矩阵
        "AF3_template": "NA", "AF3_predict": "NA", 
        "AF3_DockQ": "NA", "AF3_iRMSD": "NA", "AF3_LRMSD": "NA", "AF3_fnat": "NA"
    })
    
    # RMSD 列初始化
    for prefix in ["AF3_VH", "AF3_VL"]:
        for cdr in ["CDR1", "CDR2", "CDR3"]:
            res[f"{prefix}_{cdr}_RMSD"] = "NA"
            res[f"{prefix}_{cdr}_CA_RMSD"] = "NA"
            
    res["AF3_total_VH_CDR_RMSD"] = "NA"; res["AF3_total_VL_CDR_RMSD"] = "NA"; res["AF3_total_CDR_RMSD"] = "NA"
    res["AF3_total_VH_CDR_CA_RMSD"] = "NA"; res["AF3_total_VL_CDR_CA_RMSD"] = "NA"; res["AF3_total_CDR_CA_RMSD"] = "NA"

    if base in templates:
        temp = templates[base]
        
        # 提取纯数字匹配 PDB 与 JSON
        nums = re.findall(r'\d+', str(row['No']))
        clean_no = int(nums[0]) if nums else 0
        
        target_base_name = f"{clean_no:09d}_{name}"
        pdb_path = Path(pdb_dir) / f"{target_base_name}.pdb"
        json_path = Path(pdb_dir) / f"{target_base_name}_summary_confidences.json"
        
        # ---------------------------------------------------------
        # 💎 轨道一：置信度 JSON 提取 (pTM & ipTM)
        # ---------------------------------------------------------
        if json_path.exists():
            try:
                with open(json_path, 'r') as jf:
                    conf_data = json.load(jf)
                    res["AF3_pTM"] = round(float(conf_data.get("ptm", 0.0)), 4)
                    # VHH (纳米抗体) 无界面结合，强行屏蔽 ipTM 以防歧义
                    res["AF3_ipTM"] = round(float(conf_data.get("iptm", 0.0)), 4) if not is_vhh else "NA"
            except Exception:
                pass # JSON 解析失败时保留 NA

        # ---------------------------------------------------------
        # 💎 轨道二：结构解析与 RMSD / pLDDT 提取
        # ---------------------------------------------------------
        if pdb_path.exists():
            res["AF3_predict"] = str(pdb_path)
            res["AF3_template"] = temp['path']
            parser = PDB.PDBParser(QUIET=True)
            try:
                pred_s = parser.get_structure('p', str(pdb_path))[0]
                ref_s = temp['struct']
                
                # [原生提取]: 遍历骨架 Cα 原子提取 B-factor (AF3 的 pLDDT)
                plddts = [atom.get_bfactor() for atom in pred_s.get_atoms() if atom.get_name() == 'CA']
                if plddts:
                    res["AF3_pLDDT"] = round(float(np.mean(plddts)), 2)
                
                pred_res = list(pred_s.get_residues())
                ref_res = list(ref_s.get_residues())
                
                vh_len = temp['vh_len']
                vl_len = temp['vl_len']
                
                if len(pred_res) < vh_len: 
                    return res

                # ================= 1. 重链 (VH) 结构比对 =================
                ref_vh = ref_res[:vh_len]
                pred_vh = pred_res[:vh_len]
                
                si = Superimposer()
                vh_all_r, vh_all_p, vh_ca_r, vh_ca_p = [], [], [], []

                # 基于框架区 (FR) 进行重叠
                r_ca_fr, p_ca_fr = [], []
                curr_pos = 0
                for i in range(1, 5):
                    fr_l = len(vh_regions[f'FR{i}'])
                    for idx in range(curr_pos, curr_pos + fr_l):
                        if idx < len(ref_vh) and 'CA' in ref_vh[idx] and 'CA' in pred_vh[idx]:
                            r_ca_fr.append(ref_vh[idx]['CA']); p_ca_fr.append(pred_vh[idx]['CA'])
                    if i < 4:
                        curr_pos += (fr_l + len(vh_regions[f'CDR{i}']))
                    else:
                        curr_pos += fr_l
                
                if r_ca_fr:
                    si.set_atoms(r_ca_fr, p_ca_fr)
                    si.apply(pred_vh)
                    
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
                                    r_at.append(rr[atom_name]); p_at.append(pr[atom_name])
                                if 'CA' in rr and 'CA' in pr: 
                                    r_c.append(rr['CA']); p_c.append(pr['CA'])
                        
                        res[f"AF3_VH_CDR{i}_RMSD"] = calculate_rmsd(r_at, p_at)
                        res[f"AF3_VH_CDR{i}_CA_RMSD"] = calculate_rmsd(r_c, p_c)
                        vh_all_r.extend(r_at); vh_all_p.extend(p_at)
                        vh_ca_r.extend(r_c); vh_ca_p.extend(p_c)
                        curr_pos += l
                    
                    res["AF3_total_VH_CDR_RMSD"] = calculate_rmsd(vh_all_r, vh_all_p)
                    res["AF3_total_VH_CDR_CA_RMSD"] = calculate_rmsd(vh_ca_r, vh_ca_p)

                # ================= 2. 轻链 (VL) 结构比对 =================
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
                                r_ca_fr_vl.append(ref_vl[idx]['CA']); p_ca_fr_vl.append(pred_vl[idx]['CA'])
                        if i < 4:
                            curr_pos += (fr_l + len(vl_regions[f'CDR{i}']))
                        else:
                            curr_pos += fr_l
                    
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
                                        r_at.append(rr[atom_name]); p_at.append(pr[atom_name])
                                    if 'CA' in rr and 'CA' in pr: 
                                        r_c.append(rr['CA']); p_c.append(pr['CA'])
                            
                            res[f"AF3_VL_CDR{i}_RMSD"] = calculate_rmsd(r_at, p_at)
                            res[f"AF3_VL_CDR{i}_CA_RMSD"] = calculate_rmsd(r_c, p_c)
                            vl_all_r.extend(r_at); vl_all_p.extend(p_at)
                            vl_ca_r.extend(r_c); vl_ca_p.extend(p_c)
                            curr_pos += l
                        
                        res["AF3_total_VL_CDR_RMSD"] = calculate_rmsd(vl_all_r, vl_all_p)
                        res["AF3_total_VL_CDR_CA_RMSD"] = calculate_rmsd(vl_ca_r, vl_ca_p)

                # ================= 3. 界面评估 (DockQ) 拦截机制 =================
                # 🚨 纳米抗体(VHH) 直接跳过 DockQ 计算
                if not is_vhh:
                    try:
                        dq_res = subprocess.run(["DockQ", temp['path'], str(pdb_path), "--mapping", "AB:AB"],
                                                capture_output=True, text=True, timeout=20, check=True)
                        output = dq_res.stdout
                        pattern = r"DockQ:\s*(\d+\.\d+)\n.*?iRMSD:\s*(\d+\.\d+)\n.*?LRMSD:\s*(\d+\.\d+)\n.*?fnat:\s*(\d+\.\d+)"
                        m = re.search(pattern, output, re.DOTALL)
                        if m:
                            res.update({
                                "AF3_DockQ": round(float(m.group(1)), 4),
                                "AF3_iRMSD": round(float(m.group(2)), 4),
                                "AF3_LRMSD": round(float(m.group(3)), 4),
                                "AF3_fnat": round(float(m.group(4)), 4)
                            })
                    except Exception:
                        pass
                
                # 汇总总 CDR RMSD
                combined_all_r = vh_all_r + (vl_all_r if not is_vhh else [])
                combined_all_p = vh_all_p + (vl_all_p if not is_vhh else [])
                combined_ca_r = vh_ca_r + (vl_ca_r if not is_vhh else [])
                combined_ca_p = vh_ca_p + (vl_ca_p if not is_vhh else [])

                res["AF3_total_CDR_RMSD"] = calculate_rmsd(combined_all_r, combined_all_p)
                res["AF3_total_CDR_CA_RMSD"] = calculate_rmsd(combined_ca_r, combined_ca_p)

            except Exception as e:
                print(f"[!] 警告: 处理结构 {pdb_path} 失败: {e}")
    return res

def main():
    parser = argparse.ArgumentParser(
        description="AlphaFold3 结构与置信度深度剖析工具 (V13.4 双轨榨取版)",
        formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument("pdb_dir", type=str, help="AF3 预测结果 PDB 及 JSON 归档目录")
    parser.add_argument("--csv", type=str, required=True, help="输入精选名单 CSV")
    parser.add_argument("--report", type=str, required=True, help="CDR 物理索引报告")
    parser.add_argument("--output", type=str, required=True, help="输出宽表 CSV")
    parser.add_argument("--threads", type=int, default=cpu_count(), help="并发数")
    args = parser.parse_args()

    print(f"\n\033[36m[*] =================== AF3 结构与置信度双轨提取引擎 ===================\033[0m")
    print(f"[*] 解析 CDR 索引雷达: {args.report}")
    all_cdr_indices = parse_report_for_indices(args.report)
    
    print(f"[*] 读取候选者矩阵: {args.csv}")
    try:
        df = pd.read_csv(args.csv, encoding='utf-8-sig')
    except UnicodeDecodeError:
        df = pd.read_csv(args.csv)
        
    templates = {}
    p = PDB.PDBParser(QUIET=True)
    
    print("[*] 正在加载结构对照组锚点 (Parental_Murine 或 Humanized_Original)...")
    for _, row in df.iterrows():
        name_str = str(row['Name'])
        if name_str.endswith("Parental_Murine") or name_str.endswith("VH_Humanized_Original_VL_Humanized_Original"):
            match_base = re.match(r'^(.*?)(_VH_|_VL_|_Parental_Murine|$)', name_str)
            base = match_base.group(1) if match_base else name_str
            
            nums = re.findall(r'\d+', str(row['No']))
            clean_no = int(nums[0]) if nums else 0
            pdb_path = Path(args.pdb_dir) / f"{clean_no:09d}_{name_str}.pdb"
            
            if pdb_path.exists() and base not in templates:
                try:
                    s = p.get_structure('s', str(pdb_path))[0]
                    vh_seq = str(row.get('VH', ""))
                    vl_seq = str(row.get('VL', ""))
                    vh_len = len(vh_seq) if pd.notna(vh_seq) and vh_seq not in ["nan", "NA", ""] else 0
                    vl_len = len(vl_seq) if pd.notna(vl_seq) and vl_seq not in ["nan", "NA", ""] else 0
                    templates[base] = {"path": str(pdb_path), "struct": s, "vh_len": vh_len, "vl_len": vl_len}
                except Exception as e:
                    print(f"[!] 加载基准 PDB 失败 {pdb_path}: {e}")
                    
    print(f"[+] 成功定标 {len(templates)} 个家族的 0 点对照系。")

    print(f"[*] 启动并行榨取计算 (并发线程数: {args.threads})...")
    w_args = [(row, args.pdb_dir, templates, all_cdr_indices) for _, row in df.iterrows()]
    with Pool(args.threads) as pool:
        results = pool.map(process_row, w_args)
    
    res_df = pd.DataFrame(results)
    
    # 💎 引入全景置信度与物理特征表头
    af3_cols = [
        "AF3_pLDDT", "AF3_pTM", "AF3_ipTM", # 全局稳定性与界面亲和力核心
        "AF3_VH_FR1", "AF3_VH_CDR1", "AF3_VH_FR2", "AF3_VH_CDR2", "AF3_VH_FR3", "AF3_VH_CDR3", "AF3_VH_FR4",
        "AF3_VL_FR1", "AF3_VL_CDR1", "AF3_VL_FR2", "AF3_VL_CDR2", "AF3_VL_FR3", "AF3_VL_CDR3", "AF3_VL_FR4",
        "AF3_template", "AF3_predict", "AF3_DockQ", "AF3_iRMSD", "AF3_LRMSD", "AF3_fnat",
        "AF3_VH_CDR1_RMSD", "AF3_VH_CDR2_RMSD", "AF3_VH_CDR3_RMSD",
        "AF3_VL_CDR1_RMSD", "AF3_VL_CDR2_RMSD", "AF3_VL_CDR3_RMSD",
        "AF3_total_VH_CDR_RMSD", "AF3_total_VL_CDR_RMSD", "AF3_total_CDR_RMSD",
        "AF3_VH_CDR1_CA_RMSD", "AF3_VH_CDR2_CA_RMSD", "AF3_VH_CDR3_CA_RMSD",
        "AF3_VL_CDR1_CA_RMSD", "AF3_VL_CDR2_CA_RMSD", "AF3_VL_CDR3_CA_RMSD",
        "AF3_total_VH_CDR_CA_RMSD", "AF3_total_VL_CDR_CA_RMSD", "AF3_total_CDR_CA_RMSD"
    ]
    
    res_df = res_df[af3_cols]
    final_df = pd.concat([df, res_df], axis=1)
    
    # 格式化 No 列保护 0 前缀
    def format_no(val):
        nums = re.findall(r'\d+', str(val))
        if nums: return f'="{int(nums[0]):09d}"'
        return val
        
    final_df['No'] = final_df['No'].apply(format_no)

    final_df.to_csv(args.output, index=False, encoding='utf-8-sig')
    print(f"\n\033[32m[+] 🏆 AF3 全景特征提取完毕！原生 pLDDT / pTM / ipTM 已尽收囊中！\033[0m")
    print(f"    - 结果矩阵已安全存档至: {args.output}")

if __name__ == "__main__":
    main()