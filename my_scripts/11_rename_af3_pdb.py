#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
抗体人源化 - AlphaFold3 PDB 与置信度文件规范化重命名及审计工具
=========================================================================================
版本: V13.4 (The Dual-Track Auditor - 结构与置信度双轨校验版)
说明: 
    1. 完美兼容 UTF-8-BOM (彻底解决 \ufeffNo 找不到列名的报错)。
    2. 全线升级至 9 位数编号体系，智能提取纯数字主键。
    3. 【核心升级】: 同步扫描并规范化重命名 .pdb 和 _summary_confidences.json。
    4. 引入严格的缺失审计机制，确保喂给 12 脚本的物理特征万无一失。
=========================================================================================
"""

import os
import re
import glob
import shutil
import argparse
import pandas as pd

def clean_no_key(val):
    """
    防弹主键清洗器：
    完美兼容 ="000000001" 这种 Excel 公式格式。
    无论外面包了多少引号或等号，直接暴力提取核心的 9 位数字！
    """
    if pd.isna(val): return None
    nums = re.findall(r'\d+', str(val))
    return f"{int(nums[0]):09d}" if nums else None

def main():
    parser = argparse.ArgumentParser(description="AF3 PDB 与 JSON 规范化重命名工具 (V13.4 双轨版)")
    parser.add_argument("--csv_file", required=True, help="Stage 3 生成的 Elite 名单 (CSV)")
    parser.add_argument("--pdb_dir", required=True, help="AF3 提取后 PDB 及 JSON 所在的统一归档目录")
    args = parser.parse_args()

    print(f"\n\033[36m[*] ================= AF3 双轨数据规范重命名与审计 ================= \033[0m")
    
    # 1. 强制使用 utf-8-sig 读取，自动消灭文件头的 \ufeff BOM 字符
    try:
        df = pd.read_csv(args.csv_file, encoding='utf-8-sig')
    except UnicodeDecodeError:
        df = pd.read_csv(args.csv_file)
        
    # 动态寻找 'No' 和 'Name' 列
    no_col, name_col = None, None
    for c in df.columns:
        clean_c = str(c).strip().lower().replace('\ufeff', '').replace('"', '').replace('=', '')
        if clean_c == 'no': no_col = c
        if clean_c == 'name': name_col = c

    if not no_col or not name_col:
        print(f"\033[31m[FATAL] 在 CSV 中找不到 'No' 或 'Name' 列。当前列名: {df.columns.tolist()}\033[0m")
        return

    # 2. 清洗主键
    df['Clean_No'] = df[no_col].apply(clean_no_key)
    
    # 3. 扫描并重命名 PDB 与 JSON
    renamed_pdb_count = 0
    renamed_json_count = 0
    missing_pdbs = []
    missing_jsons = []
    
    # 获取目标目录下所有的 pdb 和 json 文件
    existing_pdbs = glob.glob(os.path.join(args.pdb_dir, "*.pdb"))
    existing_jsons = glob.glob(os.path.join(args.pdb_dir, "*_summary_confidences.json"))
    
    for _, row in df.iterrows():
        clean_no = row['Clean_No']
        name = row[name_col]
        if not clean_no: continue
            
        target_base = f"{clean_no}_{name}"
        
        # ------------------- 轨道 A: 规范化 PDB -------------------
        target_pdb_filename = f"{target_base}.pdb"
        target_pdb_filepath = os.path.join(args.pdb_dir, target_pdb_filename)
        
        if os.path.exists(target_pdb_filepath):
            renamed_pdb_count += 1
        else:
            matched_pdb = None
            for pdb_path in existing_pdbs:
                filename = os.path.basename(pdb_path)
                if clean_no in filename and name in filename:
                    matched_pdb = pdb_path
                    break
            if matched_pdb:
                shutil.move(matched_pdb, target_pdb_filepath)
                existing_pdbs.remove(matched_pdb)
                renamed_pdb_count += 1
            else:
                missing_pdbs.append(target_base)

        # ------------------- 轨道 B: 规范化 JSON -------------------
        target_json_filename = f"{target_base}_summary_confidences.json"
        target_json_filepath = os.path.join(args.pdb_dir, target_json_filename)
        
        if os.path.exists(target_json_filepath):
            renamed_json_count += 1
        else:
            matched_json = None
            for json_path in existing_jsons:
                filename = os.path.basename(json_path)
                if clean_no in filename and name in filename:
                    matched_json = json_path
                    break
            if matched_json:
                shutil.move(matched_json, target_json_filepath)
                existing_jsons.remove(matched_json)
                renamed_json_count += 1
            else:
                missing_jsons.append(target_base)

    # 4. 终极审计报告
    print(f"[*] 双轨梳理完毕！")
    print(f"    - Elite 名册总计: {len(df)} 个分子")
    print(f"    - 成功对齐 PDB 结构: {renamed_pdb_count} 个")
    print(f"    - 成功对齐 JSON 置信度: {renamed_json_count} 个")
    
    if missing_pdbs:
        print(f"\n\033[31m[!] 严重缺失: 以下 {len(missing_pdbs)} 个序列未找到 AF3 PDB:\033[0m")
        for m in missing_pdbs[:5]: print(f"    -> {m}")
        if len(missing_pdbs) > 5: print("    ... 等等")
            
    if missing_jsons:
        print(f"\n\033[33m[!] 数据降级警告: 以下 {len(missing_jsons)} 个序列的 pTM/ipTM 置信度文件丢失:\033[0m")
        for m in missing_jsons[:5]: print(f"    -> {m}")
        if len(missing_jsons) > 5: print("    ... 等等")
        print("    (提示: 丢失 JSON 不会阻断 12 脚本运行，但相关置信度指标将被标记为 NA)")
            
    print(f"\n\033[32m[+] 规范化重命名与双轨审计工作流结束，数据已准备就绪！\033[0m")

if __name__ == "__main__":
    main()