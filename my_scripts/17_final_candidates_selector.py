#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
项目名称: AI-Driven Antibody Humanization - 终极湿实验候选者挑选器 
脚本名称: 17_final_candidates_selector.py
脚本版本: V14.4 (The Gaussian Finalist Edition - 高斯大一统最终版)
作者: AI & Zengxin
=========================================================================================

【 📖 核心功能与使用帮助 】

此脚本是抗体人源化管线的“终极发牌官”，负责从 Stage 4 的全景评估大表（或仪表盘）中，
精选出最终交付给 CRO 公司进行湿实验合成的分子名单（默认 20~40 个）。

运行命令示例：
    python 17_final_candidates_selector.py ultimate_af3_full_report_dashboard.csv \
        --out_csv TOP_DreamTeam_Report.csv \
        --out_fasta TOP_DreamTeam_for_Synthesis.fasta \
        --top_k 20 \
        --sweet_spot_k -1 \
        --gaussian_sigma 1.5

【 🚀 V14.4 核心战略升级 (大一统对齐) 】
1. 【高斯微缩模型】: 废除旧版的 Conservative 等静态 5 级标签。根据传入的总配额 (top_k)，
   自动进行高斯比例缩放，并应用“向心聚拢+饥饿外扩”双向瀑布流，确保最终的 20 个湿实验
   分子在突变深度上依然呈现完美的生物学正态分布。
2. 【纯净双轴发牌】: 彻底剔除 ipTM 权重。双链抗体 (mAb) 在簇内严格采用 DockQ (活性) 
   与 RMSD (稳定性) 的双轨交替发牌；单链 (VHH) 采用 RMSD 单轴发牌。
3. 【全能红线防御】: 保留了 pLDDT 动态降级、RMSD 绝对拦截、Germline 种系底线以及 
   Glyco_Count 糖基化保护。
4. 【排版洁癖与格式死锁】: 全局严格使用 ="000000000" (09d) 格式保护 Excel 流水号，
   并将冗长的 VH、VL 序列列永远死锁在宽表的最末尾。
