# -*- coding: utf-8 -*-
"""
免疫原性核心打分引擎 (Immunogenicity Scoring Engine)
功能:
    1. 坐标体系对齐与跨结构域 (Boundary) 物理标注。
    2. 基于 Core-Centric 的核心肽聚合并集算分 (彻底解决滑动窗口引起的重叠计算虚高)。
    3. 构建 Lonza 热力学评估矩阵 (含 Filter_Status 与 得分汇总)。
"""
import os
import pandas as pd
from modules.annotator import get_peptide_region
import config

def get_gene_family(allele):
    """根据等位基因名称判定所属大类，用于后续的分数加权和报告分组"""
    if allele.startswith("DRB1"): return "DRB1"
    if allele.startswith("DRB3") or allele.startswith("DRB4") or allele.startswith("DRB5"): return "DRB3/4/5"
    if "DPA" in allele or "DPB" in allele: return "DP"
    if "DQA" in allele or "DQB" in allele: return "DQ"
    return "Other"

def calculate_scores(df_predictions, region_map, filter_engine, chain_name, inter_dir, sequence):
    """
    执行高危表位筛选与核心算分逻辑。
    返回的 7 个对象顺序与 main.py 严格一致，请勿随意更改。
    """
    if df_predictions.empty: 
        return pd.DataFrame(), pd.DataFrame(), pd.DataFrame(), pd.DataFrame(), pd.DataFrame(), set(), pd.DataFrame()

    # ==========================================
    # 1. 基础数据处理与坐标体系映射
    # ==========================================
    # 计算 9-mer 核心肽在 15-mer 侧翼框架中的偏移量
    df_predictions['Core_Offset'] = df_predictions.apply(
        lambda x: str(x['Peptide']).find(str(x['Core'])) if str(x['Core']) in str(x['Peptide']) else 0, axis=1
    )
    # 计算出核心肽在全长抗体序列中的绝对物理起点 (保持 1-based)
    df_predictions['Core_Pos'] = df_predictions['Pos'] + df_predictions['Core_Offset']
    # 映射该核心肽所处的区域 (传入 Core_Pos - 1 以适配 0-based 的 region_map)
    df_predictions['Region'] = df_predictions['Core_Pos'].apply(lambda x: get_peptide_region(x - 1, region_map, 9))
    
    df_predictions['Gene_Family'] = df_predictions['MHC'].apply(get_gene_family)
    df_predictions['Frequency'] = df_predictions['MHC'].map(config.ALLELE_FREQUENCIES).fillna(0.0)

    # ==========================================
    # 2. 串联双重免疫耐受过滤 (安检门)
    # ==========================================
    # 针对每一个 9-mer 核心评估是否被天然胚系或高丰度蛋白质组免疫耐受
    df_predictions['Filter_Status'] = df_predictions['Core'].apply(filter_engine.get_filter_status)
    df_predictions['Is_Germline'] = df_predictions['Filter_Status'].apply(lambda x: x == 'Self (Germline)')
    df_predictions['TCR_Abundance'] = df_predictions['Filter_Status'].apply(
        lambda x: float(str(x).replace('High-Abundance (', '').replace(')', '')) if 'High-Abundance' in str(x) else 0.0
    )

    # ==========================================
    # 3. 危险等级判定 (Lonza 金标准)
    # ==========================================
    # DRB1 & DRB3/4/5 家族：强(S)中(M)结合均算作危险。
    # DQ & DP 家族：仅强(S)结合算作危险。
    def determine_critical(row):
        if row['BindLevel'] == 'S': return True
        if row['BindLevel'] == 'M' and row['Gene_Family'] in ['DRB1', 'DRB3/4/5']: return True
        return False
        
    df_predictions['Is_Critical'] = df_predictions.apply(determine_critical, axis=1)

    # ==========================================
    # 4. 生成 Table 1 家族命中宏观统计矩阵
    # ==========================================
    table1_data = []
    for fam in ['DRB1', 'DRB3/4/5', 'DQ', 'DP']:
        fam_df = df_predictions[df_predictions['Gene_Family'] == fam]
        # 统计独立的核心位点数 (unique Core_Pos)，而非多肽条数
        s_non = len(fam_df[(fam_df['BindLevel'] == 'S') & (fam_df['Filter_Status'] == 'Non-filtered')]['Core_Pos'].unique())
        s_fil = len(fam_df[(fam_df['BindLevel'] == 'S') & (fam_df['Filter_Status'] != 'Non-filtered')]['Core_Pos'].unique())
        m_non = len(fam_df[(fam_df['BindLevel'] == 'M') & (fam_df['Filter_Status'] == 'Non-filtered')]['Core_Pos'].unique())
        m_fil = len(fam_df[(fam_df['BindLevel'] == 'M') & (fam_df['Filter_Status'] != 'Non-filtered')]['Core_Pos'].unique())
        
        table1_data.append({
            'Gene_Family': fam,
            'S': f"{s_non} ({s_fil})",
            'M': f"{m_non} ({m_fil})",
            'Chain': chain_name
        })
    table1 = pd.DataFrame(table1_data)

    # ==========================================
    # 5. 核心肽本位 (Core-Centric) 聚合并集算分
    # ==========================================
    pos_records = []         # 供热图绘制的坐标级数据
    critical_records = []    # 供报告输出的高危表位明细
    matrix_records = []      # Lonza 等位基因红绿矩阵
    unique_score_alleles = set() # 仅追踪激发真实得分的风险基因
    
    seq_len = len(region_map)
    
    # 逐个物理位置严格扫描，确保数据轴连续以绘制完美的图表
    for pos in range(1, seq_len + 1):
        pos_df = df_predictions[df_predictions['Core_Pos'] == pos]
        if pos_df.empty:
            pos_records.append({
                'Core_Pos': pos, 'Region': region_map[pos-1] if pos-1 < seq_len else '', 
                'Epitope_Score': 0.0, 'S_Count_Score': 0, 'M_Count_Score': 0, 'S_Count_All': 0, 'M_Count_All': 0
            })
            continue
            
        region_str = pos_df['Region'].iloc[0]
        core_str = pos_df['Core'].iloc[0]
        filter_status_str = pos_df['Filter_Status'].iloc[0]
        
        # 构建 Lonza Matrix 包含安检结果的基础字段
        matrix_row = {
            'Core_Pos': pos, 
            'Core': core_str, 
            'Region': region_str,
            'Filter_Status': filter_status_str
        }
        
        # 记录该核心肽对于各个基因的结合状态 (S>M>s>m)
        for allele, allele_df in pos_df.groupby('MHC'):
            if any((allele_df['BindLevel'] == 'S') & (allele_df['Filter_Status'] == 'Non-filtered')):
                matrix_row[allele] = 'S'
            elif any((allele_df['BindLevel'] == 'M') & (allele_df['Filter_Status'] == 'Non-filtered')):
                matrix_row[allele] = 'M'
            elif any((allele_df['BindLevel'] == 'S') & (allele_df['Filter_Status'] != 'Non-filtered')):
                matrix_row[allele] = 's'
            elif any((allele_df['BindLevel'] == 'M') & (allele_df['Filter_Status'] != 'Non-filtered')):
                matrix_row[allele] = 'm'

        # Bypass 修复：严格踢出免疫耐受项，只对拥有真实威胁的多肽进行评估
        non_filtered = pos_df[pos_df['Filter_Status'] == 'Non-filtered']
        if non_filtered.empty:
            matrix_row['Epitope_Score'] = 0.0
            matrix_records.append(matrix_row)
            pos_records.append({
                'Core_Pos': pos, 'Region': region_str, 'Epitope_Score': 0.0,
                'S_Count_Score': 0, 'M_Count_Score': 0, 'S_Count_All': 0, 'M_Count_All': 0
            })
            continue

        # 等位基因并集 (Union Aggregation)：取同一 Core 下所有侧翼结合最好的记录 (最小 Rank)
        union_hits = non_filtered.loc[non_filtered.groupby('MHC')['Rank'].idxmin()]
        s_cnt_all = sum(union_hits['BindLevel'] == 'S')
        m_cnt_all = sum(union_hits['BindLevel'] == 'M')
        
        crit_hits = union_hits[union_hits['Is_Critical']]
        drb1_crit_hits = crit_hits[crit_hits['Gene_Family'] == 'DRB1']
        
        score = 0.0
        s_cnt_score, m_cnt_score = 0, 0
        calc_formula = "N/A"
        all_risk_alleles = sorted(crit_hits['MHC'].tolist())
        
        # 定量算分引擎 (定量总分有且仅由 DRB1 家族的高危表位累加产生)
        if not drb1_crit_hits.empty:
            base_score = 0.0
            formula_parts = []
            for _, r in drb1_crit_hits.iterrows():
                weight = config.WEIGHT_S if r['BindLevel'] == 'S' else config.WEIGHT_M
                base_score += r['Frequency'] * weight
                formula_parts.append(f"({r['Frequency']:.2f}*{weight:.1f})")
                if r['BindLevel'] == 'S': s_cnt_score += 1
                elif r['BindLevel'] == 'M': m_cnt_score += 1
                
            num_unique_drb1 = drb1_crit_hits['MHC'].nunique()
            # 根据混杂度系数对可同时结合多个不同 HLA 的区域进行非线性惩罚/平滑
            score = base_score * (num_unique_drb1 ** config.PROMISCUITY_ALPHA)
            calc_formula = f"[{' + '.join(formula_parts)}] * ({num_unique_drb1}^{config.PROMISCUITY_ALPHA}) = {score:.4f}"
            unique_score_alleles.update(drb1_crit_hits['MHC'].tolist())

        # 将定量得分挂载到矩阵供直观查阅
        matrix_row['Epitope_Score'] = round(score, 4)
        matrix_records.append(matrix_row)

        pos_records.append({
            'Core_Pos': pos, 'Region': region_str, 'Epitope_Score': score,
            'S_Count_Score': s_cnt_score, 'M_Count_Score': m_cnt_score,
            'S_Count_All': s_cnt_all, 'M_Count_All': m_cnt_all
        })
        
        # 代表性多肽提取：保留即使未命中 DRB1 但强结合了 DQ/DP 的 0 分危险项
        if not crit_hits.empty:
            # 推举 Rank 最优秀的作为展示代表
            best_peptide_row = non_filtered.loc[non_filtered['Rank'].idxmin()]
            critical_records.append({
                'Core_Pos': pos, 'Peptide': best_peptide_row['Peptide'],
                'Core': core_str, 'Region': region_str,
                'Is_Germline': best_peptide_row.get('Is_Germline', False),
                'TCR_Abundance': best_peptide_row.get('TCR_Abundance', 0.0),
                'Filter_Status': 'Non-filtered', 'Epitope_Score': score,
                'Calculation_Formula': calc_formula, 'Total_Hits': len(crit_hits),
                'Risk_Alleles': ", ".join(all_risk_alleles)
            })

    # ==========================================
    # 6. 数据报表组装返回
    # ==========================================
    t4 = pd.DataFrame(critical_records) if critical_records else pd.DataFrame(columns=[
        'Core_Pos', 'Peptide', 'Core', 'Region', 'Is_Germline', 'TCR_Abundance', 
        'Filter_Status', 'Epitope_Score', 'Calculation_Formula', 'Total_Hits', 'Risk_Alleles'
    ])
    df_pos_summary = pd.DataFrame(pos_records)

    # 计算各结构域分值贡献百分比
    df_region = pd.DataFrame()
    if not df_pos_summary.empty and df_pos_summary['Epitope_Score'].sum() > 0:
        df_region = df_pos_summary.groupby('Region')['Epitope_Score'].sum().reset_index()
        df_region['Contribution (%)'] = (df_region['Epitope_Score'] / df_region['Epitope_Score'].sum() * 100).round(2)
        df_region = df_region.sort_values('Epitope_Score', ascending=False)

    if matrix_records:
        df_lonza_matrix = pd.DataFrame(matrix_records)
        base_cols = ['Core_Pos', 'Core', 'Region', 'Filter_Status', 'Epitope_Score']
        allele_cols = sorted([c for c in df_lonza_matrix.columns if c not in base_cols])
        # 填充空单元格保持 Excel 版面整洁
        df_lonza_matrix = df_lonza_matrix[base_cols + allele_cols].fillna('')
        
        # 将等位基因的真实人群频率附带在表头，通过 \n 实现 Excel 中的换行展示
        rename_dict = {}
        for c in allele_cols:
            freq = config.ALLELE_FREQUENCIES.get(c, 0.0)
            rename_dict[c] = f"{c}\n({freq}%)"
        df_lonza_matrix.rename(columns=rename_dict, inplace=True)
    else:
        df_lonza_matrix = pd.DataFrame()

    # ==========================================
    # 7. 聚类：寻找表位簇 (Epitope Clusters)
    # ==========================================
    cluster_records = []
    if not df_pos_summary.empty:
        in_cluster = False
        start_pos = -1
        current_score = 0.0
        cluster_regions = []
        peptides_in_cluster = []

        for _, row in df_pos_summary.iterrows():
            if row['Epitope_Score'] > 0:
                if not in_cluster:
                    in_cluster = True
                    start_pos = row['Core_Pos']
                    current_score = row['Epitope_Score']
                    cluster_regions = [row['Region']] if row['Region'] != 'Unknown' else []
                    peptides_in_cluster = [row['Core_Pos']]
                else:
                    current_score += row['Epitope_Score']
                    if row['Region'] != 'Unknown' and row['Region'] not in cluster_regions:
                        cluster_regions.append(row['Region'])
                    peptides_in_cluster.append(row['Core_Pos'])
            else:
                if in_cluster:
                    end_pos = peptides_in_cluster[-1]
                    cluster_crit = t4[(t4['Core_Pos'] >= start_pos) & (t4['Core_Pos'] <= end_pos)]
                    top_core = cluster_crit.sort_values('Epitope_Score', ascending=False).iloc[0]['Core'] if not cluster_crit.empty else ""
                    cluster_records.append({
                        'Cluster_ID': f"Cluster_{len(cluster_records)+1}", 'Start_Pos': start_pos, 'End_Pos': end_pos,
                        'Regions': " / ".join(cluster_regions), 'Total_Epitope_Score': round(current_score, 2),
                        'Top_Core': top_core, 'Peptide_Count': len(peptides_in_cluster)
                    })
                    in_cluster, current_score, cluster_regions, peptides_in_cluster = False, 0.0, [], []

        if in_cluster:
            end_pos = peptides_in_cluster[-1]
            cluster_crit = t4[(t4['Core_Pos'] >= start_pos) & (t4['Core_Pos'] <= end_pos)]
            top_core = cluster_crit.sort_values('Epitope_Score', ascending=False).iloc[0]['Core'] if not cluster_crit.empty else ""
            cluster_records.append({
                'Cluster_ID': f"Cluster_{len(cluster_records)+1}", 'Start_Pos': start_pos, 'End_Pos': end_pos,
                'Regions': " / ".join(cluster_regions), 'Total_Epitope_Score': round(current_score, 2),
                'Top_Core': top_core, 'Peptide_Count': len(peptides_in_cluster)
            })

    df_clusters = pd.DataFrame(cluster_records) if cluster_records else pd.DataFrame(columns=[
        'Cluster_ID', 'Start_Pos', 'End_Pos', 'Regions', 'Total_Epitope_Score', 'Top_Core', 'Peptide_Count'
    ])

    return t4, table1, df_pos_summary, df_clusters, df_region, unique_score_alleles, df_lonza_matrix