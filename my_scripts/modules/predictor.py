# -*- coding: utf-8 -*-
"""
NetMHCIIpan 并发调度与解析模块 (Predictor Module)
功能:
    1. 负责封装 NetMHCIIpan-4.3 的二进制命令行调用。
    2. 将 85 个等位基因切分为多个小批次 (Chunks)，利用多进程 (ProcessPoolExecutor) 满载集群算力。
    3. 包含一个极其鲁棒的原生文本解析器 (_parse_xls)，直接从底层的非标表格中精准抽取 Core 和 Rank。
"""
import os
import subprocess
import pandas as pd
import uuid
from concurrent.futures import ProcessPoolExecutor, as_completed
import config

class NetMHCIIpanPredictor:
    def __init__(self, logger):
        self.logger = logger
        self.netmhc_path = config.NETMHC_PATH
        # 严格清洗等位基因名称两端的不可见字符，防止命令行解析崩溃
        self.alleles_list = [a.strip() for a in config.ALLELES.split(',') if a.strip()]
        # 批次大小 (将 85 个基因划分为每批 10 个)，以防命令行参数过长导致 Linux 系统拒绝执行
        self.chunk_size = 10 

    def predict(self, sequence, chain_name, inter_dir):
        """主入口：执行多进程预测并整合结果"""
        # 生成 8 位 UUID，彻底避免多开管线、并行处理多条链时发生的临时文件覆写冲突
        run_id = str(uuid.uuid4())[:8]
        fasta_path = os.path.join(config.TMP_DIR, f"temp_{chain_name}_{run_id}.fasta")
        os.makedirs(config.TMP_DIR, exist_ok=True)
        
        # 构造 NetMHCIIpan 标准输入的 FASTA 文件
        with open(fasta_path, "w") as f:
            f.write(f">{chain_name}\n{sequence}\n")
        
        # 切分等位基因任务池
        chunks = [self.alleles_list[i:i + self.chunk_size] for i in range(0, len(self.alleles_list), self.chunk_size)]
        self.logger.info(f"    [NetMHCIIpan] 共有 {len(self.alleles_list)} 个等位基因，分为 {len(chunks)} 批次进行并发预测...")
        
        all_results = []
        
        # 启动高性能进程池
        with ProcessPoolExecutor(max_workers=config.THREADS) as executor:
            futures = {}
            for idx, chunk in enumerate(chunks):
                xls_path = os.path.join(inter_dir, f"netmhc_chunk_{chain_name}_{run_id}_{idx}.xls")
                # 提交异步计算任务
                futures[executor.submit(self._run_netmhc, fasta_path, chunk, xls_path)] = idx
                
            # 阻塞并收集完成的批次结果
            for future in as_completed(futures):
                idx = futures[future]
                try:
                    res_df = future.result()
                    if not res_df.empty:
                        all_results.append(res_df)
                except Exception as e:
                    self.logger.error(f"    [NetMHCIIpan] 批次 {idx} 预测失败: {e}")
                    
        # 垃圾回收：清理输入的临时序列文件
        if os.path.exists(fasta_path): 
            os.remove(fasta_path)
        
        if not all_results:
            self.logger.warning(f"    [NetMHCIIpan] 链 {chain_name} 未获得任何预测结果！请检查程序权限或序列有效性。")
            return pd.DataFrame()
            
        # 将所有的散列块合并为统一的二维关系型数据表
        final_df = pd.concat(all_results, ignore_index=True)
        return final_df

    def _run_netmhc(self, fasta_path, alleles, out_xls):
        """执行单一批次的命令行调用，并捕获异常"""
        alleles_str = ",".join(alleles)
        cmd = [
            self.netmhc_path,
            "-f", fasta_path,
            "-a", alleles_str,
            "-xls",
            "-xlsfile", out_xls,
            "-BA"  # 输出结合亲和力 (Binding Affinity) 及其他核心参数
        ]
        
        try:
            subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=True)
        except subprocess.CalledProcessError as e:
            raise RuntimeError(f"NetMHCIIpan 执行失败！\nSTDOUT: {e.stdout}\nSTDERR: {e.stderr}")
            
        if not os.path.exists(out_xls):
            raise FileNotFoundError(f"未生成结果文件: {out_xls}")
            
        df = self._parse_xls(out_xls)
        return df

    def _parse_xls(self, xls_path):
        """
        [原生文本解析器] 
        NetMHCIIpan 的导出格式包含了复杂的双层表头，直接用 Pandas 读取极易错位。
        此函数直接按行读取底层文本，将宽表 (Wide Table) 压平为标准的长表 (Long Table)。
        """
        if not os.path.exists(xls_path):
            return pd.DataFrame()
            
        with open(xls_path, 'r') as f:
            lines = [line.strip('\r\n') for line in f.readlines()]
            
        # 1. 动态定位真实表头的起始行
        header_idx = -1
        for i, line in enumerate(lines):
            if line.startswith('Pos\tPeptide'):
                header_idx = i
                break
                
        if header_idx < 1:
            return pd.DataFrame()
            
        # 2. 捕捉错位的双层表头
        headers_0 = lines[header_idx - 1].split('\t')  # 上层表头：包含等位基因名称
        headers_1 = lines[header_idx].split('\t')      # 下层表头：包含 Core, Rank 等指标
        
        allele_cols = {}
        current_allele = None
        
        # 3. 建立指标与列索引的对应字典
        for i in range(len(headers_1)):
            h0 = headers_0[i].strip() if i < len(headers_0) else ""
            h1 = headers_1[i].strip()
            
            # 如果上层出现了新的等位基因，记录为当前追踪基因
            if h0 and h0 not in ['Pos', 'Peptide', 'ID', 'Target', 'Ave', 'NB']:
                current_allele = h0
                if current_allele not in allele_cols:
                    allele_cols[current_allele] = {}
                    
            # 记录该等位基因下属的 Core 和 Rank 对应的物理列索引
            if current_allele:
                if h1 == 'Core':
                    allele_cols[current_allele]['Core'] = i
                elif h1 == 'Rank':
                    allele_cols[current_allele]['Rank'] = i
                    
        records = []
        # 4. 逐行读取底层氨基酸结合数据
        for line in lines[header_idx + 1:]:
            parts = line.split('\t')
            if len(parts) < 3: continue
            
            try:
                pos = int(parts[0])     # NetMHCIIpan 输出的 Pos 默认为 1-based
                peptide = parts[1]      # 完整的 15-mer 多肽序列
            except ValueError:
                continue
                
            # 遍历解析该多肽针对每个等位基因的结合能力
            for allele, cols in allele_cols.items():
                if 'Rank' in cols and cols['Rank'] < len(parts):
                    try:
                        rank = float(parts[cols['Rank']])
                        # 容错：若未输出 Core，默认截取前 9 个氨基酸
                        core = parts[cols['Core']] if 'Core' in cols and cols['Core'] < len(parts) else peptide[:9]
                        
                        # 根据全局配置 (config.py) 动态打上强(S)/中(M)标签
                        bind_level = "S" if rank <= config.S_THRESH else ("M" if rank <= config.M_THRESH else "")
                        if bind_level:
                            records.append({
                                'Pos': pos,
                                'Peptide': peptide,
                                'Core': core,
                                'MHC': allele,
                                'Rank': rank,
                                'BindLevel': bind_level
                            })
                    except ValueError:
                        pass
                        
        return pd.DataFrame(records)