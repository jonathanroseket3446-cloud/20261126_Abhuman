#!/bin/bash
# ====================================================================================================
# 🧬 项目名称: AI-Driven Antibody Humanization Ultimate Pipeline (抗体人源化终极管线)
# 📜 脚本名称: run_ultimate_pipeline_full_VHVL.sh
# 🚀 脚本版本: V17.7 (The Ultimate Audit & Parameter Reference Edition - 终极审计与参数解说防弹版)
#
# 【🌟 V17.7 核心架构与全景审计系统说明】
#   1. 全景参数解说 (Parameter Reference): 每一个核心算法模块(06, 08, 17)执行前，均配有详细的
#      参数字典注释，确保管线的超参数(Hyperparameters)修改拥有绝对透明度。
#   2. 双基线先遣护航 (Dual-Baseline): S1 阶段同时发射 `Humanized_Original` 和 `Parental_Murine` 
#      至 CPU 提取特征，死等两者全部落盘后再开启裂变，彻底消除底层张量与 Indel 死锁。
#   3. 智能目录穿透 (Smart Penetration): S3 阶段修复硬链接冲突。选择 shared 时全盘穿透秒出结果；
#      选择 fresh 时，强制隔离 S2 变体缓存，逼迫底层 09 脚本重搜 MSA (仅穿透保护双基线)。
#   4. 军工级日志审计 (Audit Trail): 双轨输出，屏幕高亮显示 + 纯净日志落盘。
# ====================================================================================================

# 开启极严苛模式：遇到未定义变量(-u)或命令失败(-e)立即退出，管道错误阻断(-o pipefail)
set -euo pipefail
ulimit -n 1048576

# =========================================================================================
# 🎛️ 1. 全局调度开关与参数准备
# =========================================================================================
# 💎 [核心战略控制台]: 设定 Stage 3 终极选拔的 MSA 构建策略
#  - "shared" : 极速白嫖 S2 资产。通过硬链接穿透历史结果，09 脚本 0 秒闪退跳过 CPU，直连 GPU。
#  - "fresh"  : 强制隔离 S2 变体缓存，让 09 脚本将 300 个精英分子打回 CPU 队列从头深度测算。
#S3_MSA_STRATEGY="shared"
S3_MSA_STRATEGY="fresh"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BLUE='\033[1;34m'
PURPLE='\033[0;35m'
NC='\033[0m'

