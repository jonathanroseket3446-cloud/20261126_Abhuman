# -*- coding: utf-8 -*-
"""
全局超参数与配置中心 (Global Configuration)
功能：统一管理所有外部工具路径、多线程并发规模、打分权重阈值及 Lonza 85个核心等位基因的人群表型频率。
"""
import os
import sys

# ==========================================
# 1. 系统路径与运行配置 (System Configuration)
# ==========================================
NETMHC_PATH = "/share/users/zengxin/data/AI_tools/netMHCIIpan-4.3/netMHCIIpan" 

# 🌟 修复 Nuitka --onefile 的路径大坑
# 如果是被打包成了单文件可执行程序，使用 sys.argv[0] 获取真实存放的物理路径
if getattr(sys, 'frozen', False) and hasattr(sys, '_MEIPASS'):
    # PyInstaller 兼容写法
    BASE_DIR = os.path.dirname(os.path.abspath(sys.argv[0]))
elif '__compiled__' in globals():
    # Nuitka 兼容写法
    BASE_DIR = os.path.dirname(os.path.abspath(sys.argv[0]))
else:
    # 原生 Python 脚本运行
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

TMP_DIR = os.path.join(BASE_DIR, "tmp")          
RESULTS_DIR = os.path.join(BASE_DIR, "results")  
DATA_DIR = os.path.join(BASE_DIR, "data")

# 进程池并行计算线程数 (基于 HPC 节点配置，建议填入 CPU 核心数的 80%-100% 以拉满算力)
THREADS = 98

# ==========================================
# 2. 预测与免疫耐受过滤阈值 (Prediction & Filter Thresholds)
# ==========================================
# NetMHCIIpan 的 %Rank 亲和力结合判定阈值 (百分比，越小代表结合越强)
S_THRESH = 2.13   # Strong binder: %Rank <= 2.0% (被认定为具有强烈呈递能力的表位)
M_THRESH = 38.46  # Medium binder: 2.0% < %Rank <= 10.0% (中等结合能力)

# 自身抗原丰度耐受阈值 (Abundance Tolerance Threshold, 单位为 PaxDB ppm)
# 生物学意义：T细胞在胸腺发育时会经历阴性选择。如果一个多肽的 TCR 接触面 (P2,3,5,7,8) 
# 在人体内高丰度表达的自身蛋白中出现过，针对该多肽的 T 细胞大概率已被清除（免疫耐受）。
# 此值根据你的 proteome_abundance.csv 数据量级设定（26.0 约代表丰度排名前 25% 的蛋白）。
ABUNDANCE_THRESH = 92.0  

# ==========================================
# 3. 免疫原性算分超参数 (Scoring Hyperparameters)
# ==========================================
# 对等位基因结合强度分配的算分权重
# 在 Lonza 的金标准体系中，S(强结合) 和 M(中结合) 只要命中 DRB1，产生的风险权重相同。
WEIGHT_S = 1.0
#WEIGHT_M = 1.0
WEIGHT_M = 1

# 混杂度放大系数 (Promiscuity Alpha)
# 用于惩罚那些能同时结合多个不同 HLA 的“超级表位”(目前设为 0 即按等位基因频率线性累加，不呈指数爆炸)
PROMISCUITY_ALPHA = 0.02

# 临床 ADA (抗药抗体) 发生率线性回归系数 (基于历史真实临床数据集校准得出)
# 公式: Predicted_ADA(%) = Global_Score * SLOPE + INTERCEPT
ADA_SLOPE = 0.01011
ADA_INTERCEPT = -10.87

