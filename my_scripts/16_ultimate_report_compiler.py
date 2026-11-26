#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
项目名称: AI-Driven Antibody Humanization - 终极决断报告生成器
脚本名称: 16_ultimate_report_compiler.py
脚本版本: V13.5 (The Pure Unification Edition - 纯粹大一统双轨版)
作者: AI & Zengxin
=========================================================================================
【 📖 核心功能与使用帮助 】

此脚本是抗体人源化全管线的“收口缝合器”。
它负责将 Stage 3 选拔出的基础名单，与 AF3 的结构物理评估、ProGen2 的天然度打分、
NetMHCIIpan 的免疫原性风险以及 BioPhi 的人源化程度等多个模块的数据，进行绝对纯净的拼接。

运行命令示例：
    python 16_ultimate_report_compiler.py \
        --base stage3_elite_500.csv \
        --struct stage3_af3_structure_analysis.csv \
        --progen stage4a_progen2.csv \
        --ada stage4b_ada.csv \
        --biophi stage4c_biophi_oasis.csv \
        -o ultimate_af3_full_report.csv

【 👑 V13.5 核心战略升级 】
1. 【物理斩断 FoldX】: 彻底废除 --energy 参数和所有 ddG 相关的遗留代码。
2. 【决战四大神兽】: 在决策仪表盘 (Dashboard) 中，引入 AF3_pLDDT, AF3_pTM, AF3_ipTM, 
   AF3_DockQ 作为终极评估标尺，并与 ESMFold 的对应指标形成强烈的对比对冲。
3. 【VHH 智能脱水】: 自动探测数据集，如果是单链纳米抗体，仪表盘将自动隐藏无意义的 
   ipTM 和 DockQ，保持高管查阅界面的极度清爽。
