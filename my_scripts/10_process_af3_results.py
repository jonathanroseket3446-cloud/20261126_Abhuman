#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
项目名称: AI-Driven Antibody Humanization - Stage 3 
脚本名称: 10_process_af3_results.py
脚本版本: V13.4 (The Dual-Extraction Edition - 结构与置信度双轨提取版)
作者: AI & Zengxin
=========================================================================================
功能概述：CIF 转 PDB 并双轨统一归档

1. 【遍历目录】：扫描 AF3 结果根目录（包含按任务名命名的子目录）。
2. 【提取结构】：提取不包含 seed- / sample- 后缀的主模型 *_model.cif，并转换为 PDB 格式。
3. 【顺手牵羊 (核心升级)】：精准嗅探同目录下的 *_summary_confidences.json，该文件包含了
   极其昂贵且宝贵的 pTM 和 ipTM (界面咬合置信度)。
4. 【统一归档】：将生成的 PDB 文件和置信度 JSON 文件，一并携带着 9 位数编号前缀，
   集中存入目标目录，供 12 脚本榨干所有物理特征！
=========================================================================================
"""

import os
import glob
import argparse
import sys
import shutil
import warnings

try:
    from Bio.PDB import MMCIFParser, PDBIO
    from Bio.PDB.PDBExceptions import PDBConstructionWarning
except ImportError:
    print("\033[31m[ERROR] 缺少 Bio.PDB 库。请运行 'pip install biopython' 进行安装。\033[0m")
    sys.exit(1)

def convert_cif_to_pdb(input_cif_path, output_pdb_path):
    """
    核心转换引擎：将 CIF 文件转换为 PDB 文件。
    """
    try:
        # 忽略 BioPython 解析 CIF 时常见的不重要警告（防止刷屏）
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", PDBConstructionWarning)
            parser = MMCIFParser()
            structure = parser.get_structure("protein", input_cif_path)
            
        io = PDBIO()
        io.set_structure(structure)
        io.save(output_pdb_path)
        print(f"    [✔] 结构转换成功: {os.path.basename(output_pdb_path)}")
        return True
    except Exception as e:
        print(f"    \033[31m[✘] 结构转换失败: {os.path.basename(input_cif_path)}。错误: {e}\033[0m")
        return False

def main():
    parser = argparse.ArgumentParser(
        description="AlphaFold3 CIF to PDB 转换与置信度归档工具 (V13.4 双轨提取版)",
        formatter_class=argparse.RawTextHelpFormatter
    )
    # 匹配 Bash 脚本里的 -i 和 -o 简写
    parser.add_argument("-i", "--input_result_dir", required=True, help="AF3 结果根目录 (例如 result/)")
    parser.add_argument("-o", "--output_final_dir", required=True, help="统一输出的 PDB 与 JSON 归档目录")
    args = parser.parse_args()

    input_base_dir = os.path.abspath(args.input_result_dir)
    output_final_dir = os.path.abspath(args.output_final_dir)

    os.makedirs(output_final_dir, exist_ok=True)
    print(f"\n\033[36m[*] ================= AF3 结构与置信度双轨提取启动 ================= \033[0m")
    print(f"[*] 扫描源雷达目录: {input_base_dir}")
    print(f"[*] 终极归档兵工厂: {output_final_dir}")
    print(f"---------------------------------------------------------------------")

    processed_count = 0
    failed_count = 0
    json_copied_count = 0

    # 获取所有子目录 (这些目录名继承自 Stage 3 生成的 JSON 任务名，天然包含 9 位数前缀)
    antibody_dirs = [d for d in glob.glob(os.path.join(input_base_dir, "*")) if os.path.isdir(d)]
    
    if not antibody_dirs:
        print(f"\033[33m[!] 警告: 未在目录 {input_base_dir} 中找到任何预测结果子目录，请检查 AF3 是否成功运行。\033[0m")
        return

    # 排序以保证处理日志的顺序输出
    for antibody_dir in sorted(antibody_dirs): 
        antibody_name = os.path.basename(antibody_dir)
        print(f"[*] 正在接管目录: {antibody_name}")
        
        # =====================================================================
        # 轨道一：核心主模型 CIF 嗅探与 PDB 转换
        # =====================================================================
        main_cif_files = glob.glob(os.path.join(antibody_dir, "*_model.cif"))
        target_cif_path = None
        
        for cif_file in main_cif_files:
            filename = os.path.basename(cif_file)
            # 物理过滤：排除采样文件，只锁定最高置信度的主模型
            if "seed-" not in filename and "sample-" not in filename:
                target_cif_path = cif_file
                break
        
        if target_cif_path:
            # 继承上游 9 位数名称，直接生成 PDB
            pdb_filename = f"{antibody_name}.pdb"
            output_pdb_path = os.path.join(output_final_dir, pdb_filename)
            
            # 支持断点续跑：如果 PDB 已存在则跳过转换，节省 CPU 算力
            if os.path.exists(output_pdb_path):
                print(f"    [⏭] 缓存跳过: PDB 结构已存在 ({pdb_filename})")
                processed_count += 1
            else:
                if convert_cif_to_pdb(target_cif_path, output_pdb_path):
                    processed_count += 1
                else:
                    failed_count += 1
        else:
            print(f"    \033[31m[✘] 致命缺失: 未找到 {antibody_name} 的主模型 CIF 文件 (*_model.cif)\033[0m")
            failed_count += 1

        # =====================================================================
        # 轨道二：顺手牵羊 —— 置信度 JSON 同步归档 (V13.4 核心升级)
        # =====================================================================
        conf_files = glob.glob(os.path.join(antibody_dir, "*_summary_confidences.json"))
        
        if conf_files:
            target_conf_path = conf_files[0]
            conf_filename = f"{antibody_name}_summary_confidences.json"
            output_conf_path = os.path.join(output_final_dir, conf_filename)
            
            # 同样支持断点续传
            if os.path.exists(output_conf_path):
                print(f"    [⏭] 缓存跳过: 置信度 JSON 已存在 ({conf_filename})")
                json_copied_count += 1
            else:
                try:
                    shutil.copy2(target_conf_path, output_conf_path)
                    print(f"    [✔] 置信度捕获: 成功同步 pTM / ipTM 数据至归档区")
                    json_copied_count += 1
                except Exception as e:
                    print(f"    \033[31m[✘] I/O 错误: 复制置信度 JSON 失败: {e}\033[0m")
        else:
            print(f"    \033[33m[!] 战术降级: 未嗅探到 *_summary_confidences.json，下游将无法提取 ipTM\033[0m")
            
        print("    " + "-"*60)

    print(f"\n\033[32m[+] 🏆 AF3 物理产物双轨归档圆满完成！\033[0m")
    print(f"    - PDB 结构成功转换/缓存: {processed_count} 个")
    print(f"    - JSON 置信度成功提取/缓存: {json_copied_count} 个")
    print(f"    - 失败或缺失: {failed_count} 个")
    
    if failed_count > 0:
        print("\033[33m    [!] 提示: 存在部分提取失败的条目，请检查是否因集群 OOM 导致 AF3 未正常生成文件。\033[0m")

if __name__ == "__main__":
    main()