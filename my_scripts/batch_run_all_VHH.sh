#!/bin/bash
# ====================================================================================================
# 🧬 项目名称: 抗体人源化 - 多靶点/多母本 "Drop-Folder" 自动化批处理总控引擎
# 📜 脚本名称: batch_run_all.sh (全链路一键分发适配版)
# 🚀 脚本版本: V15.1 (The Industrial Dispatcher - 智能续传与隔离增强版)
#
# 【📖 使用帮助】
#   1. 环境准备: 在脚本同级目录下创建 `Targets` 文件夹。
#   2. 任务投递: 将待处理的序列比对文件 (如 TargetA.txt, CD19_VHH.txt) 放入 `Targets/`。
#   3. 一键启动: 执行 `bash batch_run_all.sh`
#
# 【🛠️ 核心参数说明】
#   - TARGETS_DIR: 存放输入 .txt 文件的热目录。
#   - PIPELINE_ENGINE: 底层主控程序的路径 (支持 .sh 脚本或 .bin 二进制文件)。
#
# 【🌟 V15.1 核心逻辑升级】
#   1. 智能增量跳过: 探测目标目录下的 Word 报告，存在则自动判定为“已交付”，跳过该靶点。
#   2. 封闭式沙盒: 采用子 Shell 结构执行，主脚本不进入子文件夹，彻底根治路径管理混乱。
#   3. 完美复现审计: 日志记录完整的 cd 指令与执行命令，支持随时手动接管调试。
# ====================================================================================================

# 开启极严苛模式：遇到未定义变量(-u)或命令失败(-e)立即退出，管道错误阻断(-o pipefail)
set -euo pipefail

# 忽略底层某些 Python 库的未来警告，保持终端清洁
export PYTHONWARNINGS="ignore::FutureWarning"

# -----------------------------------------------------------------------------------------
# 🎨 0. 终端 UI 颜色与美化配置
# -----------------------------------------------------------------------------------------
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BLUE='\033[1;34m'
PURPLE='\033[0;35m'
NC='\033[0m'

