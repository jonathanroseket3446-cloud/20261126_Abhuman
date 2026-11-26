# -*- coding: utf-8 -*-
"""
FASTA 文件解析器 (FASTA Parser)
功能：轻量、快速地读取抗体多序列文件，自动修复序列内部可能存在的换行或不可见空格。
"""

def parse_fasta(file_path):
    """
    解析标准的 FASTA 序列文本。
    
    参数: file_path (str) - .fasta 文件路径
    返回: dict - 字典形式的映射 { "序列名称 (如 HC1)": "纯氨基酸序列" }
    """
    sequences = {}
    current_name = ""
    current_seq = []
    
    with open(file_path, "r", encoding="utf-8") as f:
        for line in f:
            # 清理头尾隐藏的制表符或换行符
            line = line.strip()
            
            # 跳过纯空行
            if not line: 
                continue
                
            # 遇到 '>' 符号，表示进入了一条全新的序列
            if line.startswith(">"):
                # 如果此前已经读取过序列块，说明上一条序列结束，进行拼接后保存入字典
                if current_name:
                    sequences[current_name] = "".join(current_seq)
                    
                # 记录新序列名称 (剔除 '>' 标识)
                current_name = line[1:].strip()
                current_seq = []  # 重置缓存
            else:
                # 处于序列读取区间，加入缓存数组
                current_seq.append(line)
                
        # 兜底：循环结束时，确保保存文件中的最后一条抗体序列
        if current_name:
            sequences[current_name] = "".join(current_seq)
            
    return sequences