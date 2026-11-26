# -*- coding: utf-8 -*-
"""
免疫耐受双重过滤引擎 (Immune Tolerance Filter Engine)
核心功能：在算分之前，通过大自然“胸腺阴性选择”的原理剔除无害多肽，挤出预测分数中的水分。
    1. 胚系过滤 (Germline Filter): 拦截与人类天然抗体序列 100% 匹配的核心肽。
    2. 高丰度过滤 (High-Abundance Filter): 提取 MHC 凹槽中暴露给 TCR 的接触面 (P2,3,5,7,8)，
       若该接触面结构在人体高丰度蛋白中出现过，则认为 T 细胞对该结构已耐受。
"""
import os
import pandas as pd
from Bio import SeqIO
import config

class FilterEngine:
    def __init__(self, germline_fasta, abundance_csv, logger):
        self.logger = logger
        # 初始化时将庞大的数据库直接加载为 Hash 字典/集合，后续查询时间复杂度为 O(1)
        self.germline_peptides = self._load_germlines(germline_fasta)
        self.abundance_dict = self._load_abundance(abundance_csv)

    def _load_germlines(self, fasta_path):
        """加载胚系抗体序列，使用滑动窗口自动提取所有可能的人类天然 9-mer 核心肽"""
        germlines = set()
        if not os.path.exists(fasta_path):
            self.logger.warning(f"    [Filter] 警告: 未找到胚系基因文件 {fasta_path}，无法进行 Germline 过滤。")
            return germlines
            
        for record in SeqIO.parse(fasta_path, "fasta"):
            seq = str(record.seq).upper()
            # 滑动窗口: 步长为 1，提取长度为 9 的片段
            for i in range(len(seq) - 8):
                germlines.add(seq[i:i+9])
                
        self.logger.info(f"    [Filter] 已加载 {len(germlines)} 个人类天然胚系 9-mer 核心肽。")
        return germlines

    def _load_abundance(self, csv_path):
        """
        加载人体蛋白质组丰度数据。
        支持全长蛋白质或肽段输入。无论输入多长，强制转化为影响 T 细胞识别的核心 5-mer。
        """
        abundance = {}
        if not os.path.exists(csv_path):
            self.logger.warning(f"    [Filter] 警告: 未找到丰度文件 {csv_path}，无法进行高丰度耐受过滤。")
            return abundance
            
        try:
            df = pd.read_csv(csv_path)
            # 动态适配列名，防止因表头微调导致报错
            seq_col = 'Sequence' if 'Sequence' in df.columns else 'Peptide'
            abund_col = 'abundance' if 'abundance' in df.columns else 'Abundance'
            
            for _, row in df.iterrows():
                peptide = str(row[seq_col]).strip().upper()
                
                try:
                    val = float(row[abund_col])
                except ValueError:
                    continue  # 若该行丰度值非法（如 NA），静默跳过
                
                # 方案 1: 如果 CSV 给定的是大片段蛋白，开启滑动窗口切分
                if len(peptide) >= 9:
                    for i in range(len(peptide) - 8):
                        core = peptide[i : i+9]
                        # 提取 MHC-II 类分子的 TCR 接触面 (P2, P3, P5, P7, P8 对应索引 1, 2, 4, 6, 7)
                        tcr_face = core[1] + core[2] + core[4] + core[6] + core[7]
                        
                        # 🔴 核心聚合逻辑：不同的多肽可能具有完全相同的 TCR 接触面。
                        # 只要有一个高丰度蛋白携带了此接触面，免疫系统便已耐受。因此必须保留最大丰度 (max)。
                        if tcr_face in abundance:
                            abundance[tcr_face] = max(abundance[tcr_face], val)
                        else:
                            abundance[tcr_face] = val
                            
                # 方案 2: 如果 CSV 数据库本身就是预处理好的 5-mer
                elif len(peptide) == 5:
                    tcr_face = peptide
                    if tcr_face in abundance:
                        abundance[tcr_face] = max(abundance[tcr_face], val)
                    else:
                        abundance[tcr_face] = val
                        
            self.logger.info(f"    [Filter] 已从人体丰度库中提取并建立 {len(abundance)} 条独特的 TCR 接触面耐受基线。")
        except Exception as e:
            self.logger.error(f"    [Filter] 读取或处理丰度文件失败: {e}")
            
        return abundance

    def get_filter_status(self, core_peptide):
        """
        判断一个测序得到的 9-mer 核心肽是否已被免疫系统天然耐受。
        
        参数: core_peptide (str) - 长度为 9 的抗体片段
        返回: 
            'Non-filtered': 未命中任何耐受机制，为真实的免疫原性威胁。
            'Self (Germline)': 胚系基因 100% 匹配，安全。
            'High-Abundance (数值)': 伪装成高丰度自身蛋白，安全。
        """
        if not isinstance(core_peptide, str) or len(core_peptide) != 9:
            return 'Non-filtered'
            
        # 1. 第一层过滤：检查是否精确存在于人类胚系抗体基因库中
        if core_peptide in self.germline_peptides:
            return 'Self (Germline)'
            
        # 2. 第二层过滤：检查其向外暴露的 TCR 接触面是否为人体高丰度结构
        tcr_face = core_peptide[1] + core_peptide[2] + core_peptide[4] + core_peptide[6] + core_peptide[7]
        abund = self.abundance_dict.get(tcr_face, 0.0)
        
        # 若丰度大于阈值，说明该结构早已对 T 细胞诱导了无能性 (Anergy)
        if abund >= config.ABUNDANCE_THRESH:
            return f'High-Abundance ({abund:.2f})'
            
        return 'Non-filtered'