log_info() { echo -e "${CYAN}[$(date +'%Y-%m-%d %H:%M:%S')] INFO: $1${NC}"; }
log_success() { echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')] SUCCESS: $1${NC}"; }
log_warn() { echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] WARN: $1${NC}"; }
log_error() { echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] ERROR: $1${NC}"; }

# -----------------------------------------------------------------------------------------
# 📖 1. 大师级帮助菜单
# -----------------------------------------------------------------------------------------
print_usage() {
    echo -e "${BLUE}┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓${NC}"
    echo -e "${BLUE}┃${NC} ${GREEN}🧬 Antibody Humanization Batch Dispatcher (V15.1 批量分发版) ${NC}                         ${BLUE}┃${NC}"
    echo -e "${BLUE}┣━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┫${NC}"
    echo -e "${BLUE}┃${NC} 此脚本用于监控 Targets 目录下的 txt 文件，并为每个文件启动独立的沙盒工作空间。          ${BLUE}┃${NC}"
    echo -e "${BLUE}┃${NC} 支持断点续传：若发现 Word 报告已生成，则自动跳过，无需手动清理。                      ${BLUE}┃${NC}"
    echo -e "${BLUE}┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛${NC}"
    exit 0
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then print_usage; fi

# -----------------------------------------------------------------------------------------
# 🛠️ 2. 核心路径配置 (强制共享存储路径)
# -----------------------------------------------------------------------------------------
WORKSPACE_DIR="/share/users/zengxin/workspace/humanization/20260328_XR/20261125_VHH"
TARGETS_DIR="${WORKSPACE_DIR}/Targets"

# 💎 底层引擎挂载 (脚本会自动探测它是脚本还是二进制)
PIPELINE_ENGINE="${WORKSPACE_DIR}/run_ultimate_pipeline_full_VHH.sh"
# PIPELINE_ENGINE="/share/users/zengxin/data/AI_tools/scripts/biophi/20260506_biophi_V3_5/run_ultimate_pipeline_full.bin"

echo -e "\n${BLUE}=========================================================================================${NC}"
echo -e "${GREEN} 🚀 启动批量分发总控引擎 (The Master Dispatcher V15.1)${NC}"
echo -e "${BLUE}=========================================================================================${NC}"
log_info "📁 工作主根目录: ${WORKSPACE_DIR}"
log_info "📁 靶点热目录: ${TARGETS_DIR}"
log_info "⚙️  挂载计算引擎: ${PIPELINE_ENGINE}"

# 致命错误检查：底层引擎文件是否存在
if [ ! -f "$PIPELINE_ENGINE" ]; then
    log_error "未找到底层主控管线文件 -> $PIPELINE_ENGINE"
    exit 1
fi

# 检查热目录是否存在，不存在则引导创建
if [ ! -d "$TARGETS_DIR" ]; then
    log_warn "热目录 $TARGETS_DIR 不存在，已为您自动创建。请放入 .txt 文件后重新运行。"
    mkdir -p "$TARGETS_DIR"
    exit 0
fi

# 开启空匹配保护，探测待处理文件
shopt -s nullglob
TXT_FILES=("$TARGETS_DIR"/*.txt)
shopt -u nullglob

if [ ${#TXT_FILES[@]} -eq 0 ]; then
    log_warn "Targets 目录中未找到任何待处理的 .txt 文件，引擎进入休眠。"
    exit 0
fi

# -----------------------------------------------------------------------------------------
# ⏱️ 3. 批量任务全局生命周期管理
# -----------------------------------------------------------------------------------------
GLOBAL_START_TS=$(date +%s)
TOTAL_TARGETS=${#TXT_FILES[@]}
CURRENT_INDEX=0
SUCCESS_COUNT=0
FAIL_COUNT=0
SKIP_COUNT=0

log_info "🎯 发现 ${TOTAL_TARGETS} 个靶点家族，即将启动沙盒分发流程..."

for txt_file in "${TXT_FILES[@]}"; do
    CURRENT_INDEX=$((CURRENT_INDEX + 1))
    
    # 提取前缀作为项目 ID (例如 TargetA.txt -> TargetA)
    filename=$(basename "$txt_file")
    PREFIX="${filename%.*}"
    
    echo -e "\n${PURPLE}>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>${NC}"
    echo -e "${GREEN}▶ [进度: ${CURRENT_INDEX}/${TOTAL_TARGETS}] 处理靶点家族: [ ${PREFIX} ]${NC}"
    echo -e "${PURPLE}>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>${NC}"
    
    # 3.1 创建并确认沙盒结界
    TARGET_WORKSPACE="${TARGETS_DIR}/${PREFIX}"
    mkdir -p "$TARGET_WORKSPACE"
    
    # 💎 核心升级：智能断点续传检查 (探测 Word 报告)
    # 报告文件名遵循 V15.1 规范: ${PROJECT_PREFIX}_antibody_humanization_report.docx
    EXPECTED_REPORT="${TARGET_WORKSPACE}/${PREFIX}_antibody_humanization_report.docx"
    
    if [ -s "$EXPECTED_REPORT" ]; then
        log_success "⏭️  SKIP: 探测到已完成的报告 -> $(basename "$EXPECTED_REPORT")"
        log_info "该靶点任务已在先前运行中圆满完成，跳过本次计算。"
        SKIP_COUNT=$((SKIP_COUNT + 1))
        continue
    fi

    TARGET_START_TS=$(date +%s)
    
    # 3.2 注入输入文件
    # 将外部 txt 拷贝为沙盒内的 input.txt
    cp "$txt_file" "${TARGET_WORKSPACE}/input.txt"
    log_info "沙盒构建成功: ${TARGET_WORKSPACE}"
    log_info "原始序列注入: ${filename} -> input.txt"
    
    # 3.3 权限与引擎指令适配
    # 判断是执行 bash 脚本还是直接运行二进制 .bin
    EXEC_CMD=""
    if [[ "$PIPELINE_ENGINE" == *.bin ]]; then
        EXEC_CMD="./$(basename "$PIPELINE_ENGINE")"
        # 自动建立一个软连接，方便在沙盒内调用二进制
        ln -sf "$PIPELINE_ENGINE" "${TARGET_WORKSPACE}/$(basename "$PIPELINE_ENGINE")"
    else
        EXEC_CMD="bash $PIPELINE_ENGINE"
    fi

    # 3.4 点火启动 (子 Shell 隔离执行)
    log_info "正在向底层管线移交控制权..."
    echo -e "${CYAN}-----------------------------------------------------------------------------------------${NC}"
    
    # 💡 调试审计块：记录如何复现该靶点的命令
    echo -e "${YELLOW}🔍 [Debug 复现指令]${NC}"
    echo -e "   cd ${TARGET_WORKSPACE} && ${EXEC_CMD} \"input.txt\" \"${PREFIX}\""
    echo -e "${CYAN}-----------------------------------------------------------------------------------------${NC}"

    set +e # 临时放宽报错，允许总控捕获子脚本错误
    (
        cd "$TARGET_WORKSPACE"
        # 这里的 ${EXEC_CMD} 包含完整的 bash 命令或二进制路径
        ${EXEC_CMD} "input.txt" "${PREFIX}"
    )
    PIPELINE_EXIT_CODE=$?
    set -e # 恢复严格报错
    
    echo -e "${CYAN}-----------------------------------------------------------------------------------------${NC}"
    
    TARGET_END_TS=$(date +%s)
    TARGET_DURATION=$((TARGET_END_TS - TARGET_START_TS))
    FORMATTED_TARGET_TIME=$(printf '%02dh:%02dm:%02ds\n' $((TARGET_DURATION/3600)) $((TARGET_DURATION%3600/60)) $((TARGET_DURATION%60)))
    
    # 3.5 处理结果评估
    if [ $PIPELINE_EXIT_CODE -eq 0 ]; then
        log_success "靶点 [ ${PREFIX} ] 处理圆满完成！(耗时: ${FORMATTED_TARGET_TIME})"
        SUCCESS_COUNT=$((SUCCESS_COUNT + 1))
    else
        log_error "靶点 [ ${PREFIX} ] 遭遇致命故障 (Exit Code: ${PIPELINE_EXIT_CODE})。(耗时: ${FORMATTED_TARGET_TIME})"
        log_warn "故障已隔离。请检查沙盒日志: ${TARGET_WORKSPACE}/${PREFIX}_logs/"
        FAIL_COUNT=$((FAIL_COUNT + 1))
    fi
    
    # 3.6 集群冷却缓冲 (让 Slurm 释放 I/O 句柄)
    if [ "$CURRENT_INDEX" -lt "$TOTAL_TARGETS" ]; then
        log_info "系统冷却 15 秒，准备启动下一个任务..."
        sleep 15
    fi
done

# -----------------------------------------------------------------------------------------
# 📊 4. 全局处理报告 (The Grand Finale)
# -----------------------------------------------------------------------------------------
GLOBAL_END_TS=$(date +%s)
GLOBAL_DURATION=$((GLOBAL_END_TS - GLOBAL_START_TS))
FORMATTED_GLOBAL_TIME=$(printf '%02dh:%02dm:%02ds\n' $((GLOBAL_DURATION/3600)) $((GLOBAL_DURATION%3600/60)) $((GLOBAL_DURATION%60)))

echo -e "\n${BLUE}=========================================================================================${NC}"
echo -e "${GREEN} 🎉 批量分发总控引擎 - 全局处理总结 (V15.1 Industrial)${NC}"
echo -e "${BLUE}=========================================================================================${NC}"
echo -e " 📅 完成时间   : $(date +'%Y-%m-%d %H:%M:%S')"
echo -e " ⏱️  全局总耗时 : ${YELLOW}${FORMATTED_GLOBAL_TIME}${NC}"
echo -e " 🎯 任务总数   : ${TOTAL_TARGETS}"
echo -e " ✅ 成功交付   : ${GREEN}${SUCCESS_COUNT}${NC} 个"
echo -e " ⏭️  智能跳过   : ${CYAN}${SKIP_COUNT}${NC} 个"
if [ $FAIL_COUNT -gt 0 ]; then
    echo -e " ❌ 故障熔断   : ${RED}${FAIL_COUNT}${NC} 个 (请回溯沙盒日志)"
else
    echo -e " ❌ 故障熔断   : 0 个 (全流程完美执行)"
fi
echo -e "${BLUE}=========================================================================================${NC}\n"