# -----------------------------------------------------------------------------------------
# 📖 2. 详细的系统帮助与模块拦截器 (Usage & Help)
# -----------------------------------------------------------------------------------------
print_usage() {
    echo -e "${BLUE}┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓${NC}"
    echo -e "${BLUE}┃${NC} ${GREEN}🧬 Antibody Humanization Ultimate Pipeline (V17.7 AF3 终极审计版) ${NC}                    ${BLUE}┃${NC}"
    echo -e "${BLUE}┣━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┫${NC}"
    echo -e "${BLUE}┃${NC} ${YELLOW}【系统模块详解】${NC}                                                                           ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [01 脚本] generate_combinations: 解析序列对齐表，生成全景探索变体 JSON。               ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [08b脚本] batch_msa_hijacker   : 离线窃取基线 MSA，瞬间篡改序列与 JSON 名称，直连 GPU。${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [09 脚本] submit_af3_cluster   : AF3 双队列调度大脑 (CPU 限流防爆，GPU 并发渲染)。     ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [10 脚本] process_af3_results  : 从 AF3 结果中提取 PDB 模型与置信度 JSON。             ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [03 脚本] analyze_af3_structs  : 基础物理对齐，提取 RMSD 与 ipTM / pTM。               ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [06 脚本] pareto_recombination : 多体展开 (MBE) 算法与高斯帕累托前沿高阶组装。         ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [08 脚本] elite_selector       : Z-Score 精英水池抽样，提取 Top 300 进入决战。         ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [11 脚本] rename_af3_pdb       : 双轨规范化对齐审计 (9位数重命名 PDB 与 JSON)。        ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [12 脚本] analyze_af3_structs  : 终极满血物理对齐与全部特征榨取。                       ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [14-16脚本] 多维临床验证与大一统缝合: ProGen2, NetMHCIIpan, BioPhi, 数据矩阵缝合。     ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   [17-18脚本] 交付层: CRO 梦之队大名单提取，IMGT 溯源级 Word 结案报告渲染。              ${BLUE}┃${NC}"
    echo -e "${BLUE}┣━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┫${NC}"
    echo -e "${BLUE}┃${NC} ${YELLOW}【使用语法】${NC}                                                                               ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC}   bash $0 <input_file.txt> [project_prefix]                                      ${BLUE}┃${NC}"
    echo -e "${BLUE}┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛${NC}"
    exit 0
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then print_usage; fi
if [ -z "${1:-}" ]; then echo -e "${RED}[!] 致命错误: 必须提供输入文本文件！${NC}"; exit 1; fi

# -----------------------------------------------------------------------------------------
# 🛠️ 3. 核心路径映射与双轨日志系统
# -----------------------------------------------------------------------------------------
LOCAL_PREFIX="/home/${USER}"
SHARE_PREFIX="/share/users/${USER}"
LOCAL_SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
#SCRIPT_DIR="${LOCAL_SCRIPT_DIR/$LOCAL_PREFIX/$SHARE_PREFIX}"
SCRIPT_DIR="/share/users/${USER}/data/AI_tools/scripts/biophi/20260707_biophi_V5_1"

to_share_path() {
    local input_path="$1"
    local abs_path
    if [[ "$input_path" = /* ]]; then abs_path="$input_path"
    else abs_path="$(pwd)/$input_path"; fi
    if [[ "$abs_path" == "$LOCAL_PREFIX"* ]]; then echo "${abs_path/$LOCAL_PREFIX/$SHARE_PREFIX}"
    else echo "$abs_path"; fi
}

INPUT_FILE=$(to_share_path "$1")
PROJECT_PREFIX="${2:-$(basename "$(pwd)")}"

LOG_DIR=$(to_share_path "./${PROJECT_PREFIX}_logs")
mkdir -p "$LOG_DIR"
LOG_FILE="${LOG_DIR}/pipeline_audit_trail_$(date +'%Y%m%d_%H%M%S').log"

log_info() { echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')] [INFO] $1${NC}"; }
log_warn() { echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] [WARN] $1${NC}"; }
log_error() { echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] [ERROR] $1${NC}"; exit 1; }

SBATCH_SCRIPT="${SCRIPT_DIR}/20260206_5_af3_slurm_template.sbatch"
CPU_PARTITION="cpu"

format_time() {
    local t=$1
    printf '%02dh:%02dm:%02ds' $((t/3600)) $((t%3600/60)) $((t%60))
}

log_header() {
    echo -e "\n${BLUE}========================================================================================${NC}"
    echo -e "${GREEN} 🚀 [ 模块进阶 ] $1 ${NC}"
    echo -e "${BLUE}========================================================================================${NC}"
}

# 💎 终极审计版执行器：每一步均详细记录命令与耗时
run_step() {
    local step_desc="$1"
    local cmd="$2"
    local sleep_time="${3:-3}" 
    local start_str=$(date +'%Y-%m-%d %H:%M:%S')
    local start_ts=$(date +%s)
    local current_env="${CONDA_DEFAULT_ENV:-System_Base}"
    
    echo -e "\n${PURPLE}▶▶▶▶▶ [启动阶段]: ${step_desc} ▶▶▶▶▶${NC}"
    echo -e "${CYAN}[运行环境]: conda activate ${current_env}${NC}"
    echo -e "${CYAN}[开始时间]: ${start_str}${NC}"
    echo -e "${YELLOW}[审计与复现 | 原始执行命令]:${NC}"
    echo -e "${GREEN}${cmd}${NC}"
    echo -e "${PURPLE}----------------------------------------------------------------------------------------${NC}"
    
    eval "$cmd"
    
    local end_ts=$(date +%s)
    local duration=$((end_ts - start_ts))
    local end_str=$(date +'%Y-%m-%d %H:%M:%S')
    
    echo -e "${PURPLE}----------------------------------------------------------------------------------------${NC}"
    echo -e "${GREEN}[✔ 阶段完成] 结束时间: ${end_str} | 本步耗时: $(format_time "$duration")${NC}"
    
    if [ "$sleep_time" -gt 0 ]; then 
        echo -e "${CYAN}[系统冷却] 休眠 ${sleep_time} 秒以释放底层存储 I/O 句柄...${NC}"
        sleep "$sleep_time"
    fi
}

# 断点续传拦截器
skip_if_done() {
    if [ -s "$1" ]; then
        echo -e "\n${YELLOW}⏭️  [断点续传拦截] 探测锚点: $1${NC}"
        echo -e "${YELLOW}    -> 产物已存在，自动跳过阶段: [$2]${NC}"
        return 0
    else 
        return 1
    fi
}

# AF3 集群巡航雷达
wait_af3_jobs() {
    local input_dir="$1"
    local desc="$2"
    local start_ts=$(date +%s)
    
    echo -e "\n${CYAN}📡 [AF3 雷达] 正在扫描目录 ${input_dir} 获取靶点标识...${NC}"
    local sample_json=$(ls "$input_dir"/*.json 2>/dev/null | head -n 1 || true)
    
    if [ -z "$sample_json" ]; then 
        log_warn "目录内未发现 JSON，无计算任务，雷达退出。"
        return 0
    fi
    
    local target_id=$(basename "$sample_json" | awk -F'_' '{print $2"_"$3}')
    echo -e "${CYAN}📡 [AF3 雷达] 成功锁定项目队列标识: [${target_id}]，开始持续巡航...${NC}"
    
    while true; do
        local pending=$(squeue -h -u "$USER" -o "%j" 2>/dev/null | grep -E "^(AF3MSA_|AF3Fold_)" | grep "${target_id}" -c || true)
        if [ "$pending" -eq 0 ]; then
            local dur=$(( $(date +%s) - start_ts ))
            echo -e "${GREEN}✅ [AF3 雷达] 所有阵列计算完毕！渲染总耗时: $(format_time "$dur")${NC}"
            break
        fi
        echo -e "${YELLOW}   [$(date +'%H:%M:%S')] 算力燃烧中... 队列剩余任务数: ${pending}${NC}"
        sleep 60
    done
}

source /share/software/miniforge3/etc/profile.d/conda.sh

# =========================================================================================
# ⚙️ 4. 环境定义与全局变量字典 (Variables Dictionary)
# =========================================================================================
OASIS_DB="/share/users/${USER}/data/public_db/biophi/OASis_9mers_v1.db"
IMGT_DB_DIR="/share/users/${USER}/data/public_db/IMGT_germline/"

ENV_ANTIBODY="antibody"
ENV_PROGEN="progen"
ENV_ADA="netMHCIIpan"
ENV_BIOPHI="biophi"

S1_AF3_INPUT_DIR=$(to_share_path "./stage1_af3_json")
S1_AF3_RESULT_DIR=$(to_share_path "./stage1_af3_json/result")
S1_FINAL_PDB_DIR=$(to_share_path "./stage1_af3_final_pdb")
S1_COMBINATIONS_CSV=$(to_share_path "./stage1_antibody_combinations.csv")
S1_REPORT_TXT=$(to_share_path "./stage1_antibody_analysis_report_final.txt")
S1_FINAL_REPORT_CSV=$(to_share_path "./stage1_af3_structure_analysis.csv") 

S2_AF3_INPUT_DIR=$(to_share_path "./stage2_af3_json")
S2_AF3_RESULT_DIR=$(to_share_path "./stage2_af3_json/result")
S2_FINAL_PDB_DIR=$(to_share_path "./stage2_af3_final_pdb")
S2_COMBINATIONS_CSV=$(to_share_path "./stage2_antibody_combinations.csv")
S2_FINAL_REPORT_CSV=$(to_share_path "./stage2_af3_structure_analysis.csv") 

S3_AF3_INPUT_DIR=$(to_share_path "./stage3_af3_json")
S3_AF3_RESULT_DIR=$(to_share_path "./stage3_af3_json/result")
S3_FINAL_PDB_DIR=$(to_share_path "./stage3_af3_final_pdb")
S3_STAGE3_CSV=$(to_share_path "./stage3_elite_300.csv")
S3_AF3_FASTA_DIR=$(to_share_path "./stage3_af3_fasta")
S3_AF3_MERGED_FASTA=$(to_share_path "./stage3_af3_merged.fasta")
S3_FINAL_REPORT_CSV=$(to_share_path "./stage3_af3_structure_analysis.csv")

S4_PROGEN_CSV=$(to_share_path "./stage4a_progen2.csv")
S4_ADA_CSV=$(to_share_path "./stage4b_ada.csv")
S4_BIOPHI_XLSX=$(to_share_path "./stage4c_biophi_oasis.xlsx")
S4_BIOPHI_CSV=$(to_share_path "./stage4c_biophi_oasis.csv")

ULTIMATE_REPORT_EXCEL=$(to_share_path "./${PROJECT_PREFIX}_ultimate_af3_full_report.csv")
DASHBOARD_FILE="${ULTIMATE_REPORT_EXCEL/.csv/_dashboard.csv}"
FINAL_TOP_REPORT=$(to_share_path "./${PROJECT_PREFIX}_top_dreamteam_report.csv")
FINAL_TOP_FASTA=$(to_share_path "./${PROJECT_PREFIX}_top_dreamteam_for_synthesis.fasta")
FINAL_WORD_REPORT=$(to_share_path "./${PROJECT_PREFIX}_Humanization_Report.docx")


# =========================================================================================
# 🚀 5. 主程序流水线封装 (The Master Execution Engine)
# =========================================================================================
run_pipeline_main() {
    local GLOBAL_START_TS=$(date +%s)
    source /share/software/miniforge3/etc/profile.d/conda.sh

    echo -e "\n${BLUE}========================================================================================${NC}"
    echo -e "${GREEN} 🚀 工业级流水线全链路 [ ${PROJECT_PREFIX} ] 启动自检与全军出击...${NC}"
    echo -e "${BLUE}========================================================================================${NC}\n"

    # ==========================================================================
    # [STAGE 1] 全景探索与 AF3 物理初筛
    # ==========================================================================
    log_header "STAGE 1: 全景探索与 AF3 物理初筛"
    conda activate "$ENV_ANTIBODY"

    if ! skip_if_done "${S1_COMBINATIONS_CSV}" "Step 1.1: 生成全景探索 JSON"; then
        # 📌 01 脚本参数解说:
        # --run_type single : 生成单点饱合突变阵列 (K=1)，用于测定每一个独立位点突变的物理能量变化，奠定基石。
        run_step "Step 1.1: 启动 01 脚本生成 AF3 JSON 序列库" \
            "python ${SCRIPT_DIR}/01_generate_combinations.py \"$INPUT_FILE\" --run_type k_point_explore --max_k 1" 3
    fi

    if ! skip_if_done "${S1_AF3_INPUT_DIR}/.done_1_2_msa_hijack" "Step 1.2: 双基线先遣与 MSA 资产窃取"; then
        mkdir -p "$S1_AF3_RESULT_DIR"
        
        # 提取双基线进行独立 MSA 搜库，防止后续 Indel 张量报错
        local S1_HUM_JSON=$(ls "${S1_AF3_INPUT_DIR}"/*_VH_Humanized_Original_VL_Humanized_Original.json 2>/dev/null | head -n 1 || true)
        local S1_MUR_JSON=$(ls "${S1_AF3_INPUT_DIR}"/*_Parental_Murine.json 2>/dev/null | head -n 1 || true)
        
        local HUM_DATA_JSON=""
        local MUR_DATA_JSON=""

        # 🚀 触发人源化基线 CPU 搜库
        if [ -n "$S1_HUM_JSON" ]; then
            local HUM_NAME="$(basename "$S1_HUM_JSON" .json)"
            HUM_DATA_JSON="${S1_AF3_RESULT_DIR}/${HUM_NAME}/${HUM_NAME}_data.json"
            if [ ! -f "$HUM_DATA_JSON" ]; then
                log_info "🚨 [先遣部队] 发射【人源化基线】至 CPU 提取特征 (MSA)..."
                local PREPROCESS_OPTS=("--job-name=AF3MSA_HUM" "--partition=${CPU_PARTITION}" "--cpus-per-task=16")
                sbatch --parsable "${PREPROCESS_OPTS[@]}" "$SBATCH_SCRIPT" "preprocess" "$S1_HUM_JSON" "$S1_AF3_RESULT_DIR"
            fi
        fi

        # 🚀 触发鼠源基线 CPU 搜库
        if [ -n "$S1_MUR_JSON" ]; then
            local MUR_NAME="$(basename "$S1_MUR_JSON" .json)"
            MUR_DATA_JSON="${S1_AF3_RESULT_DIR}/${MUR_NAME}/${MUR_NAME}_data.json"
            if [ ! -f "$MUR_DATA_JSON" ]; then
                log_info "🚨 [先遣部队] 发射【鼠源野生型】至 CPU 同步提取特征 (MSA)..."
                local PREPROCESS_OPTS=("--job-name=AF3MSA_MUR" "--partition=${CPU_PARTITION}" "--cpus-per-task=16")
                sbatch --parsable "${PREPROCESS_OPTS[@]}" "$SBATCH_SCRIPT" "preprocess" "$S1_MUR_JSON" "$S1_AF3_RESULT_DIR"
            fi
        fi

        log_info "         [监控] 绝对物理阻塞：死等【双基线特征】构建..."
        local MAX_RETRIES=120
        local LOOP_COUNT=0
        while true; do
            local all_done=true
            if [ -n "$HUM_DATA_JSON" ] && [ ! -f "$HUM_DATA_JSON" ]; then all_done=false; fi
            if [ -n "$MUR_DATA_JSON" ] && [ ! -f "$MUR_DATA_JSON" ]; then all_done=false; fi

            if $all_done; then break; fi

            sleep 30
            LOOP_COUNT=$((LOOP_COUNT + 1))
            if [ $LOOP_COUNT -ge $MAX_RETRIES ]; then log_error "等待双基线特征构建超时！"; fi
        done
        log_info "         [✅] 所有基线特征完美落盘！启动裂变引擎..."
        
        # 📌 08b 脚本解说: 读取人源化基线的 MSA 特征文件，在内存中完成数千个变体序列的篡改并写入，实现 0 秒搜库。
        if [ -n "$S1_HUM_JSON" ] && [ -f "$HUM_DATA_JSON" ]; then
            run_step "Step 1.2.1: 激活 08b 批量特征伪造引擎" \
                "python ${SCRIPT_DIR}/08b_batch_msa_hijacker.py \"$S1_HUM_JSON\" \"$HUM_DATA_JSON\" \"$S1_AF3_INPUT_DIR\" \"$S1_AF3_RESULT_DIR\"" 3
        else
            log_warn "未找到 Humanized_Original 基线，无法实施离线特征窃取，将退化为常规并发调度。"
        fi
        touch "${S1_AF3_INPUT_DIR}/.done_1_2_msa_hijack"
    fi

    if ! skip_if_done "${S1_AF3_RESULT_DIR}/.done_1_3_af3" "Step 1.3: AF3 阵列预测"; then
        # 📌 09 脚本解说: 自动识别已篡改的 _data.json 目录，撕掉 CPU 标签，将海量任务直塞 GPU 快车道。
        run_step "Step 1.3: 呼叫 09 调度中枢，将 S1 JSON 阵列全量投递至 GPU" \
            "bash ${SCRIPT_DIR}/09_submit_af3_cluster.sh \"$S1_AF3_INPUT_DIR\"" 5
            
        wait_af3_jobs "$S1_AF3_INPUT_DIR" "Stage 1 AF3 渲染"
        touch "${S1_AF3_RESULT_DIR}/.done_1_3_af3"
    fi

    if ! skip_if_done "$S1_FINAL_REPORT_CSV" "Step 1.4: 结构解析与特征榨取"; then
        mkdir -p "$S1_FINAL_PDB_DIR"
        
        # 📌 10 脚本解说: 提取 _model.cif 为 PDB 格式，并顺手牵羊提取极其昂贵的 _summary_confidences.json。
        run_step "Step 1.4.1: 解析 AlphaFold3 结果 (CIF 转 PDB, JSON 提取)" \
            "python ${SCRIPT_DIR}/10_process_af3_results.py -i \"$S1_AF3_RESULT_DIR\" -o \"$S1_FINAL_PDB_DIR\"" 3
            
        # 📌 03 脚本解说: 计算 RMSD，提取 ipTM/pTM。--threads 64 利用 HPC 多核高并发。
        run_step "Step 1.4.2: 提取 Stage 1 真实物理特征 (RMSD, DockQ, ipTM)" \
            "python ${SCRIPT_DIR}/03_analyze_af3_structures.py \"$S1_FINAL_PDB_DIR\" --csv \"$S1_COMBINATIONS_CSV\" --report \"$S1_REPORT_TXT\" --output \"$S1_FINAL_REPORT_CSV\" --threads 64" 3
    fi

    # ==========================================================================
    # [STAGE 2] 高阶组合理化拦截 (帕累托破晓版)
    # ==========================================================================
    log_header "STAGE 2: 帕累托高阶重组 (MBE 多体推演)"
    conda activate "$ENV_ANTIBODY"

    if ! skip_if_done "${S2_COMBINATIONS_CSV}" "Step 2.1: 纯物理 MBE 帕累托重组"; then
        mkdir -p "$S2_AF3_INPUT_DIR"
        local MUT_TXT_PATH="../../Mutation/${PROJECT_PREFIX}_mutation_sites.txt"
        local PRUNE_ARG=""
        if [ -f "$MUT_TXT_PATH" ]; then PRUNE_ARG="--mandatory_txt \"${MUT_TXT_PATH}\""; fi

        # 📌 06 脚本核心参数解说 (算法命脉):
        # --max_vh 7 : 限制重链自身最高允许出现 7 个同时突变，防免疫原性断崖式崩溃。
        # --max_vl 6 : 限制轻链自身最高允许出现 6 个同时突变。
        # --min_muts 2 --max_muts 12 : 全局(VH+VL)回复突变的组合区间，探索 K=2 到 K=12 的广袤空间。
        # --max_clinical_candidates 15000 : S2 的总配额池，由高斯分布动态分割给每个 K 阶。
        # --min_af3_score 0.10 : Stage 1 的极端底层红线，小于 0.1 的物理死数据直接剔除。
        run_step "Step 2.1: 启动 06 脚本 MBE 物理重组引擎" \
            "python ${SCRIPT_DIR}/06_pareto_recombination.py \"$S1_FINAL_REPORT_CSV\" --out_csv \"$S2_COMBINATIONS_CSV\" --out_json_dir \"$S2_AF3_INPUT_DIR\" --max_vh 11 --max_vl 1 --max_clinical_candidates 150000 --min_muts 3 --max_muts 11 --min_af3_score 0.10 --gaussian_sigma 2 --threads 64 ${PRUNE_ARG}" 5
    fi

    if ! skip_if_done "${S2_AF3_INPUT_DIR}/.done_2_2_msa_hijack" "Step 2.2: 跨阶段目录穿透与特征窃取"; then
        mkdir -p "$S2_AF3_RESULT_DIR" "$S2_FINAL_PDB_DIR"
        
        # 📌 硬链接穿透解说: 白嫖 S1 结构缓存，0 秒完成复用文件的落盘。
        log_info "Step 2.2.1: 启用跨阶段浅层穿透，白嫖 S1 终端结构..."
        cp -ul "${S1_FINAL_PDB_DIR}"/*.pdb "${S2_FINAL_PDB_DIR}"/ 2>/dev/null || true
        cp -ul "${S1_FINAL_PDB_DIR}"/*_summary_confidences.json "${S2_FINAL_PDB_DIR}"/ 2>/dev/null || true
        
        # 💎 深度物理防爆: S1 的结果目录直接克隆到 S2，防止 09 脚本重新将基线提交到 CPU。
        log_info "Step 2.2.2: 实施底层结果目录深度穿透 (硬链接 S1 基线)..."
        for s1_dir in "${S1_AF3_RESULT_DIR}"/*/; do
            if [ -d "$s1_dir" ]; then
                local base_name=$(basename "$s1_dir")
                if [ -f "${S2_AF3_INPUT_DIR}/${base_name}.json" ] && [ ! -d "${S2_AF3_RESULT_DIR}/${base_name}" ]; then
                    cp -al "$s1_dir" "${S2_AF3_RESULT_DIR}/" 2>/dev/null || true
                fi
            fi
        done
        log_info "        -> 缓存硬链接克隆完毕！S2 鼠源/人源双基线对照防线已建立！"

        # 白嫖 S1 的人源化基线 MSA，铺满 S2 生成的数千变体
        local S1_HUM_JSON=$(ls "${S1_AF3_INPUT_DIR}"/*_VH_Humanized_Original_VL_Humanized_Original.json 2>/dev/null | head -n 1 || true)
        if [ -n "$S1_HUM_JSON" ]; then
            local HUM_NAME="$(basename "$S1_HUM_JSON" .json)"
            local HUM_DATA_JSON="${S1_AF3_RESULT_DIR}/${HUM_NAME}/${HUM_NAME}_data.json"
            
            if [ -f "$HUM_DATA_JSON" ]; then
                run_step "Step 2.2.3: 激活 08b 引擎，伪造 S2 高阶变体特征" \
                    "python ${SCRIPT_DIR}/08b_batch_msa_hijacker.py \"$S1_HUM_JSON\" \"$HUM_DATA_JSON\" \"$S2_AF3_INPUT_DIR\" \"$S2_AF3_RESULT_DIR\"" 3
            fi
        fi
        touch "${S2_AF3_INPUT_DIR}/.done_2_2_msa_hijack"
    fi

    if ! skip_if_done "${S2_AF3_RESULT_DIR}/.done_2_3_af3" "Step 2.3: AF3 高阶阵列预测"; then
        run_step "Step 2.3: 呼叫 09 调度中枢，将 S2 阵列投递至 GPU" \
            "bash ${SCRIPT_DIR}/09_submit_af3_cluster.sh \"$S2_AF3_INPUT_DIR\"" 5
            
        wait_af3_jobs "$S2_AF3_INPUT_DIR" "Stage 2 AF3 渲染"
        touch "${S2_AF3_RESULT_DIR}/.done_2_3_af3"
    fi

    if ! skip_if_done "$S2_FINAL_REPORT_CSV" "Step 2.4: Stage 2 结构解析终表"; then
        run_step "Step 2.4.1: 解析 AlphaFold3 S2 结果" \
            "python ${SCRIPT_DIR}/10_process_af3_results.py -i \"$S2_AF3_RESULT_DIR\" -o \"$S2_FINAL_PDB_DIR\"" 3
            
        run_step "Step 2.4.2: 提取 Stage 2 纯物理对撞特征" \
            "python ${SCRIPT_DIR}/03_analyze_af3_structures.py \"$S2_FINAL_PDB_DIR\" --csv \"$S2_COMBINATIONS_CSV\" --report \"$S1_REPORT_TXT\" --output \"$S2_FINAL_REPORT_CSV\" --threads 64" 3
    fi

    # ==========================================================================
    # [STAGE 3] AlphaFold3 异步并发全链路 (终极选拔)
    # ==========================================================================
    log_header "STAGE 3: 终极选拔与 AF3 高精度渲染"
    conda activate "$ENV_ANTIBODY"

    if ! skip_if_done "${S3_STAGE3_CSV}" "Step 3.1: 精英抽样选拔"; then
        # 📌 08 脚本参数解说: 
        # --top_n 300 : 从 S2 的几千分子中，精确抽样出 300 个核心精英分子，这是最终湿实验候选者的人才库。
        # --gaussian_sigma 1.5 : 设定高斯抽样方差，保证高突变和低突变组合均有覆盖，不陷入狭隘局部最优。
        run_step "Step 3.1: 执行 08 脚本提取 Top 精英水池名单" \
            "python ${SCRIPT_DIR}/08_elite_selector.py \"$S2_FINAL_REPORT_CSV\" --top_n 1000 --gaussian_sigma 2 --out_csv \"$S3_STAGE3_CSV\" --out_fasta_dir \"$S3_AF3_FASTA_DIR\" --out_json_dir \"$S3_AF3_INPUT_DIR\" --min_af3_score 0.10" 3
    fi

    if ! skip_if_done "${S3_AF3_INPUT_DIR}/.done_3_2_msa_hijack" "Step 3.2: 智能穿透与战略评估"; then
        mkdir -p "$S3_AF3_RESULT_DIR" "$S3_FINAL_PDB_DIR"
        
        log_info "Step 3.2.1: ⚔️ 战略裁决：评估 S3 阶段 MSA 提取模式 (当前配置: ${S3_MSA_STRATEGY})..."
        
        # 💎 V17.6 穿透逻辑: 根据 fresh/shared 策略严密控制硬链接复制范围。
        if [ "${S3_MSA_STRATEGY}" == "shared" ]; then
            log_info "-> 激活【共享劫持模式】: 全盘穿透，白嫖 S2 历史结构与特征，实现 0 秒出结果..."
            
            cp -ul "${S2_FINAL_PDB_DIR}"/*.pdb "${S3_FINAL_PDB_DIR}"/ 2>/dev/null || true
            cp -ul "${S2_FINAL_PDB_DIR}"/*_summary_confidences.json "${S3_FINAL_PDB_DIR}"/ 2>/dev/null || true

            # 全量硬链接：只要 S1/S2 存在的目录，全部给 S3 穿透过去，09 脚本全量跳过
            for hist_dir in "${S1_AF3_RESULT_DIR}"/*/ "${S2_AF3_RESULT_DIR}"/*/; do
                if [ -d "$hist_dir" ]; then
                    local base_name=$(basename "$hist_dir")
                    if [ -f "${S3_AF3_INPUT_DIR}/${base_name}.json" ] && [ ! -d "${S3_AF3_RESULT_DIR}/${base_name}" ]; then
                        cp -al "$hist_dir" "${S3_AF3_RESULT_DIR}/" 2>/dev/null || true
                    fi
                fi
            done
        else
            log_info "-> 激活【独立重搜模式 (fresh)】: 彻底隔离变体历史特征，强制打回 CPU 从头测算！"
            log_info "   (注：系统将仅穿透保护双基线，防止基线重复排队消耗算力)"
            
            # 部分硬链接：只允许 Humanized 和 Murine 两个基线跨界
            for base_key in "Humanized_Original_VL_Humanized_Original" "Parental_Murine"; do
                local s1_base_dir=$(ls -d "${S1_AF3_RESULT_DIR}"/*${base_key}*/ 2>/dev/null | head -n 1 || true)
                if [ -n "$s1_base_dir" ] && [ -d "$s1_base_dir" ]; then
                    local b_name=$(basename "$s1_base_dir")
                    if [ -f "${S3_AF3_INPUT_DIR}/${b_name}.json" ] && [ ! -d "${S3_AF3_RESULT_DIR}/${b_name}" ]; then
                        cp -al "$s1_base_dir" "${S3_AF3_RESULT_DIR}/" 2>/dev/null || true
                    fi
                fi
            done
        fi
        
        touch "${S3_AF3_INPUT_DIR}/.done_3_2_msa_hijack"
    fi

    if ! skip_if_done "${S3_AF3_RESULT_DIR}/.done_3_3_af3" "Step 3.3: AF3 终极渲染决战"; then
        run_step "Step 3.3: 🚀 呼叫 09 调度中枢启动 S3 决战" \
            "bash ${SCRIPT_DIR}/09_submit_af3_cluster.sh \"$S3_AF3_INPUT_DIR\"" 5

        wait_af3_jobs "$S3_AF3_INPUT_DIR" "Stage 3 终极决战"
        touch "${S3_AF3_RESULT_DIR}/.done_3_3_af3"
    fi

    if ! skip_if_done "$S3_FINAL_REPORT_CSV" "Step 3.4: 终极物理解析"; then
        run_step "Step 3.4.1: 解析 AlphaFold3 S3 终版产物" \
            "python ${SCRIPT_DIR}/10_process_af3_results.py -i \"$S3_AF3_RESULT_DIR\" -o \"$S3_FINAL_PDB_DIR\"" 3
            
        # 📌 11 脚本解说: 双轨审计，强制把 .pdb 与 .json 重命名为 9 位数编号，便于 Excel 操作。
        run_step "Step 3.4.2: 双轨规范化对齐审计" \
            "python ${SCRIPT_DIR}/11_rename_af3_pdb.py --csv_file \"$S3_STAGE3_CSV\" --pdb_dir \"$S3_FINAL_PDB_DIR\"" 3
            
        # 📌 12 脚本解说: AF3 专用分析，提取 CA 原子的 pLDDT 和 JSON 里的 pTM/ipTM。
        run_step "Step 3.4.3: 满血物理与置信度特征提取" \
            "python ${SCRIPT_DIR}/12_analyze_af3_structs.py \"$S3_FINAL_PDB_DIR\" --csv \"$S3_STAGE3_CSV\" --report \"$S1_REPORT_TXT\" --output \"$S3_FINAL_REPORT_CSV\" --threads 64" 3
    fi

    # ==========================================================================
    # [STAGE 4] 三轨临床安全性测定
    # ==========================================================================
    log_header "STAGE 4: 多维免疫原性与成药性评估"

    if ! skip_if_done "$S4_PROGEN_CSV" "Step 4.1: ProGen2 语言模型评估"; then
        # 📌 14 脚本解说: 基于大语言模型打分，Perplexity(困惑度) 越小，说明越符合天然抗体序列概率。
        conda activate "$ENV_PROGEN"
        run_step "Step 4.1: [语言模型] 提取 ProGen2 零样本天然度打分" \
            "python ${SCRIPT_DIR}/14_stage4a_progen2.py \"$S3_AF3_FASTA_DIR\" --out_csv \"$S4_PROGEN_CSV\"" 5
    fi

    if ! skip_if_done "$S4_ADA_CSV" "Step 4.2: NetMHCIIpan 免疫结合预测"; then
        # 📌 15 脚本解说: 工业级 Map-Reduce 架构计算 HLA Ⅱ 型分子亲和力，免疫原性红线评估。
        conda activate "$ENV_ADA"
        run_step "Step 4.2: [免疫组学] HLA-II 结合风险筛查" \
            "python ${SCRIPT_DIR}/15_stage4b_netmhciipan.py \"$S3_AF3_FASTA_DIR\" --out_csv \"$S4_ADA_CSV\"" 5
    fi

    if ! skip_if_done "$S4_BIOPHI_CSV" "Step 4.3: BioPhi OASIS 人源化评级"; then
        # 📌 OASIS 解说: 9-mer 肽段搜索人源生殖系数据库，给出人源化打分指数。
        conda activate "$ENV_BIOPHI"
        run_step "Step 4.3: [人源化评估] OASIS 9-mers 分析" \
            "cat \"$S3_AF3_FASTA_DIR\"/*.fasta > \"$S3_AF3_MERGED_FASTA\" && biophi oasis \"$S3_AF3_MERGED_FASTA\" --oasis-db \"$OASIS_DB\" --output \"$S4_BIOPHI_XLSX\" --summary" 5

        conda activate "$ENV_ANTIBODY"
        run_step "Step 4.3.1: BioPhi 数据兼容转换" \
            "python -c \"import pandas as pd, sys; df=pd.read_excel('$S4_BIOPHI_XLSX', sheet_name=0); df.to_csv('$S4_BIOPHI_CSV', index=False, encoding='utf-8-sig')\"" 3
    fi

    # ==========================================================================
    # [FINAL] 终极大一统合并与交付报告生成
    # ==========================================================================
    log_header "STAGE 5: 全景数据缝合与发牌"
    conda activate "$ENV_ANTIBODY"

    if ! skip_if_done "$ULTIMATE_REPORT_EXCEL" "Step F.1: 全景宽表缝合"; then
        # 📌 16 脚本解说: 横向连接所有子模块的 CSV 输出，生成包含几十列多维特征的极简决策盘。
        run_step "Step F.1: 启动 16 脚本：多维度数据张量融合" \
            "python ${SCRIPT_DIR}/16_ultimate_report_compiler.py --base \"$S3_STAGE3_CSV\" --struct \"$S3_FINAL_REPORT_CSV\" --progen \"$S4_PROGEN_CSV\" --ada \"$S4_ADA_CSV\" --biophi \"$S4_BIOPHI_CSV\" -o \"$ULTIMATE_REPORT_EXCEL\"" 3
    fi

    if ! skip_if_done "$FINAL_TOP_REPORT" "Step F.2: CRO 梦之队名单决断"; then
        # 📌 17 脚本参数解说:
        # --top_k 20 : 给客户最终合成的抗体配额数 (默认 20 个)。
        # --sweet_spot_k -1 : 自动测算并向心聚拢，寻找综合性最好的突变阶层。
        run_step "Step F.2: 运行 17 脚本：挑选 Top 20 湿实验名单 (高斯瀑布流提取)" \
            "python ${SCRIPT_DIR}/17_final_candidates_selector.py \"$DASHBOARD_FILE\" --out_csv \"$FINAL_TOP_REPORT\" --out_fasta \"$FINAL_TOP_FASTA\" --top_k 1000 --sweet_spot_k -1 --gaussian_sigma 1.5" 3
    fi

    if ! skip_if_done "$FINAL_WORD_REPORT" "Step F.3: Word 结案报告渲染"; then
        # 📌 18 脚本解说: 将 CSV 转换为可读性极强的 Word 文档，利用 IMGT_DB 数据库标注突变位点起源。
        run_step "Step F.3: 生成 IMGT溯源 + 极致排版 的 Word 汇报书" \
            "python ${SCRIPT_DIR}/18_generate_word_report.py --csv_file \"$FINAL_TOP_REPORT\" --report_txt \"$S1_REPORT_TXT\" --imgt_dir \"$IMGT_DB_DIR\" --output_docx \"$FINAL_WORD_REPORT\"" 3
    fi

    # -------------------------------------------------------------------------
    # 🏁 终极决断与耗时清算
    # -------------------------------------------------------------------------
    local GLOBAL_END_TS=$(date +%s)
    local TOTAL_SECS=$((GLOBAL_END_TS - GLOBAL_START_TS))
    
    echo -e "\n${GREEN}🎉========================================================================================🎉${NC}"
    echo -e "${GREEN} 🏆 项目 [ ${PROJECT_PREFIX} ] V17.7 工业级防弹流水线 (AlphaFold3 终极审计版) 成功贯通！${NC}"
    echo -e "${GREEN} ⏱️ 全链路运行总耗时: $(format_time "$TOTAL_SECS")${NC}"
    echo -e "${GREEN} 📂 核心交付成果 (路径均在当前工程根目录下):${NC}"
    echo -e "    1. 📊 [决策汇总]: ${DASHBOARD_FILE}"
    echo -e "    2. 🧪 [CRO 合成]: ${FINAL_TOP_FASTA}"
    echo -e "    3. 📄 [演示文档]: ${FINAL_WORD_REPORT}"
    echo -e "${GREEN} 📝 本次任务执行的全景审计日志已永久归档: ${LOG_FILE}${NC}"
    echo -e "${GREEN}🎉========================================================================================🎉${NC}\n"
}

# =========================================================================================
# 💎 终极净化管道：接管标准输出与错误，清洗颜色符号后双轨分发至终端与日志！
# =========================================================================================
run_pipeline_main "$@" 2>&1 | awk -v log_file="$LOG_FILE" '{
    # 1. 实时原样输出到屏幕 (带颜色)
    print $0 > "/dev/stderr"
    
    # 2. 剥离所有 ANSI 颜色控制符，写入纯净日志
    gsub(/\033\[[0-9;]*[a-zA-Z]/, "")
    
    # 3. 追加到干净的日志文件中，并强制刷新缓冲区防止丢失
    print $0 >> log_file
    fflush(log_file)
}'