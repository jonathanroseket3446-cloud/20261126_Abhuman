#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
独立模块 4B: NetMHCIIpan 临床 ADA 双轨耐受过滤预测
特色: V11.0 工业级 Map-Reduce 架构版
      (多进程并发计算 -> 结果落盘至 /dev/shm 临时文件夹 -> 主进程极速合并)
"""

import os
import sys
import glob
import shutil
import logging
import argparse
import re
import pandas as pd
import numpy as np
from concurrent.futures import ProcessPoolExecutor, as_completed
import tempfile

# ==============================================================================
# [全局配置] 免疫耐受双过滤引擎数据库绝对路径 (请确保路径正确)
# ==============================================================================
GERMLINE_DB_PATH = "/share/users/zengxin/data/AI_tools/scripts/biophi/20260506_biophi_V3_5/data/germlines.fasta"
TCR_ABUNDANCE_DB_PATH = "/share/users/zengxin/data/AI_tools/scripts/biophi/20260506_biophi_V3_5/data/TCR_abundance.csv"

# 💎 环境变量提权防爆：强制接管所有底层工具的临时目录，全指向内存盘，极速且不伤硬盘！
os.environ["TMPDIR"] = "/dev/shm"
os.environ["TEMP"] = "/dev/shm"
os.environ["TMP"] = "/dev/shm"
tempfile.tempdir = "/dev/shm"
# ==============================================================================

try:
    from modules.annotator import annotate_sequence
    from modules.predictor import NetMHCIIpanPredictor
    from modules.filters import FilterEngine
    from modules.scorer import calculate_scores
    import config
except ImportError as e:
    print(f"\n[致命错误] 无法导入 ADA 核心模块！请确保你在正确的 Conda 环境中，且当前目录下包含 modules/ 和 config.py。\n详细报错: {e}")
    sys.exit(1)

def setup_logger(name="Stage4B_ADA", level=logging.INFO):
    """配置日志输出系统"""
    logger = logging.getLogger(name)
    logger.setLevel(level)
    # 防止多进程重复添加 handler 导致日志重复打印
    if not logger.handlers:
        ch = logging.StreamHandler()
        ch.setFormatter(logging.Formatter('[%(asctime)s] %(message)s', datefmt='%H:%M:%S'))
        logger.addHandler(ch)
    return logger

def parse_fasta_smart(filepath):
    """
    智能解析单抗 FASTA 文件
    兼容各种重轻链命名后缀 (如 _VH, |H, _heavy 等)
    """
    seqs = {}
    current_header = None
    with open(filepath, 'r') as f:
        for line in f:
            line = line.strip()
            if not line: continue
            if line.startswith('>'):
                current_header = line[1:]
                seqs[current_header] = ""
            elif current_header:
                seqs[current_header] += line
                
    vh_seq, vl_seq = None, None
    keys = list(seqs.keys())
    
    if len(keys) == 1:
        vh_seq = seqs[keys[0]]
    elif len(keys) >= 2:
        for k in keys:
            if re.search(r'(_VH|\|H|_heavy)$', k, re.IGNORECASE): 
                vh_seq = seqs[k]
            elif re.search(r'(_VL|\|L|_light)$', k, re.IGNORECASE): 
                vl_seq = seqs[k]
        
        # 终极兜底分配
        if not vh_seq and not vl_seq:
            vh_seq = seqs[keys[0]]
            vl_seq = seqs[keys[1]]
            
    return vh_seq, vl_seq

class ADAScorePredictor:
    """ADA 核心预测引擎类"""
    def __init__(self, logger):
        self.logger = logger
        # 仅在主进程打印，避免子进程刷屏
        if logger.level == logging.INFO:
            self.logger.info("[*] 正在载入免疫耐受双过滤引擎库 (Germline & TCR Abundance)...")
        self.predictor = NetMHCIIpanPredictor(logger)
        self.filter_engine = FilterEngine(GERMLINE_DB_PATH, TCR_ABUNDANCE_DB_PATH, logger)

    def calculate_chain_scores(self, vh_seq, vl_seq, job_id, temp_root="/dev/shm/temp_ada_results"):
        """精准解耦计算：调用 NetMHCIIpan 提取 DRB1 相关的核心分数"""
        job_dir = os.path.join(temp_root, job_id)
        os.makedirs(job_dir, exist_ok=True)
        
        res = {
            'VH_DRB1_Score': np.nan,
            'VL_DRB1_Score': np.nan,
            'Global_DRB1_Score': 0.0,
            'Predicted_ADA_Rate': np.nan
        }
        
        try:
            for chain_name, seq in [('VH', vh_seq), ('VL', vl_seq)]:
                if not seq or seq == "NA": continue
                
                region_map = annotate_sequence(seq)
                df_predictions = self.predictor.predict(seq, chain_name, job_dir)
                
                chain_drb1 = 0.0
                
                if df_predictions is not None and not df_predictions.empty:
                    df_predictions['Chain'] = chain_name
                    # 这里的 Pandas 运算在多进程架构下将实现真正的隔离并行！
                    t4, *_ = calculate_scores(df_predictions, region_map, self.filter_engine, chain_name, job_dir, seq)
                    
                    if t4 is not None and not t4.empty and 'Epitope_Score' in t4.columns and 'Risk_Alleles' in t4.columns:
                        drb1_mask = t4['Risk_Alleles'].astype(str).str.contains('DRB1')
                        chain_drb1 = t4.loc[drb1_mask, 'Epitope_Score'].sum()
                
                res[f'{chain_name}_DRB1_Score'] = chain_drb1
                res['Global_DRB1_Score'] += chain_drb1
                            
        except Exception as e:
            self.logger.error(f"[!] {job_id} 计算时发生异常: {e}")
        finally:
            if os.path.exists(job_dir):
                shutil.rmtree(job_dir)
                
        # 换算临床概率 (带物理封顶)
        predicted_ada = res['Global_DRB1_Score'] * config.ADA_SLOPE + config.ADA_INTERCEPT
        res['Predicted_ADA_Rate'] = max(0.0, min(100.0, predicted_ada))
        
        return res

# ==============================================================================
# 💎 Map-Reduce 架构：子进程专属环境与落盘函数
# ==============================================================================
# 全局变量，仅在 worker 子进程中被实例化，打破 GIL 锁
WORKER_ADA_ENGINE = None

def init_worker():
    """子进程初始化函数：每个子进程独立加载一份引擎和数据库至内存"""
    global WORKER_ADA_ENGINE
    # 子进程日志级别调高至 WARNING，屏蔽其内部的常规输出，保证主终端清爽
    worker_logger = setup_logger(name=f"Worker-{os.getpid()}", level=logging.WARNING)
    WORKER_ADA_ENGINE = ADAScorePredictor(worker_logger)

def process_and_save_single_fasta(fpath, csv_pool_dir):
    """
    供 ProcessPoolExecutor 调用的纯函数 (Map 阶段)
    功能：解析序列 -> 预测打分 -> 将本序列结果单行生成小 CSV 写入 csv_pool_dir 文件夹
    """
    global WORKER_ADA_ENGINE
    
    filename = os.path.basename(fpath)
    base_filename = os.path.splitext(filename)[0]
    
    # 1. 防弹级 9 位数主键切割
    if '_' in base_filename and base_filename.split('_')[0].isdigit():
        raw_no_str = base_filename.split('_')[0]
        name_str = base_filename.split('_', 1)[1]
    else:
        raw_no_str = base_filename
        name_str = base_filename
        
    nums = re.findall(r'\d+', raw_no_str)
    clean_no_int = int(nums[0]) if nums else 999999999
    excel_safe_no = f'="{clean_no_int:09d}"'
        
    vh_seq, vl_seq = parse_fasta_smart(fpath)
    job_id_str = f"{clean_no_int:09d}"
    
    # 2. 调用独立引擎计算分数
    temp_root = f"/dev/shm/ada_tmp_run_{os.getpid()}"
    scores_dict = WORKER_ADA_ENGINE.calculate_chain_scores(vh_seq, vl_seq, job_id_str, temp_root=temp_root)
    
    # 3. 组装结果
    row_data = {
        "Sort_Key": clean_no_int,
        "No": excel_safe_no,
        "Name": name_str,
        "VH_DRB1_Score": scores_dict['VH_DRB1_Score'],
        "VL_DRB1_Score": scores_dict['VL_DRB1_Score'],
        "Global_DRB1_Score": scores_dict['Global_DRB1_Score'],
        "Predicted_ADA_Rate(%)": scores_dict['Predicted_ADA_Rate']
    }
    
    # 4. 💎 落盘：直接将单行结果写入指定的临时汇总文件夹
    df_single = pd.DataFrame([row_data])
    out_csv_path = os.path.join(csv_pool_dir, f"{job_id_str}_{os.getpid()}.csv")
    df_single.to_csv(out_csv_path, index=False, encoding='utf-8-sig')
    
    # 返回保存的文件路径（证明任务成功）
    return out_csv_path

# ==============================================================================
# 主控逻辑 (Reduce 阶段)
# ==============================================================================
def main():
    parser = argparse.ArgumentParser(description="NetMHCIIpan 批量打分 (多进程 + Map-Reduce 极速落盘版)")
    parser.add_argument("fasta_dir", help="包含抗体 FASTA 文件的目录")
    parser.add_argument("--out_csv", default="stage4b_ada_scores.csv", help="输出免疫原性明细总表")
    parser.add_argument("--workers", type=int, default=15, help="外层并发抗体数 (推荐 10-20)")
    args = parser.parse_args()

    logger = setup_logger()
    fasta_files = glob.glob(os.path.join(args.fasta_dir, "*.fasta"))
    
    if not fasta_files:
        logger.warning("[!] 未找到任何 FASTA 文件，程序退出。")
        return
        
    total_files = len(fasta_files)
    logger.info(f"[*] 扫库完毕！共发现 {total_files} 个独立抗体 FASTA 文件待处理。")
    logger.info(f"[*] 🚀 启动 Map-Reduce 落盘并发引擎 (Workers: {args.workers}，共享极速内存盘)...")

    # 💎 创建用于存放子进程 CSV 碎片的总汇文件夹 (完全在内存盘中)
    csv_pool_dir = f"/dev/shm/ada_csv_pool_{os.getpid()}"
    os.makedirs(csv_pool_dir, exist_ok=True)

    completed = 0

    try:
        # [Map 阶段]: 使用多进程去打工，结果直接写入 csv_pool_dir
        with ProcessPoolExecutor(max_workers=args.workers, initializer=init_worker) as executor:
            # 将每个任务提交给进程池，并传递汇总文件夹路径
            future_to_fpath = {executor.submit(process_and_save_single_fasta, fpath, csv_pool_dir): fpath for fpath in fasta_files}
            
            for future in as_completed(future_to_fpath):
                try:
                    _ = future.result() # 这里只确认没报错即可，数据已经写入硬盘/内存盘了
                except Exception as exc:
                    failed_fpath = future_to_fpath[future]
                    logger.error(f"[!] {os.path.basename(failed_fpath)} 处理失败: {exc}")
                    
                completed += 1
                if completed % 5 == 0 or completed == total_files:
                    logger.info(f"    - NetMHCIIpan 动态进度: {completed} / {total_files}")

        # 💎 [Reduce 阶段]: 极速读取所有 CSV 碎片并缝合成一张大表
        logger.info("[*] 正在执行数据规约 (Reduce)，缝合最终结果...")
        csv_fragments = glob.glob(os.path.join(csv_pool_dir, "*.csv"))
        
        if csv_fragments:
            # 瞬间读取所有内存盘中的小 CSV
            dfs = [pd.read_csv(f) for f in csv_fragments]
            final_df = pd.concat(dfs, ignore_index=True)
            
            # 按照原有逻辑进行绝对排序并清理辅助列
            final_df = final_df.sort_values(by="Sort_Key", ascending=True).reset_index(drop=True)
            final_df = final_df.drop(columns=["Sort_Key"])
            
            # 导出为最终的报表
            final_df.to_csv(args.out_csv, index=False, encoding='utf-8-sig')
            logger.info(f"\n[+] NetMHCIIpan 高并发落盘计算完美收官！已保存至 {args.out_csv}")
        else:
            logger.warning("[!] 警告：未产生任何有效的计算结果。")

    finally:
        # 无论成功与否，无情抹除内存盘中的所有临时 CSV，释放服务器内存
        if os.path.exists(csv_pool_dir):
            shutil.rmtree(csv_pool_dir)

if __name__ == "__main__":
    main()