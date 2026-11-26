#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
独立模块 4A: ProGen2 零样本免疫原性 (天然度) 评估
特色: V9.0 工业级 9 位数主键兼容版，全线采用 ="000000001" 格式
"""

import os
import sys
import glob
import math
import argparse
import re
import numpy as np
import pandas as pd
import torch

# 动态加载 ProGen2 依赖路径
sys.path.append('/share/users/zengxin/data/AI_tools/FLAb/scripts')
sys.path.append('/share/users/zengxin/data/AI_tools')
sys.path.append('/share/users/zengxin/data/AI_tools/progen')
sys.path.append('/share/users/zengxin/data/AI_tools/progen/progen2')

try:
    from progen_extra import create_model, create_tokenizer_custom, log_likelihood, set_env, set_seed
except ImportError:
    print("[ERROR] 无法导入 ProGen2 环境，请确认环境变量。")
    sys.exit(1)

class NativeProGenPredictor:
    def __init__(self, model_path, device_name="cuda:0"):
        self.device = torch.device(device_name if torch.cuda.is_available() else "cpu")
        print(f"[*] 加载 ProGen2 模型至 {self.device}...")
        set_env()
        set_seed(42, deterministic=True)
        self.model = create_model(ckpt=model_path, fp16=True).to(self.device)
        self.model.eval()
        
        tokenizer_path = os.path.join(os.path.dirname(os.path.dirname(model_path)), 'tokenizer.json')
        if not os.path.exists(tokenizer_path):
            tokenizer_path = '/share/users/zengxin/data/AI_tools/progen/progen2/tokenizer.json'
        self.tokenizer = create_tokenizer_custom(file=tokenizer_path)

    def _ll(self, tokens, reduction='mean'):
        with torch.no_grad():
            with torch.amp.autocast('cuda', enabled=True):
                target = torch.tensor(self.tokenizer.encode(tokens).ids).to(self.device)
                logits = self.model(target, labels=target).logits
                logits = logits[:-1, ...]
                target = target[1:]

                bos_token, eos_token = 3, 4
                if target[-1] in [bos_token, eos_token]:
                    logits = logits[:-1, ...]
                    target = target[:-1]

                first_token, last_token = 5, 29
                logits = logits[:, first_token:(last_token+1)]
                target = target - first_token

                return log_likelihood(logits=logits, target=target, reduction=reduction).item()

    def get_perplexity(self, sequence):
        if not sequence or str(sequence).strip() in ["", "NA"] or len(sequence) < 5: 
            return np.nan
        ll_lr = self._ll(tokens=sequence)             
        ll_rl = self._ll(tokens=sequence[::-1])       
        return math.exp(-0.5 * (ll_lr + ll_rl))

def parse_fasta_smart(filepath):
    """
    智能解析单抗 FASTA 文件。
    使用严格的后缀匹配，防止抗体名称内部的 _VH_ 导致误判。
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
            if k.endswith('_VH') or k.endswith('|H'): vh_seq = seqs[k]
            elif k.endswith('_VL') or k.endswith('|L'): vl_seq = seqs[k]
        if not vh_seq and not vl_seq:
            vh_seq = seqs[keys[0]]
            vl_seq = seqs[keys[1]]
            
    return vh_seq, vl_seq

def main():
    parser = argparse.ArgumentParser(description="ProGen2 极简 FASTA 打分 (支持 9 位数主键提取)")
    parser.add_argument("fasta_dir", help="包含抗体 FASTA 文件的目录")
    parser.add_argument("--out_csv", default="stage4a_progen2_scores.csv")
    parser.add_argument("--model", default="/share/users/zengxin/data/public_db/checkpoints/progen/progen2-medium")
    parser.add_argument("--device", default="cuda:0")
    args = parser.parse_args()

    fasta_files = glob.glob(os.path.join(args.fasta_dir, "*.fasta"))
    print(f"[*] 扫库完毕！共发现 {len(fasta_files)} 个独立抗体 FASTA 文件待处理。")

    predictor = NativeProGenPredictor(args.model, args.device)
    results = []

    for idx, fpath in enumerate(fasta_files):
        filename = os.path.basename(fpath)
        base_filename = os.path.splitext(filename)[0]
        
        # 💎 升级：防弹级 9 位数主键切割
        if '_' in base_filename and base_filename.split('_')[0].isdigit():
            raw_no_str = base_filename.split('_')[0]
            name_str = base_filename.split('_', 1)[1]  # 取出下划线后面的所有作为 Name
        else:
            raw_no_str = base_filename
            name_str = base_filename
            
        nums = re.findall(r'\d+', raw_no_str)
        clean_no_int = int(nums[0]) if nums else 999999999
        excel_safe_no = f'="{clean_no_int:09d}"'
        
        vh_seq, vl_seq = parse_fasta_smart(fpath)
        
        vh_ppl = predictor.get_perplexity(vh_seq) if vh_seq else np.nan
        vl_ppl = predictor.get_perplexity(vl_seq) if vl_seq else np.nan
        
        valid_ppls = [p for p in [vh_ppl, vl_ppl] if not np.isnan(p)]
        avg_ppl = sum(valid_ppls) / len(valid_ppls) if valid_ppls else np.nan
        
        results.append({
            "Sort_Key": clean_no_int,
            "No": excel_safe_no,
            "Name": name_str,
            "ProGen2_VH_PPL": vh_ppl,
            "ProGen2_VL_PPL": vl_ppl,
            "ProGen2_Perplexity": avg_ppl
        })
        
        if (idx + 1) % 10 == 0 or (idx + 1) == len(fasta_files): 
            print(f"    - 打分进度: {idx + 1} / {len(fasta_files)}")

    if not results:
        print("[!] 警告: 未找到任何有效的 FASTA 序列进行打分。")
        return

    df = pd.DataFrame(results)
    
    # 按照隐形的 Sort_Key 进行严格的从小到大数学排序
    df = df.sort_values(by="Sort_Key", ascending=True).reset_index(drop=True)
    # 功成身退，删掉用于排序的辅助列
    df = df.drop(columns=["Sort_Key"])
    
    # 导出为带有 BOM 的 UTF-8 格式，无缝衔接 05 缝合器
    df.to_csv(args.out_csv, index=False, encoding='utf-8-sig')
    print(f"\n[+] ProGen2 计算完成！序列已绝对排序，并保存至 {args.out_csv}")

if __name__ == "__main__":
    main()