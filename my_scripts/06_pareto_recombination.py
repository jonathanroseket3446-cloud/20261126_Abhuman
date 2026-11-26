#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
项目名称: AI-Driven Antibody Humanization - Stage 2 帕累托高阶重组引擎
脚本名称: 06_pareto_recombination.py
脚本版本: V17.1 (AF3 Native JSON Edition - 纯净 JSON 下发版)
作者: AI & Zengxin
=========================================================================================

【 📖 核心功能与使用帮助 】

此脚本是抗体人源化 Stage 2 的核心计算中枢。
它通过读取 Stage 1 的真实结构特征，利用「多体展开物理算法 (MBE)」极速推演千万级高阶突变组合，
并通过「帕累托前沿算法 (Pareto Front)」筛选出最优秀的成药级变体。
输出格式已全面升级为 AlphaFold3 专用的 JSON 协议。

运行命令示例:
    python 06_pareto_recombination.py stage1_af3_structure_analysis.csv \
        --out_csv stage2_antibody_combinations.csv \
        --out_json_dir stage2_af3_json \
        --min_muts 2 --max_muts 12 \
        --min_af3_score 0.10 \
        --threads 64

【 ⚙️ V17.1 核心架构说明 (AF3 大一统升级) 】
1. 【原生 JSON 引擎】: 彻底废除 FASTA 输出，直接原生封装 dialect: alphafold3 协议的 JSON 阵列。
2. 【灰度底噪拦截】: 引入 --min_af3_score 阈值参数 (默认 0.10，全量放行)。
3. 【铁血算法级剪枝】: 支持外部 txt 风控指令导入，实现零废气排放。
4. 【绝对 2D 降维】: 筛选 100% 收敛于 界面亲和力 (DockQ) 与 骨架保真度 (RMSD) 的纯物理双轴对冲。
=========================================================================================
"""

import os
import sys
import argparse
import pandas as pd
import numpy as np
import itertools
import random
import re
import math
import hashlib
import json  # V17.1 新增：用于生成 AF3 配置
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed

try:
    from Bio.SeqUtils.ProtParam import ProteinAnalysis
except ImportError:
    print("[!] 致命错误：缺少 Biopython 库，请执行 'pip install biopython' 后重试。")
    sys.exit(1)

# =========================================================================
# 1. 核心数学、序列处理与理化分析
# =========================================================================

def apply_mutations(base_seq, mut_list):
    """将突变应用到基线序列上，返回无占位符的纯净多肽序列"""
    if pd.isna(base_seq) or not base_seq: return ""
    seq_chars = list(base_seq)
    for m in mut_list:
        if len(m) < 3: continue
        target_aa = m[-1]
        try:
            idx = int(m[1:-1]) - 1 
            if 0 <= idx < len(seq_chars):
                seq_chars[idx] = target_aa
        except ValueError:
            continue
    return "".join(seq_chars).replace("-", "").replace("X", "").replace("*", "")

def parse_mutation_string(name_str):
    parts = re.split(r'_VH_|_VL_', name_str)
    vh_muts, vl_muts = [], []
    if len(parts) >= 2 and parts[1] != "Humanized_Original":
        vh_muts = [m for m in parts[1].split('_') if m and m not in ["Parental", "Murine"]]
    if len(parts) >= 3 and parts[2] != "Humanized_Original":
        vl_muts = [m for m in parts[2].split('_') if m and m not in ["Parental", "Murine"]]
    return vh_muts, vl_muts

def extract_pos(m):
    nums = re.findall(r'\d+', str(m))
    return int(nums[0]) if nums else 0

def predict_n_glycosylation_sites(sequence):
    glycosylation_sites = []
    if pd.isna(sequence) or not sequence or sequence == "NA" or str(sequence) == 'nan': 
        return []
    for match in re.finditer(r'N[^P][ST]', sequence):
        position = match.start() + 1
        residue = sequence[match.start():match.start()+3]
        glycosylation_sites.append(f'{position}({residue})')
    return glycosylation_sites

def analyze_physicochemical(sequence):
    if pd.isna(sequence) or not sequence or sequence == "NA" or str(sequence) == 'nan':
        return {
            'Length': "NA", 'MW': "NA", 'pI': "NA", 'GRAVY': "NA",
            'Instability': "NA", 'Charge_pH7.4': "NA", 'Glyco_Count': 0, 'Glyco_Sites': "NA"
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
            'Instability': "Error", 'Charge_pH7.4': "Error", 'Glyco_Count': 0, 'Glyco_Sites': "Error"
        }

# =========================================================================
# 2. 多体展开法 (MBE) 物理引擎
# =========================================================================

def compute_mad_threshold(values, multiplier=3.0, physical_floor=0.1):
    if not values: return physical_floor
    arr = np.array(values)
    median = np.median(arr)
    mad = np.median(np.abs(arr - median))
    return max(multiplier * mad, physical_floor)

def extract_mbe_tensors(raw_E, max_k_support=6):
    I_dicts = {k: {} for k in range(1, max_k_support + 1)}
    
    for k_tuple, v in raw_E.items():
        if len(k_tuple) == 1:
            I_dicts[1][k_tuple] = v
            
    for k_level in range(2, max_k_support + 1):
        target_tuples = [k for k in raw_E.keys() if len(k) == k_level]
        if not target_tuples: continue
        
        dq_vals, rm_vals = [], []
        temp_I = {}
        
        for k_tuple in target_tuples:
            dq, rm = raw_E[k_tuple]
            for sub_k in range(1, k_level):
                for sub_tuple in itertools.combinations(k_tuple, sub_k):
                    sub_v = I_dicts[sub_k].get(sub_tuple, (0.0, 0.0))
                    dq -= sub_v[0]; rm -= sub_v[1]
                    
            temp_I[k_tuple] = (dq, rm)
            dq_vals.append(dq); rm_vals.append(rm)
            
        floor_dq = 0.02 * k_level
        floor_rm = 0.10 * k_level
        
        t_dq = compute_mad_threshold(dq_vals, 3.0, floor_dq)
        t_rm = compute_mad_threshold(rm_vals, 3.0, floor_rm)
        
        print(f"      -> 自适应底噪阈值 I({k_level}): DockQ={t_dq:.3f}, RMSD={t_rm:.3f}")
        
        for k_tuple, (dq, rm) in temp_I.items():
            f_dq = dq if abs(dq) > t_dq else 0.0
            f_rm = rm if abs(rm) > t_rm else 0.0
            I_dicts[k_level][k_tuple] = (f_dq, f_rm)
            
    return I_dicts

def get_mbe_score(mut_tuple, I_dicts):
    dq, rm = 0.0, 0.0
    for k_level, i_dict in I_dicts.items():
        if not i_dict: continue
        for sub_tuple in itertools.combinations(mut_tuple, k_level):
            v = i_dict.get(sub_tuple)
            if v:
                dq += v[0]; rm += v[1]
    return dq, rm

# =========================================================================
# 3. 分布式并发阵列推演
# =========================================================================

def evaluate_chunk(vh_chunk, vl_combos, I_dicts, is_vhh, mode, mc_samples=0, vh_req=None, vl_req=None):
    vh_req = vh_req or set()
    vl_req = vl_req or set()
    results = []
    seen = set()
    
    if mode == "MC":
        vh_keys, vl_keys, vh_k, vl_k, chunk_idx = vh_chunk 
        vh_pool = list(set(vh_keys) - vh_req)
        vl_pool = list(set(vl_keys) - vl_req)
        
        chunk_sig = f"{len(vh_keys)}_{vh_k}_{len(vl_keys)}_{vl_k}_{chunk_idx}"
        seed_val = int(hashlib.md5(chunk_sig.encode()).hexdigest(), 16) % (10**8)
        local_random = random.Random(seed_val)
        
        attempts = 0
        while len(results) < mc_samples and attempts < mc_samples * 3:
            attempts += 1
            vh_c_random = local_random.sample(vh_pool, vh_k - len(vh_req)) if vh_k > len(vh_req) else []
            vh_c = tuple(sorted(list(vh_req) + vh_c_random)) if vh_k > 0 else ()
            
            vl_c_random = local_random.sample(vl_pool, vl_k - len(vl_req)) if vl_k > len(vl_req) else []
            vl_c = tuple(sorted(list(vl_req) + vl_c_random)) if vl_k > 0 else ()
            
            pair = (vh_c, vl_c)
            if pair in seen: continue
            seen.add(pair)
            
            mut_tuple = tuple(sorted([f"VH_{m}" for m in vh_c] + [f"VL_{m}" for m in vl_c]))
            dq, rm = get_mbe_score(mut_tuple, I_dicts)
            
            if rm > 50.0: continue
            results.append((vh_c, vl_c, dq, rm))
    else:
        for vh_c in vh_chunk:
            for vl_c in vl_combos:
                mut_tuple = tuple(sorted([f"VH_{m}" for m in vh_c] + [f"VL_{m}" for m in vl_c]))
                dq, rm = get_mbe_score(mut_tuple, I_dicts)
                if rm > 50.0: continue
                results.append((vh_c, vl_c, dq, rm))
                
    MAX_K_PER_CHUNK = 50000
    if len(results) <= MAX_K_PER_CHUNK: return results
    
    if is_vhh:
        t1 = sorted(results, key=lambda x: x[3])[:MAX_K_PER_CHUNK] 
        merged = { (x[0], x[1]): x for x in t1 }
    else:
        t1 = sorted(results, key=lambda x: -x[2])[:MAX_K_PER_CHUNK//2] 
        t2 = sorted(results, key=lambda x: x[3])[:MAX_K_PER_CHUNK//2]  
        merged = { (x[0], x[1]): x for x in t1 + t2 }
        
    return list(merged.values())

# 💎 V17.1 核心升级：改为写入 AF3 专属 JSON
def write_json_task(job):
    filepath, content = job
    with open(filepath, 'w') as f:
        json.dump(content, f, indent=2)

def create_af3_json(job_name, vh_seq, vl_seq):
    """动态封装 AF3 格式的 JSON 字典"""
    af3_seqs = []
    if vh_seq and vh_seq != "NA" and vh_seq != "nan": 
        af3_seqs.append({"protein": {"id": ["A"], "sequence": vh_seq, "modifications": []}})
    if vl_seq and vl_seq != "NA" and vl_seq != "nan": 
        af3_seqs.append({"protein": {"id": ["B"], "sequence": vl_seq, "modifications": []}})

    return {
        "name": job_name,
        "modelSeeds": [1],
        "sequences": af3_seqs,
        "bondedAtomPairs": [],
        "dialect": "alphafold3",
        "version": 1
    }

# =========================================================================
# 4. 全局定序枢纽
# =========================================================================

def variant_sort_key(var):
    vh_muts, vl_muts = var['vh_muts'], var['vl_muts']
    k_val = len(vh_muts) + len(vl_muts)
    vh_k = len(vh_muts)
    def extract_pos(m):
        nums = re.findall(r'\d+', m)
        return int(nums[0]) if nums else 0
    vh_pos = tuple(sorted([extract_pos(m) for m in vh_muts]))
    vl_pos = tuple(sorted([extract_pos(m) for m in vl_muts]))
    return (k_val, -vh_k, vh_pos, vl_pos)

# =========================================================================
# 5. 主干流水线总控
# =========================================================================

def main():
    parser = argparse.ArgumentParser(description="Stage 2 破晓版引擎 (V17.1) - AF3 Native JSON Edition")
    parser.add_argument("base_csv", help="Stage 1 结构分析汇总表")
    parser.add_argument("--out_csv", default="stage2_antibody_combinations.csv", help="输出汇总宽表")
    
    # 💎 V17.1 置换: 原有的 --out_fasta_dir 改为 --out_json_dir
    parser.add_argument("--out_json_dir", default="stage2_af3_json", help="输出 AF3 JSON 目录")
    
    parser.add_argument("--min_muts", type=int, default=2, help="最少全局回复突变数 (剪枝下限)")
    parser.add_argument("--max_muts", type=int, default=10, help="最大全局回复突变数上限")
    parser.add_argument("--max_vh", type=int, default=8, help="重链 VH 自身最大突变数")
    parser.add_argument("--max_vl", type=int, default=6, help="轻链 VL 自身最大突变数")
    parser.add_argument("--sweet_spot_k", type=int, default=-1, help="高斯分布甜点峰值 (-1则自动探测)")
    parser.add_argument("--gaussian_sigma", type=float, default=1.5, help="高斯分布方差")
    parser.add_argument("--min_af3_score", type=float, default=0.10, help="AF3 置信度极低底噪红线")
    parser.add_argument("--max_clinical_candidates", type=int, default=15000, help="临床交付总配额")
    parser.add_argument("--threads", type=int, default=64, help="并发 CPU 核心数")
    parser.add_argument("--mc_limit", type=int, default=15000000, help="防 OOM 抽样计算阈值")
    parser.add_argument("--mandatory_txt", type=str, default="", help="外部强制风控指令集路径")
    parser.add_argument("--disable_glyco_filter", action="store_true", help="关闭 N-糖基化保护红线")
    parser.add_argument("--max_vh_instability", type=float, default=None)
    parser.add_argument("--max_vl_instability", type=float, default=None)
    parser.add_argument("--min_vh_pi", type=float, default=None)
    parser.add_argument("--max_vh_pi", type=float, default=None)
    parser.add_argument("--min_vl_pi", type=float, default=None)
    parser.add_argument("--max_vl_pi", type=float, default=None)
    args = parser.parse_args()

    print(f"\n\033[36m[*] =================== Stage 2 纯物理破晓重组引擎 (V17.1 AF3 Edition) ===================\033[0m")
    
    vh_req, vl_req = set(), set()
    if args.mandatory_txt and os.path.exists(args.mandatory_txt):
        print(f"[*] 🛡️ [风控左移] 探测到外部风控文件: {os.path.basename(args.mandatory_txt)}")
        with open(args.mandatory_txt, 'r', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith('#'): continue
                upper_line = line.upper()
                if upper_line.startswith('VH:'): vh_req.add(upper_line[3:].strip())
                elif upper_line.startswith('VHH:'): vh_req.add(upper_line[4:].strip())
                elif upper_line.startswith('VL:'): vl_req.add(upper_line[3:].strip())
                    
    try: df = pd.read_csv(args.base_csv, encoding='utf-8-sig')
    except Exception: df = pd.read_csv(args.base_csv)

    history_map = {}
    max_id_used = 0
    for _, row in df.iterrows():
        name_str = str(row.get('Name', ''))
        no_str = str(row.get('No', '0'))
        nums = re.findall(r'\d+', no_str)
        if nums:
            c_no = int(nums[0])
            history_map[name_str] = c_no
            if c_no > max_id_used: max_id_used = c_no

    print(f"[*] 🔗 发现历史序列缓存池: {len(history_map)} 条 (当前最大锚点 ID: {max_id_used})")

    col_dockq = 'DockQ' if 'DockQ' in df.columns else None
    col_rmsd = 'total_CDR_RMSD' if 'total_CDR_RMSD' in df.columns else None

    for col in [col_dockq, col_rmsd]:
        if col: df[col] = pd.to_numeric(df[col], errors='coerce')

    is_vhh = not col_dockq or df[col_dockq].isna().all() or (df[col_dockq] == 0).all()
    mu = args.sweet_spot_k if args.sweet_spot_k != -1 else (6 if is_vhh else 7)
    
    base_prefix = ""
    for name in df['Name']:
        match = re.match(r'^(.*?)(_VH_|_VL_|_Parental_Murine|$)', str(name))
        if match: 
            base_prefix = match.group(1)
            break

    hum_base = df[df['Name'].str.endswith('VH_Humanized_Original_VL_Humanized_Original', na=False)].iloc[0]
    base_vh_seq, base_vl_seq = str(hum_base.get('VH', '')), str(hum_base.get('VL', ''))
    base_dockq = float(hum_base.get(col_dockq, 0.0)) if col_dockq and pd.notna(hum_base.get(col_dockq)) else 0.0
    base_rmsd = float(hum_base.get(col_rmsd, 2.0)) if col_rmsd and pd.notna(hum_base.get(col_rmsd)) else 2.0

    parental_df = df[df['Name'].str.endswith('Parental_Murine', na=False)]
    if not parental_df.empty:
        p_row = parental_df.iloc[0]
        p_vh_seq, p_vl_seq = str(p_row.get('VH', '')), str(p_row.get('VL', ''))
        p_vh_clean = p_vh_seq.replace("-", "").replace("X", "").replace("*", "")
        p_vl_clean = p_vl_seq.replace("-", "").replace("X", "").replace("*", "")
        base_vh_glyco = analyze_physicochemical(p_vh_clean).get('Glyco_Count', 0)
        base_vl_glyco = analyze_physicochemical(p_vl_clean).get('Glyco_Count', 0)
    else:
        base_vh_glyco, base_vl_glyco = 99, 99

    print(f"[*] ⏱️ 正在吸收 Stage 1 结构特征，构建多体展开 (MBE) 稀疏张量...")
    df_candidates = df[~df['Name'].str.endswith(('Parental_Murine', 'VH_Humanized_Original_VL_Humanized_Original'), na=False)].copy()
    
    if 'AF3_Score' in df_candidates.columns:
        df_candidates['AF3_Score'] = pd.to_numeric(df_candidates['AF3_Score'], errors='coerce')
        initial_len = len(df_candidates)
        df_candidates = df_candidates[(df_candidates['AF3_Score'] >= args.min_af3_score) | (df_candidates['AF3_Score'].isna())]
        intercepted = initial_len - len(df_candidates)
        if intercepted > 0:
            print(f"    - 🛡️ 灰度底噪防御生效: 拦截了 {intercepted} 个 AF3_Score < {args.min_af3_score} 的崩溃死数据。")
    
    raw_E = {}
    vh_keys_set, vl_keys_set = set(), set()
    max_k_in_data = 1
    
    for _, row in df_candidates.iterrows():
        vh_muts, vl_muts = parse_mutation_string(str(row['Name']))
        mut_tuple = tuple(sorted([f"VH_{m}" for m in vh_muts] + [f"VL_{m}" for m in vl_muts]))
        k = len(mut_tuple)
        if k == 0: continue
        if k > max_k_in_data: max_k_in_data = k
        if k == 1:
            if "VH_" in mut_tuple[0]: vh_keys_set.add(mut_tuple[0].replace("VH_", ""))
            if "VL_" in mut_tuple[0]: vl_keys_set.add(mut_tuple[0].replace("VL_", ""))
            
        dq = row.get(col_dockq, base_dockq) - base_dockq if not is_vhh and pd.notna(row.get(col_dockq)) else 0.0
        rm = row.get(col_rmsd, base_rmsd) - base_rmsd if pd.notna(row.get(col_rmsd)) else 0.0
        raw_E[mut_tuple] = (dq, rm)

    MBE_MAX_SUPPORT = min(7, max_k_in_data)
    I_dicts = extract_mbe_tensors(raw_E, max_k_support=MBE_MAX_SUPPORT)

    vh_keys = sorted(list(vh_keys_set))
    vl_keys = sorted(list(vl_keys_set))

    print(f"\n[*] 🧮 计算高斯生物学概率分布 (Sweet Spot K={mu}):")
    k_bins = range(args.min_muts, args.max_muts + 1)
    raw_weights = {k: math.exp(-((k - mu)**2) / (2 * args.gaussian_sigma**2)) for k in k_bins}
    total_weight = sum(raw_weights.values()) or 1
    ideal_quotas = {k: int(args.max_clinical_candidates * (w / total_weight)) for k, w in raw_weights.items()}
    remainder = args.max_clinical_candidates - sum(ideal_quotas.values())
    if mu in ideal_quotas: ideal_quotas[mu] += remainder

    print(f"\n[*] 🚀 启动分布式多体推演阵列 ({args.threads} Cores)...")
    tasks = []
    for k in k_bins:
        if ideal_quotas[k] <= 0: continue
        for vh_k in range(min(k + 1, args.max_vh + 1)):
            vl_k = k - vh_k
            if vh_k < len(vh_req) or vl_k < len(vl_req): continue
            
            if 0 <= vl_k <= args.max_vl and vh_k <= len(vh_keys) and vl_k <= len(vl_keys):
                math_combinations = math.comb(len(vh_keys) - len(vh_req), vh_k - len(vh_req)) * \
                                    math.comb(len(vl_keys) - len(vl_req), vl_k - len(vl_req))
                if math_combinations == 0: continue
                
                if math_combinations > args.mc_limit:
                    num_chunks = max(1, args.mc_limit // 500000)
                    samples_per_chunk = args.mc_limit // num_chunks
                    for chunk_idx in range(num_chunks):
                        tasks.append((k, "MC", (vh_keys, vl_keys, vh_k, vl_k, chunk_idx), [], samples_per_chunk, vh_req, vl_req))
                else:
                    vh_combos_list = [c for c in itertools.combinations(vh_keys, vh_k) if vh_req.issubset(c)] if vh_k > 0 else ([()] if not vh_req else [])
                    vl_combos_list = [c for c in itertools.combinations(vl_keys, vl_k) if vl_req.issubset(c)] if vl_k > 0 else ([()] if not vl_req else [])
                    if not vh_combos_list or not vl_combos_list: continue 
                    chunk_size = max(1, 2000000 // max(1, len(vl_combos_list)))
                    for i in range(0, len(vh_combos_list), chunk_size):
                        tasks.append((k, "Exact", vh_combos_list[i : i + chunk_size], vl_combos_list, 0, vh_req, vl_req))

    pools_by_k = {k: [] for k in k_bins}
    with ProcessPoolExecutor(max_workers=args.threads) as executor:
        futures = {executor.submit(evaluate_chunk, t[2], t[3], I_dicts, is_vhh, t[1], t[4], t[5], t[6]): t[0] for t in tasks}
        for future in as_completed(futures):
            pools_by_k[futures[future]].extend(future.result())

    df_pools = {}
    N_real = {}
    for k in k_bins:
        if not pools_by_k[k]:
            N_real[k] = 0
            df_pools[k] = pd.DataFrame()
            continue
        df_k = pd.DataFrame(pools_by_k[k], columns=['vh_muts', 'vl_muts', 'c_DockQ', 'c_RMSD'])
        df_k['Mut_Sig'] = df_k['vh_muts'].astype(str) + "_" + df_k['vl_muts'].astype(str)
        df_k.drop_duplicates(subset=['Mut_Sig'], inplace=True)
        df_pools[k] = df_k
        N_real[k] = len(df_k)

    Q_final = ideal_quotas.copy()
    for k in sorted(Q_final.keys()):
        if k >= mu: break
        if N_real[k] < Q_final[k]:
            overflow = Q_final[k] - N_real[k]
            if k + 1 in Q_final: Q_final[k+1] += overflow
            Q_final[k] = N_real[k]
            
    for k in sorted(Q_final.keys(), reverse=True):
        if k <= mu: break
        if N_real[k] < Q_final[k]:
            overflow = Q_final[k] - N_real[k]
            if k - 1 in Q_final: Q_final[k-1] += overflow
            Q_final[k] = N_real[k]
            
    if mu in Q_final and N_real.get(mu, 0) < Q_final[mu]:
        Q_final[mu] = N_real[mu]

    current_total = sum(Q_final.values())
    deficit = args.max_clinical_candidates - current_total
    
    if deficit > 0:
        distances = sorted(list(set(abs(k - mu) for k in k_bins if k != mu)))
        for d in distances:
            if deficit <= 0: break
            targets = [k for k in k_bins if abs(k - mu) == d and N_real.get(k, 0) > Q_final.get(k, 0)]
            if not targets: continue
            
            while deficit > 0 and targets:
                split = deficit // len(targets)
                remainder = deficit % len(targets)
                new_targets = []
                for i, k in enumerate(targets):
                    alloc = split + (1 if i < remainder else 0)
                    available = N_real[k] - Q_final[k]
                    if alloc >= available:
                        Q_final[k] += available
                        deficit -= available
                    else:
                        Q_final[k] += alloc
                        deficit -= alloc
                        new_targets.append(k)
                targets = new_targets

    print(f"\n[*] 🏆 启动 K 阶独立选拔 (Z-Score 降维防爆 + 二维物理对冲/单轴突刺)...")
    final_selected = []
    
    for k in k_bins:
        current_quota = Q_final[k]
        df_remain = df_pools[k].copy()
        if current_quota <= 0 or df_remain.empty: continue
        
        if len(df_remain) <= current_quota:
            for _, r in df_remain.iterrows():
                final_selected.append({'vh_muts': r['vh_muts'], 'vl_muts': r['vl_muts'], 'c_DockQ': r['c_DockQ'], 'c_RMSD': r['c_RMSD'], 'Bucket': f'K={k}', 'Track': 'All_Accepted'})
            continue

        std_rm = df_remain['c_RMSD'].std(ddof=0) + 1e-9
        z_rm = (df_remain['c_RMSD'] - df_remain['c_RMSD'].mean()) / std_rm
        
        if not is_vhh:
            std_dq = df_remain['c_DockQ'].std(ddof=0) + 1e-9
            z_dq = (df_remain['c_DockQ'] - df_remain['c_DockQ'].mean()) / std_dq
            df_remain['Z_Total'] = z_dq - z_rm
        else:
            df_remain['Z_Total'] = -z_rm
            
        df_remain.sort_values(by=['Z_Total', 'Mut_Sig'], ascending=[False, True], inplace=True)
        safe_pool_size = max(current_quota * 5, 20000)
        if len(df_remain) > safe_pool_size: df_remain = df_remain.head(safe_pool_size)
        df_remain.reset_index(drop=True, inplace=True)

        specialist_quota = int(current_quota * 0.30)
        selected_in_bucket = set()
        
        def pick_specialists(sort_col, ascending, track_name, track_quota):
            nonlocal selected_in_bucket
            df_sorted = df_remain[~df_remain['Mut_Sig'].isin(selected_in_bucket)].sort_values(by=[sort_col, 'Mut_Sig'], ascending=[ascending, True])
            picked = df_sorted.head(track_quota)
            for _, r in picked.iterrows():
                final_selected.append({'vh_muts': r['vh_muts'], 'vl_muts': r['vl_muts'], 'c_DockQ': r['c_DockQ'], 'c_RMSD': r['c_RMSD'], 'Bucket': f'K={k}', 'Track': f"Elite_{track_name}"})
                selected_in_bucket.add(r['Mut_Sig'])

        if is_vhh:
            pick_specialists('c_RMSD', True, 'RMSD', specialist_quota)
        else:
            half_q = specialist_quota // 2
            pick_specialists('c_DockQ', False, 'DockQ', half_q)
            pick_specialists('c_RMSD', True, 'RMSD', specialist_quota - half_q)

        remain_quota = current_quota - len(selected_in_bucket)
        if remain_quota > 0:
            df_pf = df_remain[~df_remain['Mut_Sig'].isin(selected_in_bucket)].copy()
            if not df_pf.empty:
                if is_vhh:
                    df_sorted = df_pf.sort_values(by='c_RMSD', ascending=True)
                    picked = df_sorted.head(remain_quota)
                    for _, r in picked.iterrows():
                        final_selected.append({'vh_muts': r['vh_muts'], 'vl_muts': r['vl_muts'], 'c_DockQ': r['c_DockQ'], 'c_RMSD': r['c_RMSD'], 'Bucket': f'K={k}', 'Track': 'Pareto_Front'})
                else:
                    costs = np.zeros((len(df_pf), 2))
                    costs[:, 0] = df_pf['c_RMSD'].values
                    costs[:, 1] = -df_pf['c_DockQ'].values
                    available_indices = np.arange(len(df_pf))
                    pareto_selected_indices = []
                    
                    while len(pareto_selected_indices) < remain_quota and len(available_indices) > 0:
                        current_costs = costs[available_indices]
                        is_efficient = np.ones(current_costs.shape[0], dtype=bool)
                        for i, c in enumerate(current_costs):
                            if is_efficient[i]:
                                dominated_by_c = np.all(current_costs >= c, axis=1) & np.any(current_costs > c, axis=1)
                                is_efficient[dominated_by_c] = False
                        front_indices = available_indices[is_efficient]
                        if len(pareto_selected_indices) + len(front_indices) > remain_quota:
                            needed = remain_quota - len(pareto_selected_indices)
                            pareto_selected_indices.extend(front_indices[:needed])
                            break
                        else:
                            pareto_selected_indices.extend(front_indices)
                            available_indices = available_indices[~is_efficient]
                            
                    picked = df_pf.iloc[pareto_selected_indices]
                    for _, r in picked.iterrows():
                        final_selected.append({'vh_muts': r['vh_muts'], 'vl_muts': r['vl_muts'], 'c_DockQ': r['c_DockQ'], 'c_RMSD': r['c_RMSD'], 'Bucket': f'K={k}', 'Track': 'Pareto_Front'})

    print(f"\n[*] 🔬 执行 CMC 红线拦截并挂载 ID 继承引擎...")
    os.makedirs(args.out_json_dir, exist_ok=True)
    
    final_selected.sort(key=variant_sort_key)
    
    out_rows = []
    json_jobs = []
    current_new_id = max_id_used + 1  
    valid_candidates_count = 0
    target_clinical_candidates = args.max_clinical_candidates
    
    def add_baseline(row_data, track_name):
        nonlocal current_new_id
        seq_vh, seq_vl = str(row_data.get('VH', '')), str(row_data.get('VL', ''))
        name = str(row_data['Name'])
        
        assigned_no = history_map.get(name, current_new_id)
        if assigned_no == current_new_id: current_new_id += 1
            
        job_name = f"{assigned_no:09d}_{name}"
        clean_vh = seq_vh.replace("-", "").replace("X", "").replace("*", "") if seq_vh and seq_vh != 'nan' else ""
        clean_vl = seq_vl.replace("-", "").replace("X", "").replace("*", "") if seq_vl and seq_vl != 'nan' else ""
        
        # 💎 V17.1 核心写入: 生成 AF3 专属 JSON
        af3_dict = create_af3_json(job_name, clean_vh, clean_vl)
        json_jobs.append((os.path.join(args.out_json_dir, f"{job_name}.json"), af3_dict))
        
        vh_pi, vl_pi = analyze_physicochemical(clean_vh), analyze_physicochemical(clean_vl)
        out_rows.append({
            'No': f'="{assigned_no:09d}"', 'Name': name, 'Bucket': 'Baseline', 'Recall_Track': track_name,
            'Mut_Count': 0, 'Predicted_Delta_DockQ': 0.0, 'Predicted_Delta_RMSD': 0.0,
            'VH_Length': vh_pi['Length'], 'VH_MW': vh_pi['MW'], 'VH_pI': vh_pi['pI'], 'VH_GRAVY': vh_pi['GRAVY'], 'VH_Instability': vh_pi['Instability'], 'VH_Charge_pH7.4': vh_pi['Charge_pH7.4'], 'VH_Glyco_Count': vh_pi['Glyco_Count'], 'VH_Glyco_Sites': vh_pi['Glyco_Sites'],
            'VL_Length': vl_pi['Length'], 'VL_MW': vl_pi['MW'], 'VL_pI': vl_pi['pI'], 'VL_GRAVY': vl_pi['GRAVY'], 'VL_Instability': vl_pi['Instability'], 'VL_Charge_pH7.4': vl_pi['Charge_pH7.4'], 'VL_Glyco_Count': vl_pi['Glyco_Count'], 'VL_Glyco_Sites': vl_pi['Glyco_Sites'],
            'VH': clean_vh, 'VL': clean_vl
        })

    if not parental_df.empty: add_baseline(p_row, 'Control_Parental')
    add_baseline(hum_base, 'Control_Humanized')

    for c in final_selected:
        if valid_candidates_count >= target_clinical_candidates: break
            
        vh_seq_final = apply_mutations(base_vh_seq, c['vh_muts'])
        vl_seq_final = apply_mutations(base_vl_seq, c['vl_muts'])
        vh_pi, vl_pi = analyze_physicochemical(vh_seq_final), analyze_physicochemical(vl_seq_final)

        if not args.disable_glyco_filter:
            if isinstance(vh_pi['Glyco_Count'], int) and vh_pi['Glyco_Count'] > base_vh_glyco: continue
            if not is_vhh and isinstance(vl_pi['Glyco_Count'], int) and vl_pi['Glyco_Count'] > base_vl_glyco: continue
            
        if args.max_vh_instability is not None and isinstance(vh_pi['Instability'], (int, float)) and vh_pi['Instability'] > args.max_vh_instability: continue
        if args.max_vl_instability is not None and not is_vhh and isinstance(vl_pi['Instability'], (int, float)) and vl_pi['Instability'] > args.max_vl_instability: continue
        if args.min_vh_pi is not None and isinstance(vh_pi['pI'], (int, float)) and vh_pi['pI'] < args.min_vh_pi: continue
        if args.max_vh_pi is not None and isinstance(vh_pi['pI'], (int, float)) and vh_pi['pI'] > args.max_vh_pi: continue
        if args.min_vl_pi is not None and not is_vhh and isinstance(vl_pi['pI'], (int, float)) and vl_pi['pI'] < args.min_vl_pi: continue
        if args.max_vl_pi is not None and not is_vhh and isinstance(vl_pi['pI'], (int, float)) and vl_pi['pI'] > args.max_vl_pi: continue
                
        vh_muts_sorted = sorted(c['vh_muts'], key=extract_pos) if c['vh_muts'] else []
        vl_muts_sorted = sorted(c['vl_muts'], key=extract_pos) if c['vl_muts'] else []
        
        vh_mut_str = "_".join(vh_muts_sorted) if vh_muts_sorted else "Humanized_Original"
        vl_mut_str = "_".join(vl_muts_sorted) if vl_muts_sorted else "Humanized_Original"
        full_name = f"{base_prefix}_VH_{vh_mut_str}_VL_{vl_mut_str}"
        
        assigned_no = history_map.get(full_name, current_new_id)
        if assigned_no == current_new_id: current_new_id += 1
            
        job_name = f"{assigned_no:09d}_{full_name}"
        
        # 💎 V17.1 核心写入: 生成 AF3 专属 JSON
        af3_dict = create_af3_json(job_name, vh_seq_final, vl_seq_final)
        json_jobs.append((os.path.join(args.out_json_dir, f"{job_name}.json"), af3_dict))
            
        out_rows.append({
            'No': f'="{assigned_no:09d}"', 'Name': full_name, 'Bucket': c['Bucket'], 'Recall_Track': c['Track'],
            'Mut_Count': len(c['vh_muts']) + len(c['vl_muts']),
            'Predicted_Delta_DockQ': round(c.get('c_DockQ', 0.0), 4),
            'Predicted_Delta_RMSD': round(c['c_RMSD'], 4),
            'VH_Length': vh_pi['Length'], 'VH_MW': vh_pi['MW'], 'VH_pI': vh_pi['pI'], 'VH_GRAVY': vh_pi['GRAVY'], 'VH_Instability': vh_pi['Instability'], 'VH_Charge_pH7.4': vh_pi['Charge_pH7.4'], 'VH_Glyco_Count': vh_pi['Glyco_Count'], 'VH_Glyco_Sites': vh_pi['Glyco_Sites'],
            'VL_Length': vl_pi['Length'], 'VL_MW': vl_pi['MW'], 'VL_pI': vl_pi['pI'], 'VL_GRAVY': vl_pi['GRAVY'], 'VL_Instability': vl_pi['Instability'], 'VL_Charge_pH7.4': vl_pi['Charge_pH7.4'], 'VL_Glyco_Count': vl_pi['Glyco_Count'], 'VL_Glyco_Sites': vl_pi['Glyco_Sites'],
            'VH': vh_seq_final, 'VL': vl_seq_final
        })
        valid_candidates_count += 1

    print(f"[*] 💾 并发极速落盘 (Fast I/O JSON)...")
    with ThreadPoolExecutor(max_workers=min(32, args.threads * 2)) as executor:
        executor.map(write_json_task, json_jobs)
        
    final_df = pd.DataFrame(out_rows)
    final_df.to_csv(args.out_csv, index=False, encoding='utf-8-sig')

    print(f"\n\033[32m[+] Stage 2 (V17.1 AF3 原生数据引擎版) 大满贯收官！\033[0m")
    print(f"    - 精准导出 AF3 JSON 变体: {len(final_df) - 2} 个")
    print(f"    - 文件已绝对定序并下发备用: {args.out_json_dir}/")

if __name__ == "__main__":
    main()