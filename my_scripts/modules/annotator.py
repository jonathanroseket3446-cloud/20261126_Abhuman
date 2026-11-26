# -*- coding: utf-8 -*-
"""
抗体序列结构域注释模块 (Sequence Region Annotator)
功能：利用 abnumber 库采用 IMGT 标准，自动将氨基酸序列切分为精确的 FR (框架区) 和 CDR (互补决定区)。
    并负责处理抗原表位跨越边界 (Boundary) 时的组合命名 (如 FR3/CDR3)。
"""
from abnumber import Chain

def get_peptide_region(start_idx, region_map, length=9):
    """
    提取某个多肽覆盖的所有独立抗体区域名称并进行拼接。
    这是生成专业 Lonza 报告的关键步骤，让研究员知道多肽跨越了哪些结构域，方便指导后续点突变。
    
    参数:
        start_idx: 肽段起始索引 (0-based)
        region_map: 全长序列的区域映射列表
        length: 肽段长度 (通常为 9-mer Core)
    返回: 例如 'VH_FR3 / VH_CDR3' 的组合字符串
    """
    # 确保索引不越界
    end_idx = min(start_idx + length, len(region_map))
    if start_idx >= len(region_map) or start_idx < 0:
        return "Unknown"
        
    # 获取这段多肽覆盖的所有单一区域
    covered_regions = region_map[start_idx:end_idx]
    
    # 保持原有物理顺序并去重 (例如 ['VH_FR3', 'VH_FR3', 'VH_CDR3'] -> ['VH_FR3', 'VH_CDR3'])
    seen = []
    for r in covered_regions:
        if r not in seen and r != "Unknown":
            seen.append(r)
            
    return " / ".join(seen) if seen else "Unknown"

def annotate_sequence(sequence, scheme='imgt'):
    """
    使用 IMGT 方案对待测序列进行全自动结构域解析。
    支持复杂抗体格式（包括单抗、双抗、VHH等），会自动递增编号如 VH1, VH2。
    """
    # 初始化：所有不属于 Fv 区的序列片段 (如信号肽、Linker、Fc段) 默认标记为 Constant/Linker
    region_map = ['Constant/Linker'] * len(sequence)
    try:
        domains = Chain.multiple_domains(sequence, scheme=scheme)
        if not domains:
            return region_map
            
        # 1. 统计各类型 Domain 的数量，处理多特异性抗体串联 (如 VH, VH)
        chain_counts = {}
        for domain in domains:
            chain_counts[domain.chain_type] = chain_counts.get(domain.chain_type, 0) + 1
            
        chain_seen = {}
        search_start = 0
        
        for domain in domains:
            fv_seq = domain.seq
            start_idx = sequence.find(fv_seq, search_start)
            if start_idx == -1: 
                continue
            
            # 2. 确定 Domain 的大类前缀 (H 重链 -> VH, K 轻链 -> VK, L 轻链 -> VL)
            ctype = domain.chain_type
            chain_seen[ctype] = chain_seen.get(ctype, 0) + 1
            
            # 如果存在多条同类链，追加数字后缀予以区分 (例如 VHH_1, VHH_2)
            if chain_counts[ctype] > 1:
                domain_prefix = f"V{ctype}{chain_seen[ctype]}"
            else:
                domain_prefix = f"V{ctype}"
                
            current_idx = start_idx
            
            # IMGT 标准的 7 个子结构域划分
            regions = [
                ('FR1', domain.fr1_seq), ('CDR1', domain.cdr1_seq),
                ('FR2', domain.fr2_seq), ('CDR2', domain.cdr2_seq),
                ('FR3', domain.fr3_seq), ('CDR3', domain.cdr3_seq),
                ('FR4', domain.fr4_seq)
            ]
            
            # 3. 将对应区间内的氨基酸一一映射到 region_map 列表中
            for reg_name, reg_seq in regions:
                if not reg_seq: continue  # 容错：跳过可能为空的极短区域
                length = len(reg_seq)
                for i in range(current_idx, current_idx + length):
                    if i < len(region_map):
                        region_map[i] = f"{domain_prefix}_{reg_name}"
                current_idx += length
            
            search_start = current_idx
            
        return region_map
    except Exception as e:
        print(f"  [警告] 解析序列结构域遇到错误, 将回退为纯 Constant/Linker 标注: {e}")
        return region_map