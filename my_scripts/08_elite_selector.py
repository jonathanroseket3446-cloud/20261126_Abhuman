#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
项目名称: AI-Driven Antibody Humanization - Stage 3 终极精选引擎 
脚本名称: 08_elite_selector.py
脚本版本: V17.0 (The AF3 Gaussian Science Edition - 高斯动态水池与灰度拦截版)
作者: AI & Zengxin
=========================================================================================

【 📖 核心功能与使用帮助 】

此脚本是抗体人源化管线 Stage 3 的核心风控与抽样大脑。
负责从 Stage 2 产生的庞大变体库中，精选出最具代表性、且物理结构未散架的变体，
生成 JSON 文件送往 AlphaFold3 进行终极结构决战。

运行命令示例：
    python 08_elite_selector.py stage2_af3_structure_analysis.csv \
        --top_n 300 \
        --out_csv stage3_elite_300.csv \
        --out_json_dir stage3_af3_json \
        --out_fasta_dir stage3_af3_fasta \
        --min_af3_score 0.10

【 👑 V17.0 核心科学架构 (适配 AlphaFold3 体系) 】
1. 【灰度红线反转 (大换血)】: 彻底废除 pError！引入 AF3_Score (VHH:pTM, mAb:ipTM)。
   通过对外暴露 --min_af3_score 参数 (默认0.10全量放行)，允许自由控制模型拦截严格度，
   兼顾了物理空间的多样性探索与废品防爆。
2. 【高斯动态水池】: 完全对齐 06 脚本的高斯概率分布。根据靶点自动锚定甜点中心 (VHH=6, mAb=7)。
3. 【饥饿外扩双向瀑布流】: 杜绝名额浪费。优先向心聚拢防免疫原性失控；若名额不足，
   以中心为圆心向外荡开，100% 榨干设定配额。
4. 【Jaccard 层次聚类 + 轮廓寻优】: 在各个 K 阶水池内部，采用 Jaccard 距离与轮廓系数
   进行自动聚类，并利用双轴 Round-Robin 均衡发牌，保证送测分子极具结构多样性。