4. 【纯净去重合并】: 严格剔除由于 Left Join 产生的 _x, _y 重复后缀，保证数据表绝对干净。
=========================================================================================
"""

import os
import re
import argparse
import pandas as pd
import numpy as np

def clean_no_key(val):
    """
    【主键清洗器】: 剥离 Excel 的 ="000000001" 保护壳，提取纯净的 9 位数字作为 Join 的绝对锚点。
    """
    if pd.isna(val): return None
    nums = re.findall(r'\d+', str(val))
    return f"{int(nums[0]):09d}" if nums else None

def main():
    parser = argparse.ArgumentParser(description="终极决断报告生成器 (V13.5 纯粹大一统版)")
    parser.add_argument("--base", required=True, help="Stage 3 精英名单 (Base)")
    parser.add_argument("--struct", required=True, help="AF3 结构与置信度全景表")
    # [战略升级]: 彻底删除 --energy 参数
    parser.add_argument("--progen", required=True, help="ProGen2 语言模型天然度打分表")
    parser.add_argument("--ada", required=True, help="NetMHCIIpan 临床免疫原性 (ADA) 风险表")
    parser.add_argument("--biophi", required=True, help="BioPhi OASIS 人源化程度表")
    parser.add_argument("-o", "--output", default="ultimate_af3_full_report.csv", help="输出的原生全景宽表名称")
    args = parser.parse_args()

    print(f"\n\033[36m[*] ================= 终极数据大一统缝合启动 =================\033[0m")
    
    # -------------------------------------------------------------------------
    # 1. 读取基础精英名单 (Base)
    # -------------------------------------------------------------------------
    try:
        df_final = pd.read_csv(args.base, encoding='utf-8-sig')
    except UnicodeDecodeError:
        df_final = pd.read_csv(args.base)
        
    no_col_base = 'No' if 'No' in df_final.columns else df_final.columns[0]
    df_final['Merge_Key'] = df_final[no_col_base].apply(clean_no_key)
    print(f"[*] 基础骨架表加载完毕: 锁定 {len(df_final)} 名精英候选者。")

    # -------------------------------------------------------------------------
    # 2. 依次无缝挂载所有高阶数据模块 (Left Join)
    # -------------------------------------------------------------------------
    merge_queue = [
        ("AF3_Structure_&_Confidences", args.struct),
        ("ProGen2_Naturalness", args.progen),
        ("ADA_Immunogenicity", args.ada),
        ("BioPhi_Humanization", args.biophi) 
    ]

    for name, filepath in merge_queue:
        if os.path.exists(filepath):
            print(f"[*] 正在精确挂载 [{name}] 模块...")
            try:
                df_temp = pd.read_csv(filepath, encoding='utf-8-sig')
            except Exception as e:
                print(f"    \033[31m[!] 读取 {name} 失败: {e}，跳过此模块。\033[0m")
                continue
                
            key_col = 'No' if 'No' in df_temp.columns else df_temp.columns[0]
            df_temp['Merge_Key'] = df_temp[key_col].apply(clean_no_key)
            
            # 💎 纯净去重核心逻辑：剔除重复列，绝对防止 _x, _y 污染
            overlapping_cols = [c for c in df_temp.columns if c in df_final.columns and c != 'Merge_Key']
            if overlapping_cols:
                df_temp.drop(columns=overlapping_cols, inplace=True, errors='ignore')
            
            # 执行绝对物理锚点合并
            df_final = pd.merge(df_final, df_temp, on='Merge_Key', how='left')
        else:
            print(f"    \033[33m[!] 警告: 未找到文件 {filepath}，已跳过 {name} 模块挂载。\033[0m")

    all_merged_cols = df_final.columns.tolist()

    # =========================================================================
    # 🗄️ 轨道一：原生全景宽表排版 (Full Report)
    # =========================================================================
    # 梳理全局特征的排列顺序，确保具有极高的学术追溯价值
    user_ordered_cols = [
        'No', 'Name', 'Bucket', 'Selection_Channel', 'Mut_Count',
        'VH', 'VL', 
        'VH_Length', 'VH_MW', 'VH_pI', 'VH_GRAVY', 'VH_Instability', 'VH_Charge_pH7.4', 'VH_Glyco_Count', 'VH_Glyco_Sites', 
        'VL_Length', 'VL_MW', 'VL_pI', 'VL_GRAVY', 'VL_Instability', 'VL_Charge_pH7.4', 'VL_Glyco_Count', 'VL_Glyco_Sites', 
        # ESMFold 核心指标
        'plddt', 'DockQ', 'total_CDR_RMSD', 
        # AlphaFold3 核心四大神兽指标强势插入
        'AF3_pLDDT', 'AF3_pTM', 'AF3_ipTM', 'AF3_DockQ', 'AF3_total_CDR_RMSD',
        # 详细结构分区 (ESMFold)
        'VH_FR1', 'VH_CDR1', 'VH_FR2', 'VH_CDR2', 'VH_FR3', 'VH_CDR3', 'VH_FR4', 
        'VL_FR1', 'VL_CDR1', 'VL_FR2', 'VL_CDR2', 'VL_FR3', 'VL_CDR3', 'VL_FR4', 
        'template', 'predict', 'iRMSD', 'LRMSD', 'fnat', 
        'VH_CDR1_RMSD', 'VH_CDR2_RMSD', 'VH_CDR3_RMSD', 'VL_CDR1_RMSD', 'VL_CDR2_RMSD', 'VL_CDR3_RMSD', 
        'total_VH_CDR_RMSD', 'total_VL_CDR_RMSD', 
        'VH_CDR1_CA_RMSD', 'VH_CDR2_CA_RMSD', 'VH_CDR3_CA_RMSD', 'VL_CDR1_CA_RMSD', 'VL_CDR2_CA_RMSD', 'VL_CDR3_CA_RMSD', 
        'total_VH_CDR_CA_RMSD', 'total_VL_CDR_CA_RMSD', 'total_CDR_CA_RMSD', 
        # 详细结构分区 (AF3)
        'AF3_VH_FR1', 'AF3_VH_CDR1', 'AF3_VH_FR2', 'AF3_VH_CDR2', 'AF3_VH_FR3', 'AF3_VH_CDR3', 'AF3_VH_FR4', 
        'AF3_VL_FR1', 'AF3_VL_CDR1', 'AF3_VL_FR2', 'AF3_VL_CDR2', 'AF3_VL_FR3', 'AF3_VL_CDR3', 'AF3_VL_FR4', 
        'AF3_template', 'AF3_predict', 'AF3_iRMSD', 'AF3_LRMSD', 'AF3_fnat', 
        'AF3_VH_CDR1_RMSD', 'AF3_VH_CDR2_RMSD', 'AF3_VH_CDR3_RMSD', 'AF3_VL_CDR1_RMSD', 'AF3_VL_CDR2_RMSD', 'AF3_VL_CDR3_RMSD', 
        'AF3_total_VH_CDR_RMSD', 'AF3_total_VL_CDR_RMSD', 
        'AF3_VH_CDR1_CA_RMSD', 'AF3_VH_CDR2_CA_RMSD', 'AF3_VH_CDR3_CA_RMSD', 'AF3_VL_CDR1_CA_RMSD', 'AF3_VL_CDR2_CA_RMSD', 'AF3_VL_CDR3_CA_RMSD', 
        'AF3_total_VH_CDR_CA_RMSD', 'AF3_total_VL_CDR_CA_RMSD', 'AF3_total_CDR_CA_RMSD', 
        # 临床与免疫学指标
        'Merge_Key', 'Antibody', 'Threshold', 'OASis Percentile', 'OASis Identity', 
        'Germline Content', 'Heavy V Germline', 'Heavy J Germline', 'Heavy OASis Percentile', 
        'Heavy OASis Identity', 'Heavy Non-human peptides', 'Heavy Germline Content', 
        'Light V Germline', 'Light J Germline', 'Light OASis Percentile', 'Light OASis Identity', 
        'Light Non-human peptides', 'Light Germline Content', 'Heavy V Germline_seq', 
        'Heavy J Germline_seq', 'Light V Germline_seq', 'Light J Germline_seq'
    ]
    
    full_order = [c for c in user_ordered_cols if c in all_merged_cols]
    
    # 兜底机制：将未被记录的列（如 ADA 的评分，ProGen2 评分）追加到末尾
    leftover_cols = [c for c in all_merged_cols if c not in full_order]
    full_order.extend(leftover_cols)
    
    df_full = df_final[full_order].copy()
    
    # 防 Excel 吞零保护
    no_col = 'No' if 'No' in df_full.columns else df_full.columns[0]
    df_full[no_col] = '="' + df_full['Merge_Key'] + '"'
    
    df_full.to_csv(args.output, index=False, encoding='utf-8-sig')


    # =========================================================================
    # 🎯 轨道二：决策仪表盘排版魔法 (The Dashboard Layout)
    # =========================================================================
    # 智能感知 VHH 纳米抗体
    is_vhh = 'AF3_ipTM' not in df_final.columns or pd.isna(df_final['AF3_ipTM']).all() or \
             (pd.to_numeric(df_final.get('AF3_ipTM', pd.Series()), errors='coerce') == 0).all()

    # 【板块 1: 核心身份与战术标签】
    col_identity = ['No', 'Name', 'Bucket', 'Selection_Channel', 'Mut_Count']
    
    # 【板块 2: 临床免疫风险生死线】 涵盖 ADA 免疫原性, BioPhi 人源化程度, ProGen2 天然度
    col_immuno = [
        'Predicted_ADA_Rate(%)', 'Global_DRB1_Score', 
        'OASis Percentile', 'OASis Identity', 'Germline Content',
        'ProGen2_Perplexity'
    ]
    
    # 【板块 3: 黄金物理对冲 (AF3 vs ESMFold)】
    # 将 AF3 的绝对置信度前置，直接取代了旧版的 FoldX 能量
    col_physics_compare = ['AF3_pLDDT', 'plddt', 'AF3_pTM']
    
    # 若为双链抗体 (mAb)，追加界面亲和力对冲；若是单链，则智能隐藏
    if not is_vhh:
        col_physics_compare.extend(['AF3_ipTM', 'AF3_DockQ', 'DockQ'])
        
    col_physics_compare.extend(['AF3_total_CDR_RMSD', 'total_CDR_RMSD'])
    
    # 【板块 4: 纯净序列】
    col_seqs = ['VH', 'VL']
    
    dash_defined = set(col_identity + col_immuno + col_physics_compare + col_seqs)
    dash_others = [c for c in all_merged_cols if c not in dash_defined]
    
    dash_order = [c for c in (col_identity + col_immuno + col_physics_compare + col_seqs + dash_others) if c in all_merged_cols]
    
    df_dash = df_final[dash_order].copy()
    df_dash[no_col] = '="' + df_dash['Merge_Key'] + '"'
    
    # 抹去仪表盘里的冗余辅助键，保持展示端的极简清爽
    df_dash.drop(columns=['Merge_Key', 'Antibody'], inplace=True, errors='ignore')
    
    dash_out_path = args.output.replace('.csv', '_dashboard.csv')
    df_dash.to_csv(dash_out_path, index=False, encoding='utf-8-sig')
    
    print(f"\n\033[32m[+] 🏆 终极大一统报表生成完毕 (原生宽表 + 决策仪表盘双轨输出)！\033[0m")
    print(f"    - 挂载模块: Base + AF3置信度/结构 + ProGen2 + ADA + BioPhi")
    if is_vhh:
        print(f"    - 💡 探测到当前主要为纳米抗体 (VHH)，仪表盘已自动折叠 ipTM 与 DockQ。")
    print(f"    👉 [完整宽表]: {args.output} (用于数据深度挖掘与算法复盘)")
    print(f"    👉 [决策盘表]: {dash_out_path} (四大神兽指标置顶，适合临床专家汇报决策)")

if __name__ == "__main__":
    main()