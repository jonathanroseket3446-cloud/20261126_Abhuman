#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=========================================================================================
项目名称: AI-Driven Antibody Humanization - AF3 特征伪造引擎
脚本名称: 08b_batch_msa_hijacker.py
脚本版本: V17.3 (The Ultimate Bulletproof Edition - 终极防弹与容错版)
=========================================================================================
【 📖 核心功能与使用帮助 】

本脚本是彻底粉碎 AlphaFold3 CPU 搜库瓶颈的“黑魔法引擎”。
原理：AF3 在推理前会进行极其耗时的 MSA（多序列比对）和模板搜索，生成庞大的 `_data.json`。
      因为抗体点突变的共进化背景与野生型高度一致，本脚本通过读取野生型的 `_data.json`，
      在内存中瞬间替换氨基酸序列和标识名称，几秒钟内伪造出成千上万变体的特征文件。
      直接投递给 GPU 阵列，实现算力零损耗白嫖。

【 🚀 V17.3 终极防弹特性 】
1. [等长红线防御]: 强校验基线与变体的链长度，一旦发现长度不一(Indel)，立即阻断该变体，防止 GPU 崩溃。
2. [局部异常隔离]: 引入 try-except 容错沙盒，单个 JSON 解析损坏绝不导致全员瘫痪。
3. [多基线智能规避]: 自动探测并跳过 Humanized_Original 和 Parental_Murine，防止自我覆写。
4. [名称精准剥离]: 安全替换 JSON 内部的 name 字段，杜绝 GPU 输出目录重叠覆盖同归于尽。

运行命令示例：
    python 08b_batch_msa_hijacker.py <基线_input.json> <基线_data.json> <变体JSON输入目录> <特征伪造输出目录>
=========================================================================================
"""

import os
import sys
import json
import time
import glob
import traceback
from pathlib import Path

def extract_info_from_json(json_path):
    """
    提取 AF3 JSON 中的任务名与单/双链序列。
    加入异常处理，防止因为单个 JSON 损坏导致读取崩溃。
    """
    try:
        with open(json_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        name = data.get('name', '')
        seq_dict = {}
        for item in data.get('sequences', []):
            if 'protein' in item:
                # AF3 标准：id 通常为 ["A"] 或 ["B"]
                chain_id = item['protein']['id'][0]
                seq_dict[chain_id] = item['protein']['sequence']
        return name, seq_dict
    except Exception as e:
        raise ValueError(f"JSON 解析失败: {str(e)}")

def main():
    # 1. 严格的参数拦截
    if len(sys.argv) != 5:
        print("\033[31m[!] 错误: 参数缺失或不匹配。\033[0m")
        print("用法: python 08b_batch_msa_hijacker.py <基线_input.json> <基线_data.json> <变体JSON目录> <特征输出根目录>")
        sys.exit(1)

    wt_input_path = sys.argv[1]
    wt_data_path = sys.argv[2]
    json_dir = sys.argv[3]
    result_root_dir = sys.argv[4]
    
    start_time = time.time()

    print(f"\n\033[36m[*] ⚡ 启动 AF3 离线批量 MSA 篡改引擎 (V17.3 终极防弹版)...\033[0m")
    
    # 2. 提取基线信息
    try:
        wt_name, wt_seqs = extract_info_from_json(wt_input_path)
    except Exception as e:
        print(f"\033[31m[!] 致命错误: 无法解析基线 JSON ({wt_input_path})\n{e}\033[0m")
        sys.exit(1)
        
    # 3. 读取极其庞大的基线特征文件到内存
    print(f"[*] 📂 正在将基线特征 ({os.path.basename(wt_data_path)}) 载入内存池...")
    try:
        with open(wt_data_path, 'r', encoding='utf-8') as f:
            baseline_data_str = f.read()
    except Exception as e:
        print(f"\033[31m[!] 致命错误: 无法读取基线特征文件\n{e}\033[0m")
        sys.exit(1)

    json_files = glob.glob(os.path.join(json_dir, "*.json"))
    success_count = 0
    fail_count = 0

    print(f"[*] 🔍 扫描到 {len(json_files)} 个变体 JSON 任务，启动高通量篡改...")

    # 4. 遍历所有变体进行高通量篡改落盘
    for j_path in json_files:
        basename = Path(j_path).stem
        
        # 🛡️ 防御机制 A：智能跳过基线自身与鼠源（序列长度不同，不能复用同源特征）
        if "Humanized_Original_VL_Humanized_Original" in basename or "Parental_Murine" in basename:
            continue 
            
        try:
            # 提取当前变体的序列信息
            _, mut_seqs = extract_info_from_json(j_path)
            
            # 使用内存中完整的特征字符串副本
            hijacked_str = baseline_data_str
            
            # 🛡️ 防御机制 B：序列等长强校验与替换
            for chain_id, wt_seq in wt_seqs.items():
                if chain_id in mut_seqs:
                    mut_seq = mut_seqs[chain_id]
                    
                    # 如果基线与变体序列完全一样，则无需替换
                    if wt_seq == mut_seq:
                        continue
                        
                    # 【核心物理阻断】：序列长度必须绝对一致，否则张量崩溃！
                    if len(wt_seq) != len(mut_seq):
                        raise ValueError(f"等长校验失败！链 {chain_id} 基线长 {len(wt_seq)}, 变体长 {len(mut_seq)}")
                    
                    # 执行安全字符串全局替换 (瞬间篡改 MSA 和 Query 序列)
                    hijacked_str = hijacked_str.replace(wt_seq, mut_seq)

            # 🛡️ 防御机制 C：篡改底层标识名称 (防止 AF3 在同一个文件夹下疯狂覆写)
            hijacked_str = hijacked_str.replace(f'"name": "{wt_name}"', f'"name": "{basename}"')

            # 5. 构建 AF3 标准的输出目录并强制写出
            out_dir = os.path.join(result_root_dir, basename)
            os.makedirs(out_dir, exist_ok=True)
            out_data_path = os.path.join(out_dir, f"{basename}_data.json")

            # 纯净 I/O 写入
            with open(out_data_path, 'w', encoding='utf-8') as f:
                f.write(hijacked_str)
                
            success_count += 1
            # 每成功 50 个打印一次进度，避免满屏刷屏
            if success_count % 50 == 0:
                print(f"    [✔] 已成功注入 {success_count} 个变体...")
                
        except Exception as e:
            # 🛡️ 防御机制 D：异常隔离沙盒 (单点报错不影响全局)
            fail_count += 1
            print(f"    \033[31m[✘] 变体注入失败: {basename} | 错误: {str(e)}\033[0m")
            continue # 捕获异常后，继续处理下一个变体

    # 6. 终极审计报告
    elapsed_time = time.time() - start_time
    print(f"\n\033[32m[+] 🧬 批量特征伪造大满贯收官！\033[0m")
    print(f"    - 成功篡改并下发: {success_count} 个")
    print(f"    - 异常拦截与跳过: {fail_count} 个")
    print(f"    - 引擎总计耗时  : {elapsed_time:.2f} 秒")

if __name__ == "__main__":
    main()