# ==========================================
# 4. 全球高频等位基因库及表型频率 (Phenotypic Frequencies)
# ==========================================
# 数据来源: Epibase 85 全球代表性基因库。数值代表人群中携带该基因型的人数百分比 (%)。
ALLELE_FREQUENCIES = {
    # --- DRB1 (主效基因家族，决定 T 细胞应答的绝对主力。其 S 和 M 结合均计入 Global Score 总分) ---
    "DRB1_0101": 6.6, "DRB1_0102": 2.4, "DRB1_0301": 13.0, "DRB1_0302": 1.5,
    "DRB1_0304": 0.4, "DRB1_0401": 4.8, "DRB1_0403": 3.2, "DRB1_0404": 2.9,
    "DRB1_0405": 5.5, "DRB1_0406": 1.8, "DRB1_0407": 1.4, "DRB1_0410": 0.2,
    "DRB1_0411": 0.2, "DRB1_0701": 16.4, "DRB1_0801": 1.7, "DRB1_0802": 2.0,
    "DRB1_0803": 5.9, "DRB1_0804": 1.1, "DRB1_0901": 10.8, "DRB1_1001": 4.6,
    "DRB1_1101": 10.5, "DRB1_1102": 1.1, "DRB1_1104": 2.4, "DRB1_1106": 0.9,
    "DRB1_1110": 0.3, "DRB1_1201": 4.5, "DRB1_1202": 10.8, "DRB1_1301": 6.4,
    "DRB1_1302": 6.7, "DRB1_1303": 2.8, "DRB1_1304": 0.3, "DRB1_1312": 0.8,
    "DRB1_1401": 6.9, "DRB1_1402": 1.1, "DRB1_1404": 2.0, "DRB1_1405": 1.6,
    "DRB1_1406": 0.8, "DRB1_1501": 14.0, "DRB1_1502": 8.8, "DRB1_1503": 3.7,
    "DRB1_1504": 1.2, "DRB1_1601": 1.4, "DRB1_1602": 4.0,
    
    # --- DRB3/4/5 (次要辅佐基因，S 和 M 算作潜在高危，但根据业界惯例不计入定量总分) ---
    "DRB3_0101": 10.9, "DRB3_0201": 2.1, "DRB3_0202": 23.3, "DRB3_0301": 10.4,
    "DRB4_0101": 27.8, "DRB5_0101": 12.1, "DRB5_0102": 5.5, "DRB5_0202": 1.4,
    
    # --- DQ (低表达基因，仅提取 S(Strong) 强结合算作高危，不计入总分) ---
    "HLA-DQA10101-DQB10501": 10.2, "HLA-DQA10101-DQB10502": 0.1, "HLA-DQA10101-DQB10503": 6.2,
    "HLA-DQA10102-DQB10501": 1.6, "HLA-DQA10102-DQB10502": 1.8, "HLA-DQA10102-DQB10602": 14.8, 
    "HLA-DQA10102-DQB10604": 2.8, "HLA-DQA10102-DQB10609": 0.6,
    "HLA-DQA10103-DQB10603": 4.6, "HLA-DQA10103-DQB10609": 0.2, "HLA-DQA10201-DQB10201": 0.9,
    "HLA-DQA10201-DQB10202": 10.1, "HLA-DQA10301-DQB10301": 13.0, "HLA-DQA10301-DQB10302": 8.1,
    "HLA-DQA10401-DQB10402": 6.8, "HLA-DQA10501-DQB10201": 10.5, "HLA-DQA10501-DQB10301": 13.0,
    "HLA-DQA10601-DQB10301": 0.0, "HLA-DQA10601-DQB10402": 0.0,
    
    # --- DP (低表达基因，同样仅提取 S(Strong) 强结合算作高危，不计入总分) ---
    "HLA-DPA10103-DPB10201": 17.5, "HLA-DPA10103-DPB10202": 0.6, "HLA-DPA10103-DPB10301": 6.2,
    "HLA-DPA10103-DPB10401": 25.2, "HLA-DPA10103-DPB10402": 6.7, "HLA-DPA10103-DPB10501": 17.5,
    "HLA-DPA10103-DPB10901": 2.1, "HLA-DPA10103-DPB11401": 2.2, "HLA-DPA10201-DPB10101": 8.5,
    "HLA-DPA10201-DPB10501": 1.4, "HLA-DPA10201-DPB11101": 1.4, "HLA-DPA10201-DPB11701": 0.7
}

# 组合出提供给 NetMHCIIpan 二进制程序的 "-a" 参数 (逗号分隔的合法字符串)
ALLELES = ",".join(ALLELE_FREQUENCIES.keys())