=========================================================================================
"""

import os
import argparse
import pandas as pd
import numpy as np
import re
import math
import warnings
from scipy.spatial.distance import pdist, squareform
from sklearn.cluster import AgglomerativeClustering
from sklearn.metrics import silhouette_score

warnings.filterwarnings("ignore")

# =========================================================================
# [算法组件 1] 突变特征提取与动态 Jaccard 聚类
# =========================================================================

def get_mutation_set(name):
    """解析序列名中的突变集合，用于 Jaccard 距离计算"""
    if name.endswith(('Parental_Murine', 'VH_Humanized_Original_VL_Humanized_Original')): return set()
    parts = re.split(r'_VH_|_VL_', name)
    muts = set()
    for part in parts[1:]:
        if part and part != "Humanized_Original":
            muts.update([m for m in part.split('_') if m])
    return muts

def dynamic_jaccard_clustering(mut_sets, max_search_k=10):
    """基于 Jaccard 距离和轮廓系数的动态层次聚类"""
    n_samples = len(mut_sets)
    if n_samples < 3: return np.zeros(n_samples, dtype=int)
        
    all_muts = sorted(list(set.union(*mut_sets))) if mut_sets else []
    if not all_muts: return np.zeros(n_samples, dtype=int)
        
    binary_matrix = np.zeros((n_samples, len(all_muts)), dtype=bool)
    for i, m_set in enumerate(mut_sets):
        for j, mut in enumerate(all_muts):
            if mut in m_set: binary_matrix[i, j] = True
                
    dist_array = pdist(binary_matrix, metric='jaccard')
    dist_matrix = squareform(dist_array)
    
    if np.max(dist_matrix) == 0: return np.zeros(n_samples, dtype=int)
        
    best_k, best_score, best_labels = 1, -1.0, np.zeros(n_samples, dtype=int)
    search_upper_bound = min(max_search_k, n_samples - 1)
    
    if search_upper_bound >= 2:
        for k in range(2, search_upper_bound + 1):
            clusterer = AgglomerativeClustering(n_clusters=k, metric='precomputed', linkage='average')
            labels = clusterer.fit_predict(dist_matrix)
            try:
                score = silhouette_score(dist_matrix, labels, metric='precomputed')
            except ValueError:
                score = -1.0
            if score > best_score:
                best_score, best_k, best_labels = score, k, labels
                
    return best_labels

# =========================================================================
# [算法组件 2] 簇内双轴交替抽样引擎 (Round-Robin Selection)
# =========================================================================

def cluster_and_select(df_bucket, quota, k_name, is_vhh):
    """在锁定的 K 值水池内部，执行聚类和交替发牌"""
    if df_bucket.empty or quota <= 0: return []
    df_pool = df_bucket.copy().reset_index(drop=True)
    
    # [全员录取机制]
    if len(df_pool) <= quota:
        df_pool['Cluster_ID'] = 0
        df_pool['Selection_Channel'] = 'All_Accepted_No_Filter'
        df_pool['Selected_Strategy'] = 'Universal'
        df_pool['Bucket'] = f"K={k_name}"
        return df_pool.to_dict('records')

    mut_sets = df_pool['Name'].apply(get_mutation_set).tolist()
    df_pool['Cluster_ID'] = dynamic_jaccard_clustering(mut_sets, max_search_k=min(quota, 10))
    
    # 建立家族队列字典 (剔除 ipTM，双轴回归物理本源)
    cluster_data = {}
    for c_id in df_pool['Cluster_ID'].unique():
        c_df = df_pool[df_pool['Cluster_ID'] == c_id].copy()
        
        if is_vhh:
            # VHH：锁死 RMSD 单轴求极小值
            q_rmsd = c_df.sort_values(by=['AF3_total_CDR_RMSD', 'AF3_pLDDT', 'Clean_No'], ascending=[True, False, True])['Clean_No'].tolist()
            cluster_data[c_id] = {"qs": [q_rmsd], "turn": 0}
        else:
            # mAb：DockQ(亲和力求极大) vs RMSD(形变求极小) 双轴交替
            q_dockq = c_df.sort_values(by=['AF3_DockQ', 'AF3_total_CDR_RMSD', 'Clean_No'], ascending=[False, True, True])['Clean_No'].tolist()
            q_rmsd = c_df.sort_values(by=['AF3_total_CDR_RMSD', 'AF3_DockQ', 'Clean_No'], ascending=[True, False, True])['Clean_No'].tolist()
            cluster_data[c_id] = {"qs": [q_dockq, q_rmsd], "turn": 0}

    selected_nos = []
    picked_set = set()
    axis_names = ["RMSD_Axis"] if is_vhh else ["DockQ_Axis", "RMSD_Axis"]
    selected_records = []
    
    while len(selected_nos) < quota and cluster_data:
        empty_clusters = []
        for c_id in list(cluster_data.keys()):
            if len(selected_nos) >= quota: break
            
            fam = cluster_data[c_id]
            qs_len = len(fam["qs"])
            picked_no, current_axis_name = None, None
            
            for _ in range(qs_len):
                axis_idx = fam["turn"] % qs_len
                curr_q = fam["qs"][axis_idx]
                current_axis_name = axis_names[axis_idx]
                fam["turn"] += 1
                
                while curr_q:
                    candidate = curr_q.pop(0)
                    if candidate not in picked_set:
                        picked_no = candidate
                        break
                if picked_no: break
            
            if picked_no:
                selected_nos.append(picked_no)
                picked_set.add(picked_no)
                
                row_dict = df_pool[df_pool['Clean_No'] == picked_no].iloc[0].to_dict()
                row_dict['Selection_Channel'] = 'Clustered_Round_Robin'
                row_dict['Selected_Strategy'] = f"K={k_name}_{current_axis_name}"
                row_dict['Bucket'] = f"K={k_name}"
                selected_records.append(row_dict)
            else:
                empty_clusters.append(c_id)
                
        for c_id in empty_clusters: del cluster_data[c_id]
            
    return selected_records

# =========================================================================
# [主干流程]
# =========================================================================

def main():
    parser = argparse.ArgumentParser(description="湿实验候选者大一统发牌器 (V14.4 高斯版)")
    parser.add_argument("dashboard_csv", help="Stage 4/Final 生成的完整宽表或决策仪表盘")
    parser.add_argument("--out_csv", default="TOP_DreamTeam_Report.csv", help="输出的梦之队精选名册")
    parser.add_argument("--out_fasta", default="TOP_DreamTeam_for_Synthesis.fasta", help="供合成的纯净 FASTA")
    parser.add_argument("--top_k", type=int, default=20, help="交付给湿实验的总序列配额 (默认 20)")
    parser.add_argument("--sweet_spot_k", type=int, default=-1, help="高斯分布甜点峰值 (-1则自动探测)")
    parser.add_argument("--gaussian_sigma", type=float, default=1.5, help="高斯分布方差")
    args = parser.parse_args()

    print(f"\n\033[36m[*] ================= The Wet-Lab Dream Team Selector =================\033[0m")
    
    try: df = pd.read_csv(args.dashboard_csv, encoding='utf-8-sig')
    except Exception: df = pd.read_csv(args.dashboard_csv)

    # 💎 09d 格式死锁：绝对安全的编号提取
    no_col = 'No' if 'No' in df.columns else df.columns[0]
    def safe_extract_no(val):
        if pd.isna(val): return None
        nums = re.findall(r'\d+', str(val))
        return f"{int(nums[0]):09d}" if nums else None
    df['Clean_No'] = df[no_col].apply(safe_extract_no)

    base_names = set()
    for name in df['Name']:
        match = re.match(r'^(.*?)(_VH_|_VL_|_Parental_Murine|$)', str(name))
        if match: base_names.add(match.group(1))

    total_k = args.top_k
    all_selected = []
    global_is_vhh = 'AF3_DockQ' not in df.columns or df['AF3_DockQ'].isna().all()

    for fam in sorted(list(base_names)):
        print(f"\n\033[33m[>>>] 正在收网抗体家族: {fam}\033[0m")
        df_fam = df[df['Name'].str.startswith(fam, na=False)].copy()
        is_vhh = 'AF3_DockQ' not in df_fam.columns or df_fam['AF3_DockQ'].isna().all()
        
        # 定位高斯中心
        mu = args.sweet_spot_k if args.sweet_spot_k != -1 else (6 if is_vhh else 7)
        print(f"    - 高斯微缩中心定位: K={mu} | 湿实验配额: {total_k} 个分子")
        
        try:
            base_row = df_fam[df_fam['Name'].str.endswith('Parental_Murine')].iloc[0]
            base_vh_glyco = base_row.get('VH_Glyco_Count', 0)
            base_vl_glyco = base_row.get('VL_Glyco_Count', 0)
        except:
            base_vh_glyco, base_vl_glyco = 99, 99

        # =====================================================================
        # 1. CMC 红线防线拦截 (物理底线不可逾越)
        # =====================================================================
        df_pool = df_fam[~df_fam['Name'].str.endswith(('Parental_Murine', 'VH_Humanized_Original_VL_Humanized_Original'))].copy()
        
        # 动态降级打捞机制 (保障人数底限)
        df_pool['AF3_pLDDT'] = pd.to_numeric(df_pool['AF3_pLDDT'], errors='coerce')
        pool_80 = df_pool[df_pool['AF3_pLDDT'] >= 80.0]
        if len(pool_80) >= total_k: df_pool = pool_80
        else:
            pool_75 = df_pool[df_pool['AF3_pLDDT'] >= 75.0]
            if len(pool_75) >= total_k: df_pool = pool_75
            else: df_pool = df_pool[df_pool['AF3_pLDDT'] >= 70.0]

        df_pool['AF3_total_CDR_RMSD'] = pd.to_numeric(df_pool['AF3_total_CDR_RMSD'], errors='coerce')
        df_pool = df_pool[df_pool['AF3_total_CDR_RMSD'] <= 4.0]

        if 'Germline Content' in df_pool.columns:
            df_pool['Germline Content'] = pd.to_numeric(df_pool['Germline Content'].astype(str).str.replace('%', ''), errors='coerce')
            if df_pool['Germline Content'].max() > 2.0: df_pool['Germline Content'] = df_pool['Germline Content'] / 100.0
            
            # 💎 动态同源度防线：VHH 放宽至 70%，双链 mAb 严守 75%
            germline_threshold = 0.70 if is_vhh else 0.75
            df_pool = df_pool[df_pool['Germline Content'] >= germline_threshold]
            print(f"    - [同源度红线检测] 当前阈值设定为: {germline_threshold*100}%")           
        
        if 'VH_Glyco_Count' in df_pool.columns:
            df_pool = df_pool[pd.to_numeric(df_pool['VH_Glyco_Count'], errors='coerce') <= base_vh_glyco]
        if not is_vhh and 'VL_Glyco_Count' in df_pool.columns:
            df_pool = df_pool[pd.to_numeric(df_pool['VL_Glyco_Count'], errors='coerce') <= base_vl_glyco]
        
        # 将 ipTM 转为数值仅供后续输出展示
        if 'AF3_ipTM' in df_pool.columns:
            df_pool['AF3_ipTM'] = pd.to_numeric(df_pool['AF3_ipTM'], errors='coerce')
        if not is_vhh:
            df_pool['AF3_DockQ'] = pd.to_numeric(df_pool['AF3_DockQ'], errors='coerce')

        if df_pool.empty:
            print(f"    [!] 警告: {fam} 家族的所有变体均跌破临床级红线，被迫跳过！")
            continue

        # =====================================================================
        # 2. 核心植入：高斯概率分布 + 双向瀑布流
        # =====================================================================
        # 防报错提取 K 值
        def extract_k(n):
            parts = re.split(r'_VH_|_VL_', str(n))
            count = 0
            if len(parts) >= 2 and parts[1] != "Humanized_Original": count += len([m for m in parts[1].split('_') if m])
            if len(parts) >= 3 and parts[2] != "Humanized_Original": count += len([m for m in parts[2].split('_') if m])
            return count
            
        df_pool['Mut_Count'] = df_pool['Name'].apply(extract_k)
        k_bins = sorted(df_pool['Mut_Count'].unique())
        
        raw_weights = {k: math.exp(-((k - mu)**2) / (2 * args.gaussian_sigma**2)) for k in k_bins}
        total_weight = sum(raw_weights.values())
        if total_weight == 0: total_weight = 1
        
        ideal_quotas = {k: int(total_k * (w / total_weight)) for k, w in raw_weights.items()}
        remainder = total_k - sum(ideal_quotas.values())
        if mu in ideal_quotas: ideal_quotas[mu] += remainder
        elif k_bins: ideal_quotas[k_bins[0]] += remainder
        
        N_real = {k: len(df_pool[df_pool['Mut_Count'] == k]) for k in k_bins}
        Q_final = ideal_quotas.copy()

        # 瀑布流 Step 1: 向心聚拢
        for k in sorted(k_bins):
            if k >= mu: break
            if N_real[k] < Q_final[k]:
                overflow = Q_final[k] - N_real[k]
                if k + 1 in Q_final: Q_final[k+1] += overflow
                Q_final[k] = N_real[k]
        for k in sorted(k_bins, reverse=True):
            if k <= mu: break
            if N_real[k] < Q_final[k]:
                overflow = Q_final[k] - N_real[k]
                if k - 1 in Q_final: Q_final[k-1] += overflow
                Q_final[k] = N_real[k]
        if mu in Q_final and N_real.get(mu, 0) < Q_final[mu]:
            Q_final[mu] = N_real[mu]

        # 瀑布流 Step 2: 饥饿外扩
        deficit = total_k - sum(Q_final.values())
        if deficit > 0:
            distances = sorted(list(set(abs(k - mu) for k in k_bins if k != mu)))
            for d in distances:
                if deficit <= 0: break
                targets = [k for k in k_bins if abs(k - mu) == d and N_real.get(k, 0) > Q_final.get(k, 0)]
                while deficit > 0 and targets:
                    split = deficit // len(targets)
                    rem_def = deficit % len(targets)
                    new_targets = []
                    for i, k in enumerate(targets):
                        alloc = split + (1 if i < rem_def else 0)
                        available = N_real[k] - Q_final[k]
                        actual = min(alloc, available)
                        Q_final[k] += actual
                        deficit -= actual
                        if Q_final[k] < N_real[k]: new_targets.append(k)
                    targets = new_targets
                    if split == 0: break

        fam_selected = []
        for k in k_bins:
            if Q_final[k] > 0:
                print(f"    - [微缩高斯分配] 锁定深度 K={k} : 拟分配配额 {Q_final[k]} 个分子")
                fam_selected.extend(cluster_and_select(df_pool[df_pool['Mut_Count'] == k], Q_final[k], k, is_vhh))

        # =====================================================================
        # 3. 兜底紧急救援机制 (应对极端残次库)
        # =====================================================================
        shortfall = total_k - len(fam_selected)
        if shortfall > 0:
            selected_nos = [x['Clean_No'] for x in fam_selected]
            pool_rescue = df_pool[~df_pool['Clean_No'].isin(selected_nos)].copy()
            if not pool_rescue.empty:
                print(f"    - [!] 触发紧急救援打捞: 全局弥补空缺 {shortfall} 个名额...")
                if is_vhh: 
                    rescue_df = pool_rescue.sort_values(by=['AF3_pLDDT', 'AF3_total_CDR_RMSD', 'Clean_No'], ascending=[False, True, True]).head(shortfall)
                else: 
                    rescue_df = pool_rescue.sort_values(by=['AF3_DockQ', 'AF3_total_CDR_RMSD', 'Clean_No'], ascending=[False, True, True]).head(shortfall)
                
                res_rescue = rescue_df.to_dict('records')
                for item in res_rescue:
                    item['Cluster_ID'], item['Selection_Channel'], item['Selected_Strategy'] = '-', 'Fallback_Rescue', 'Emergency_Affinity_Pick'
                fam_selected.extend(res_rescue)

        baselines = df_fam[df_fam['Name'].str.endswith(('Parental_Murine', 'VH_Humanized_Original_VL_Humanized_Original'))].to_dict('records')
        for b in baselines: b['Selected_Strategy'], b['Cluster_ID'], b['Selection_Channel'] = 'Control', '-', 'Control'
        all_selected.extend(baselines)
        all_selected.extend(fam_selected)

    final_roster = pd.DataFrame(all_selected).drop_duplicates(subset=['Name'])

    # =====================================================================
    # 4. 交付级表头重构与排版 (严苛遵循用户动线与 09d 格式)
    # =====================================================================
    mut_counter = 1
    mut_nos = []
    for name in final_roster['Name']:
        if str(name).endswith('Parental_Murine') or str(name).endswith('VH_Humanized_Original_VL_Humanized_Original'):
            mut_nos.append("-")
        else:
            mut_nos.append(str(mut_counter))
            mut_counter += 1
            
    final_roster['Mut_No'] = mut_nos
    # 强制 09d 保护壳死锁
    final_roster['No'] = '="' + final_roster['Clean_No'] + '"'

    all_cols = final_roster.columns.tolist()
    
    # 👑 【完全听从用户指令的排版: 序列沉底】
    core_cols = [
        'Mut_No', 'No', 'Name', 'Bucket', 'Cluster_ID', 'Selection_Channel', 'Selected_Strategy', 'Mut_Count',
        'VH_Length', 'VH_MW', 'VH_pI', 'VH_GRAVY', 'VH_Instability', 'VH_Charge_pH7.4', 'VH_Glyco_Count', 'VH_Glyco_Sites',
        'VL_Length', 'VL_MW', 'VL_pI', 'VL_GRAVY', 'VL_Instability', 'VL_Charge_pH7.4', 'VL_Glyco_Count', 'VL_Glyco_Sites',
        'AF3_DockQ', 'AF3_total_CDR_RMSD', 'AF3_pLDDT', 'AF3_pTM', 'AF3_ipTM',
        'ProGen2_VH_PPL', 'ProGen2_VL_PPL', 'ProGen2_Perplexity',
        'VH_DRB1_Score', 'VL_DRB1_Score', 'Global_DRB1_Score', 'Predicted_ADA_Rate(%)',
        'Germline Content', 'Heavy Germline Content', 'Light Germline Content',
        'Heavy V Germline', 'Heavy J Germline', 'Light V Germline', 'Light J Germline',
        'VH', 'VL'
    ]
    
    if global_is_vhh: core_cols = [c for c in core_cols if c not in ['AF3_ipTM', 'AF3_DockQ']]
        
    core_cols = [c for c in core_cols if c in all_cols]
    other_cols = [c for c in all_cols if c not in core_cols and c != 'Clean_No']
    final_roster = final_roster[core_cols + other_cols]
    
    final_roster.to_csv(args.out_csv, index=False, encoding='utf-8-sig')

    # =====================================================================
    # 5. 生成供 CRO 合成直接读取的 FASTA
    # =====================================================================
    with open(args.out_fasta, 'w') as f:
        for _, row in final_roster.iterrows():
            clean_no = str(row['No']).replace('="', '').replace('"', '')  # <--- 修正为脱壳逻辑
            name = str(row['Name'])
            vh, vl = str(row.get('VH', 'NA')).strip(), str(row.get('VL', 'NA')).strip()
            
            prefix = f"{clean_no}_" if clean_no and clean_no != 'None' else ""
            if vh not in ['nan', 'NA', '']: f.write(f">{prefix}{name}_VH\n{vh}\n")
            if vl not in ['nan', 'NA', '']: f.write(f">{prefix}{name}_VL\n{vl}\n")

    print(f"\n\033[32m[+] 🎉 湿实验梦之队集结完毕 (V14.4 高斯大一统最终版)！\033[0m")
    print(f"    - 【全线贯通】: 从 06 到 08 再到 17，高斯水池与双轴发牌逻辑已完美闭环。")
    print(f"    👉 决断报告书: {args.out_csv}")
    print(f"    👉 合成序列件: {args.out_fasta}")

if __name__ == "__main__":
    main()