=========================================================================================
"""

import os
import sys
import re
import json
import argparse
import math
import numpy as np
import pandas as pd
import warnings

# 导入高级聚类与距离测算模块
from scipy.spatial.distance import pdist, squareform
from sklearn.cluster import AgglomerativeClustering
from sklearn.metrics import silhouette_score

# 忽略特定环境下的底层计算警告
warnings.filterwarnings("ignore")

# =========================================================================================
# [算法组件 1] 核心序列解析与特征提取
# =========================================================================================

def extract_mutation_count(name):
    """从序列规范命名中解析总回复突变数 (K值)"""
    if name.endswith(('Parental_Murine', 'VH_Humanized_Original_VL_Humanized_Original')): return 0
    parts = re.split(r'_VH_|_VL_', name)
    count = 0
    if len(parts) >= 2 and parts[1] != "Humanized_Original":
        count += len([m for m in parts[1].split('_') if m])
    if len(parts) >= 3 and parts[2] != "Humanized_Original":
        count += len([m for m in parts[2].split('_') if m])
    return count

def get_mutation_set(name):
    """将序列名中的突变解析为纯净的 Set 集合，用于后续 Jaccard 计算"""
    if name.endswith(('Parental_Murine', 'VH_Humanized_Original_VL_Humanized_Original')): return set()
    parts = re.split(r'_VH_|_VL_', name)
    muts = set()
    for part in parts[1:]:
        if part and part != "Humanized_Original":
            muts.update([m for m in part.split('_') if m])
    return muts

# =========================================================================================
# [算法组件 2] 顶尖数据科学引擎：Jaccard 层次聚类与轮廓系数动态寻优
# =========================================================================================

def dynamic_jaccard_clustering(mut_sets, max_search_k=20):
    """
    核心黑科技：完全数据驱动的动态聚类引擎。
    不再猜测聚类数，而是计算轮廓系数自动寻找最佳 K 簇值。
    """
    n_samples = len(mut_sets)
    if n_samples < 3:
        return np.zeros(n_samples, dtype=int)
        
    all_muts = sorted(list(set.union(*mut_sets))) if mut_sets else []
    if not all_muts: 
        return np.zeros(n_samples, dtype=int)
        
    binary_matrix = np.zeros((n_samples, len(all_muts)), dtype=bool)
    for i, m_set in enumerate(mut_sets):
        for j, mut in enumerate(all_muts):
            if mut in m_set:
                binary_matrix[i, j] = True
                
    dist_array = pdist(binary_matrix, metric='jaccard')
    dist_matrix = squareform(dist_array)
    
    if np.max(dist_matrix) == 0:
        return np.zeros(n_samples, dtype=int)
        
    best_k = 1
    best_score = -1.0
    best_labels = np.zeros(n_samples, dtype=int)
    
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
                best_score = score
                best_k = k
                best_labels = labels
                
    print(f"        -> 🔬 Jaccard 聚类: 扫描样本 {n_samples} 个 -> 锁定最佳衍生簇数: {best_k} (轮廓系数: {best_score:.3f})")
    return best_labels

# =========================================================================================
# [算法组件 3] 多轨分发与双轴轮询选拔
# =========================================================================================

def multi_channel_k_selection(df_k_pool, quota, k_name, is_vhh):
    """
    【K阶水池抽样引擎】：执行 30% 霸主特招 + 70% Jaccard聚类轮询。
    """
    if df_k_pool.empty or quota <= 0: 
        return pd.DataFrame(), 0, 0
        
    df_b = df_k_pool.copy().reset_index(drop=True)
    df_b['Selection_Channel'] = np.nan
    df_b['Selection_Channel'] = df_b['Selection_Channel'].astype(object)
    
    if len(df_b) <= quota:
        df_b['Selection_Channel'] = 'All_Accepted_No_Filter'
        df_b['Bucket'] = k_name
        return df_b, 0, len(df_b)

    selected_indices = set()
    
    # -------------------------------------------------------------------------
    # [通道 1]: 单项霸主特招 (锁死 30%，防止聚类中庸化淘汰极值天才)
    # -------------------------------------------------------------------------
    specialist_quota = min(quota, max(1, int(quota * 0.30))) 
    
    if is_vhh:
        rmsd_champs = df_b.sort_values(by=['total_CDR_RMSD', 'Clean_No'], ascending=[True, True]).index[:specialist_quota]
        dockq_champs = []
    else:
        dq_q = specialist_quota // 2
        rm_q = specialist_quota - dq_q
        dockq_champs = df_b.sort_values(by=['DockQ', 'Clean_No'], ascending=[False, True]).index[:dq_q]
        rmsd_champs = df_b.sort_values(by=['total_CDR_RMSD', 'Clean_No'], ascending=[True, True]).index[:rm_q]

    if not is_vhh:
        for idx in dockq_champs:
            selected_indices.add(idx)
            df_b.at[idx, 'Selection_Channel'] = 'Specialist_Top_DockQ'
            
    for idx in rmsd_champs: 
        if idx in selected_indices: df_b.at[idx, 'Selection_Channel'] += '_&_RMSD'
        else:
            selected_indices.add(idx)
            df_b.at[idx, 'Selection_Channel'] = 'Specialist_Top_RMSD'
            
    ch_1_count = len(selected_indices)
    
    # -------------------------------------------------------------------------
    # [通道 2]: 动态层次聚类 + Round-Robin 发牌轮询 (剩余 70% 核心区)
    # -------------------------------------------------------------------------
    remaining_quota = quota - ch_1_count
    df_cluster_pool = df_b.drop(index=list(selected_indices)).copy()
    
    if len(df_cluster_pool) > 0 and remaining_quota > 0:
        mut_sets = df_cluster_pool['Name'].apply(get_mutation_set).tolist()
        df_cluster_pool['Cluster'] = dynamic_jaccard_clustering(mut_sets, max_search_k=15)
            
        cluster_data = {}
        for c_id in df_cluster_pool['Cluster'].unique():
            c_df = df_cluster_pool[df_cluster_pool['Cluster'] == c_id].copy()
            
            if is_vhh:
                q_str = c_df.sort_values(by=['total_CDR_RMSD', 'Clean_No'], ascending=[True, True])['Clean_No'].tolist()
                cluster_data[c_id] = {"str_q": q_str, "mode": "single"}
            else:
                q_act = c_df.sort_values(by=['DockQ', 'total_CDR_RMSD', 'Clean_No'], ascending=[False, True, True])['Clean_No'].tolist()
                q_str = c_df.sort_values(by=['total_CDR_RMSD', 'DockQ', 'Clean_No'], ascending=[True, False, True])['Clean_No'].tolist()
                cluster_data[c_id] = {"act_q": q_act, "str_q": q_str, "mode": "dual", "turn": 0}

        rr_selected_nos = []
        picked_in_rr = set()
        
        while len(rr_selected_nos) < remaining_quota and cluster_data:
            empty_clusters = []
            for c_id in list(cluster_data.keys()):
                if len(rr_selected_nos) >= remaining_quota: break
                
                picked_no = None
                fam = cluster_data[c_id]
                
                if fam["mode"] == "single":
                    while fam["str_q"]:
                        candidate = fam["str_q"].pop(0)
                        if candidate not in picked_in_rr:
                            picked_no = candidate
                            break
                else:
                    qs = [fam["act_q"], fam["str_q"]]
                    for _ in range(2):
                        curr_q = qs[fam["turn"] % 2]
                        fam["turn"] += 1
                        while curr_q:
                            candidate = curr_q.pop(0)
                            if candidate not in picked_in_rr:
                                picked_no = candidate
                                break
                        if picked_no: break
                
                if picked_no:
                    rr_selected_nos.append(picked_no)
                    picked_in_rr.add(picked_no)
                else:
                    empty_clusters.append(c_id)
                    
            for c_id in empty_clusters: del cluster_data[c_id]
                
        selected_idx_ch2 = df_cluster_pool[df_cluster_pool['Clean_No'].isin(rr_selected_nos)].index
        for idx in selected_idx_ch2:
            selected_indices.add(idx)
            df_b.at[idx, 'Selection_Channel'] = 'Hierarchical_Cluster_Round_Robin'

    ch_2_count = len(selected_indices) - ch_1_count
    df_b['Bucket'] = k_name
    
    return df_b.loc[list(selected_indices)].copy(), ch_1_count, ch_2_count

# =========================================================================================
# [主控总线] 高斯水池、双向瀑布流防爆与数据输出
# =========================================================================================

def main():
    parser = argparse.ArgumentParser(description="Stage 3 Elite Selector (V17.0 AF3 灰度拦截高斯聚类选拔版)")
    parser.add_argument("report_file", help="Stage 2 缝合总表 (包含 AF3_Score 的 CSV 格式)")
    parser.add_argument("--top_n", type=int, default=300, help="每家族录取总配额 (默认: 300)")
    parser.add_argument("--sweet_spot_k", type=int, default=-1, help="高斯分布甜点峰值 (-1则自动探测: VHH=6, mAb=7)")
    parser.add_argument("--gaussian_sigma", type=float, default=1.5, help="高斯分布方差 (控制曲线胖瘦)")
    
    # 💎 V17.0 核心置换：新增 AF3_Score 置信度防爆参数 (默认极低，仅阻断严重死数据)
    parser.add_argument("--min_af3_score", type=float, default=0.10, help="AF3 结构置信度废品拦截线 (默认: 0.10，全量放行)")
    
    parser.add_argument("--out_csv", default="stage3_elite_300.csv", help="输出精英宽表")
    parser.add_argument("--out_json_dir", default="stage3_af3_json", help="下发 AF3 的 JSON 目录")
    parser.add_argument("--out_fasta_dir", default="stage3_af3_fasta", help="查阅 FASTA 目录")
    args = parser.parse_args()

    print(f"\n\033[36m[*] =================== Stage 3 高斯水池动态聚类选拔 (V17.0) ===================\033[0m")
    
    try:
        df = pd.read_csv(args.report_file, encoding='utf-8-sig')
    except Exception:
        df = pd.read_csv(args.report_file)

    # 提取编号作为绝对排序基线 (💎 全局锁定 09d，坚决服从规范)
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
    
    all_elite_dfs = []

    for base_name in sorted(list(base_names)):
        print(f"\n\033[33m[>>>] 正在处理家族: {base_name}\033[0m")
        df_fam = df[df['Name'].str.startswith(base_name, na=False)].copy()
        
        is_vhh = 'DockQ' not in df_fam.columns or df_fam['DockQ'].isna().all()
        mu = args.sweet_spot_k if args.sweet_spot_k != -1 else (6 if is_vhh else 7)
        
        # 强制格式化核心物理指标
        df_fam['total_CDR_RMSD'] = pd.to_numeric(df_fam['total_CDR_RMSD'], errors='coerce')
        if not is_vhh: df_fam['DockQ'] = pd.to_numeric(df_fam['DockQ'], errors='coerce')
        
        # 💎 V17.0 换装 AF3 原生置信度引擎
        af3_score_col = 'AF3_Score' if 'AF3_Score' in df_fam.columns else None
        if af3_score_col: 
            df_fam[af3_score_col] = pd.to_numeric(df_fam[af3_score_col], errors='coerce')

        # ---------------------------------------------------------
        # 1. 物理零点基准提取 (Baseline Recognition)
        # ---------------------------------------------------------
        try:
            parental = df_fam[df_fam['Name'].str.endswith('Parental_Murine', na=False)].iloc[0:1].copy()
            hum_base = df_fam[df_fam['Name'].str.endswith(('VH_Humanized_Original_VL_Humanized_Original'), na=False)].iloc[0:1].copy()
            base_rmsd = hum_base['total_CDR_RMSD'].iloc[0]
            print(f"    - 本家族原点数值 -> RMSD: {base_rmsd:.2f}Å | 甜点水池中心锚定: K={mu}")
        except IndexError:
            print(f"    [!] 致命错误: 家族 {base_name} 缺失对照组基线，无法执行过滤，跳过。")
            continue

        df_candidates = df_fam[~df_fam['Name'].str.endswith(('Parental_Murine', 'VH_Humanized_Original_VL_Humanized_Original'), na=False)].copy()
        if len(df_candidates) == 0: continue
        
        # ---------------------------------------------------------
        # 2. 💎 核心防线：灰度物理拦截 (抵御算崩废品，其余全量放行)
        # ---------------------------------------------------------
        initial_count = len(df_candidates)
        
        # 条件 1: RMSD 绝不允许 > 5.0 (骨架严重扭曲废弃)
        condition_rmsd = df_candidates['total_CDR_RMSD'] <= 5.0
        
        # 条件 2: 换装 AF3_Score 灰度拦截。得分越大越好。
        if af3_score_col:
            # 允许 NA 通过防止错杀
            condition_af3 = (df_candidates[af3_score_col] >= args.min_af3_score) | (df_candidates[af3_score_col].isna())
            df_valid = df_candidates[condition_rmsd & condition_af3].copy()
            print(f"    - 🛡️ 灰度拦截生效: AF3_Score 阀门设定为 >= {args.min_af3_score}")
        else:
            df_valid = df_candidates[condition_rmsd].copy()
            print("    [!] 提示: 未挂载 AF3_Score 拦截，仅使用 RMSD <= 5.0 作为物理拦截底线。")
            
        intercepted = initial_count - len(df_valid)
        print(f"    - 🛡️ 废品拦截结算：放行 {len(df_valid)} 条，截杀极端严重废品 {intercepted} 条。")

        if len(df_valid) == 0: 
            print(f"    [!] 警告: 该家族所有变体均被物理红线拦截，已全军覆没！")
            continue

        # ---------------------------------------------------------
        # 3. 高斯动态水池与双向瀑布流算法
        # ---------------------------------------------------------
        df_valid['Mut_Count'] = df_valid['Name'].apply(extract_mutation_count)
        k_bins = sorted(df_valid['Mut_Count'].unique())
        
        raw_weights = {k: math.exp(-((k - mu)**2) / (2 * args.gaussian_sigma**2)) for k in k_bins}
        total_weight = sum(raw_weights.values())
        if total_weight == 0: total_weight = 1
        
        ideal_quotas = {k: int(args.top_n * (raw_weights[k] / total_weight)) for k in k_bins}
        remainder = args.top_n - sum(ideal_quotas.values())
        if mu in ideal_quotas: ideal_quotas[mu] += remainder
        elif k_bins: ideal_quotas[k_bins[0]] += remainder
        
        N_real = {k: len(df_valid[df_valid['Mut_Count'] == k]) for k in k_bins}
        Q_final = ideal_quotas.copy()

        # 🌊 瀑布流 Step 1：向心聚拢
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

        # 🌊 瀑布流 Step 2：饥饿补偿外扩
        deficit = args.top_n - sum(Q_final.values())
        if deficit > 0:
            print(f"    - ⚠️ 检测到中心甜点区枯竭，激活向外荡开【饥饿补偿】引擎提取 {deficit} 个空缺...")
            distances = sorted(list(set(abs(k - mu) for k in k_bins if k != mu)))
            for d in distances:
                if deficit <= 0: break
                targets = [k for k in k_bins if abs(k - mu) == d and N_real.get(k, 0) > Q_final.get(k, 0)]
                if not targets: continue
                
                while deficit > 0 and targets:
                    split = deficit // len(targets)
                    remainder_def = deficit % len(targets)
                    new_targets = []
                    for i, k in enumerate(targets):
                        alloc = split + (1 if i < remainder_def else 0)
                        available = N_real[k] - Q_final[k]
                        actual = min(alloc, available)
                        Q_final[k] += actual
                        deficit -= actual
                        if Q_final[k] < N_real[k]: new_targets.append(k)
                    targets = new_targets
                    if split == 0: break

        # ---------------------------------------------------------
        # 4. 执行桶内 Jaccard 聚类抽样
        # ---------------------------------------------------------
        family_selected_dfs = []
        for k in k_bins:
            if Q_final[k] > 0:
                k_df = df_valid[df_valid['Mut_Count'] == k]
                print(f"    - [K={k} 水池]: 真实库容 {len(k_df):,} -> 锁定配额 {Q_final[k]:,}")
                res_df, ch1, ch2 = multi_channel_k_selection(k_df, Q_final[k], f'K={k}', is_vhh)
                family_selected_dfs.append(res_df)

        elite_df = pd.concat(family_selected_dfs, ignore_index=True) if family_selected_dfs else pd.DataFrame()
        
        parental['Bucket'], parental['Selection_Channel'], parental['Mut_Count'] = 'Baseline', 'Control', 0
        hum_base['Bucket'], hum_base['Selection_Channel'], hum_base['Mut_Count'] = 'Baseline', 'Control', 0
        all_elite_dfs.append(pd.concat([parental, hum_base, elite_df]).drop_duplicates(subset=['Name']))

    # =========================================================================
    # [数据下发] 输出高度防御性 JSON, FASTA 与大表
    # =========================================================================
    if not all_elite_dfs:
        print("[!] 致命错误: 无效选拔数据。")
        sys.exit(1)

    final_output_df = pd.concat(all_elite_dfs).drop_duplicates(subset=['Name'])
    
    os.makedirs(args.out_fasta_dir, exist_ok=True)
    os.makedirs(args.out_json_dir, exist_ok=True)
    
    for _, row in final_output_df.iterrows():
        clean_no, name = row['Clean_No'], row['Name']
        vh_seq = str(row.get('VH', "NA")).strip().replace('-', '').replace('*', '')
        vl_seq = str(row.get('VL', "NA")).strip().replace('-', '').replace('*', '')
        
        job_name = f"{clean_no}_{name}"
        
        vh_ok = pd.notna(vh_seq) and vh_seq not in ["nan", "NA", ""]
        vl_ok = pd.notna(vl_seq) and vl_seq not in ["nan", "NA", ""]
        
        with open(os.path.join(args.out_fasta_dir, f"{job_name}.fasta"), 'w') as f:
            if vh_ok: f.write(f">{job_name}_VH\n{vh_seq}\n")
            if vl_ok: f.write(f">{job_name}_VL\n{vl_seq}\n")

        af3_seqs = []
        if vh_ok: af3_seqs.append({"protein": {"id": ["A"], "sequence": vh_seq, "modifications": []}})
        if vl_ok: af3_seqs.append({"protein": {"id": ["B"], "sequence": vl_seq, "modifications": []}})
        af3_data = {"name": job_name, "modelSeeds": [1], "sequences": af3_seqs, "bondedAtomPairs": [], "dialect": "alphafold3", "version": 1}
        
        with open(os.path.join(args.out_json_dir, f"{job_name}.json"), 'w') as jf:
            json.dump(af3_data, jf, indent=2)

    final_output_df['No'] = '="' + final_output_df['Clean_No'] + '"'
    final_output_df.drop(columns=['Clean_No', 'Cluster'], inplace=True, errors='ignore')
    
    all_cols = final_output_df.columns.tolist()
    front_cols = ['No', 'Name', 'Bucket', 'Selection_Channel', 'Mut_Count']
    if not is_vhh: front_cols.append('DockQ')
    front_cols.append('total_CDR_RMSD')
    
    # 💎 将 AF3_Score 牢牢钉在表头核心前方
    if af3_score_col: front_cols.append(af3_score_col)
    
    front_cols.extend(['VH', 'VL'])
    
    cols_order = [c for c in front_cols if c in all_cols] + [c for c in all_cols if c not in front_cols]
    final_output_df[cols_order].to_csv(args.out_csv, index=False, encoding='utf-8-sig')
    
    print(f"\n\033[32m[+] 🎉 Stage 3 高斯聚类科学选拔大功告成！锁定 {len(final_output_df)} 个精英分子。\033[0m")
    print(f"    - 【零浪费分发】: 双向瀑布流已将合成配额执行到极致，高风险深层突变被有效遏制。")
    print(f"    - 【多样性监控】: Jaccard 层次聚类与双轴轮询已确保送测分子具备绝对的骨架拓扑多样性。")
    print(f"    - 【完美向下兼容】: JSON 序列极其纯净，准备交由 AF3 进行终极工业决战！")

if __name__ == "__main__":
    main()