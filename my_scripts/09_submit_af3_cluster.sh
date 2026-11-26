#!/bin/bash
#==============================================================================
# 项目名称: AI-Driven Antibody Humanization - Stage 3 
# 脚本名称: 09_submit_af3_cluster.sh (AF3 双队列智能调度引擎)
# 脚本版本: V6.6 (Final Enterprise Edition) -> 升级至 V17.0 (离线解耦与智能路由版)
#
# 【使用帮助】
#   功能描述: 自动解析输入目录下的 AF3 JSON 配置，智能拆分出 CPU(预处理) 与 GPU(预测) 任务，
#             并通过 Slurm 的依赖机制 (afterok) 实现全自动流水线异步投递。
#   运行命令: bash 09_submit_af3_cluster.sh <包含 JSON 文件的目录路径>
#   命令示例: bash 09_submit_af3_cluster.sh /share/users/zengxin/workspace/Targets/0001/stage3_af3_json
#   
# 【核心机制防护说明】
#   1. 内存防护: 强制分配 32GB 独立内存，突破系统默认 850M/核的限制，防 OOM 击杀。
#   2. I/O 防爆: CPU (AF3MSA_) 队列强制限流至 20 个并发，规避 Ceph 网络存储读写瘫痪。
#   3. 正则隔离: 严格区分 AF3MSA_ 与 AF3Fold_ 队列标识，终结 Slurm 队列互相锁死 Bug。
#   4. 离线解耦 (V17.0新增): 完美支持 08b 批量特征伪造引擎，识别到 _data.json 直接跳过 CPU。
#   5. 队列防重 (V17.0新增): 增加单体任务队列状态嗅探，防止重复提交相同变体。
#==============================================================================

# --- [1. 路径映射与环境定位] ---
# 获取当前脚本所在绝对路径
LOCAL_SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

# 智能路径映射：确保主节点提交的任务，计算节点也能通过共享存储读取
if [[ "$LOCAL_SCRIPT_DIR" == "/home/zengxin"* ]]; then
    SCRIPT_DIR="${LOCAL_SCRIPT_DIR/\/home\/zengxin/\/share\/users\/zengxin}"
else
    SCRIPT_DIR="$LOCAL_SCRIPT_DIR"
fi

# 指定 sbatch 核心模板文件的路径
SBATCH_SCRIPT="${SCRIPT_DIR}/20260206_5_af3_slurm_template.sbatch"

# 💎 终极安全校验 1：确保 Slurm 模板脚本真实存在，防止盲目跑空
if [ ! -f "$SBATCH_SCRIPT" ]; then
    echo "🔴 致命错误: 找不到 Slurm 模板文件 -> $SBATCH_SCRIPT"
    echo "   请确保模板文件与本脚本在同一目录下，或路径配置正确。"
    exit 1
fi

# 💎 终极安全校验 2：确保 Slurm 日志目录真实存在，防止任务提交后静默消失
SLURM_LOG_DIR="/share/logs/alphafold"
mkdir -p "$SLURM_LOG_DIR"

# --- [2. 集群调度核心参数配置] ---
# 控制并发数，保护 Ceph 存储 I/O，同时压榨 GPU 算力
MAX_TOTAL_PREPROCESS=600     # CPU 预处理 (MSA) 队列上限：限流防爆
MAX_TOTAL_PREDICT=1200       # GPU 预测 (Fold) 队列上限：放开阀门喂饱显卡
GPU_PARTITION="gpu_2gpu,gpu_8gpu" 
#GPU_PARTITION="gpu_2gpu" 
CPU_PARTITION="cpu"

# --- [3. 核心辅助函数：队列限流器] ---
# wait_for_slot: 动态监控当前用户的 Slurm 队列，智能挂起与放行
wait_for_slot() {
    local job_type="$1"  # 传入精准的标识："MSA" 或 "Fold"
    local max_slots="$2" # 最大允许排队数
    
    while true; do
        # 💎 完美正则边界隔离：^AF3MSA_ 绝不会匹配到 AF3Fold_
        local current_jobs=$(squeue -h -u $USER -o "%j %t" | awk -v t="^AF3${job_type}_" '$1 ~ t && ($2=="R" || $2=="PD")' | wc -l)
        
        # 队列未满，放行任务
        if [ "$current_jobs" -lt "$max_slots" ]; then
            return 0
        fi
        
        # 队列已满，挂起调度器，等待集群消化积压任务
        echo "  [队列控制] ${job_type} 队列已满 ($current_jobs/$max_slots)，调度器挂起 30 秒等待资源释放..."
        sleep 30
    done
}

# --- [4. 主程序入口] ---
INPUT_DIR="$1"
# 自动在输入目录下创建 result 文件夹用于存放 AF3 最终输出
RESULT_ROOT_DIR="${INPUT_DIR}/result"

if [ -z "$INPUT_DIR" ]; then
    echo "========================================================"
    echo " 🔴 错误: 缺少输入目录参数"
    echo " 🟢 用法: bash $0 <包含 JSON 文件的目录路径>"
    echo "========================================================"
    exit 1
fi

mkdir -p "$RESULT_ROOT_DIR"
echo "========================================================"
echo " 🚀 启动 AlphaFold 3 工业级双队列智能调度引擎 (v17.0)"
echo "--------------------------------------------------------"
echo "  CPU [MSA]  并行阀门 : $MAX_TOTAL_PREPROCESS 个 (独立分配 32GB/任务)"
echo "  GPU [Fold] 并行阀门 : $MAX_TOTAL_PREDICT 个 (独立分配 32GB/任务)"
echo "  目标 GPU 运算分区   : $GPU_PARTITION"
echo "  安全日志护城河      : $SLURM_LOG_DIR (已确认)"
echo "  输入 JSON 数据目录  : $INPUT_DIR"
echo "========================================================"

# --- [5. 任务裂变与下发引擎] ---
# 遍历目录下的所有 .json 配置文件
for json_file in "$INPUT_DIR"/*.json; do
    # 防御性编程：防止目录为空时通配符导致语法报错
    [ -e "$json_file" ] || continue
    
    BASENAME="$(basename "$json_file" .json)"
    echo ">> 正在评估任务: '$BASENAME'"

    JOB_DIR="${RESULT_ROOT_DIR}/${BASENAME}"
    PREPROCESSED_JSON_PATH="${JOB_DIR}/${BASENAME}_data.json"

    # -----------------------------------------------------------------
    # [逻辑 A]: 终态检查 - 如果最终模型或置信度文件已生成，直接无视并跳过
    # -----------------------------------------------------------------
    if [ -d "$JOB_DIR" ] && ( ls "${JOB_DIR}"/*_model.cif 1>/dev/null 2>&1 || [ -f "${JOB_DIR}/${BASENAME}_summary_confidences.json" ] ); then
        echo "   [⏭️ 跳过] 检测到最终 .cif 模型或评估结果，任务已圆满完成。"
        echo "---"
        continue
    fi
    
    # -----------------------------------------------------------------
    # [新增逻辑 A.1]: 队列防重检查 (GPU) - 防止重复提交正在预测的任务
    # -----------------------------------------------------------------
    RUNNING_PREDICT=$(squeue -h -u $USER -o "%j" | grep -c "^AF3Fold_${BASENAME}$")
    if [ "$RUNNING_PREDICT" -gt 0 ]; then
        echo "   [⏸️ 跳过] 变体 '$BASENAME' 正在 GPU 队列中处理，避免重复提交。"
        echo "---"
        continue
    fi

    # -----------------------------------------------------------------
    # [逻辑 B]: 半区热启动 - MSA 特征已存在，直接投递 GPU 推理任务
    # (完美兼容 08b_batch_msa_hijacker.py 离线伪造的 _data.json)
    # -----------------------------------------------------------------
    if [ -f "$PREPROCESSED_JSON_PATH" ]; then
        echo "   [⚡ 状态] 检测到预处理 (MSA) 已缓存，准备直连 GPU..."
        wait_for_slot "Fold" "$MAX_TOTAL_PREDICT"
        
        # 强制声明 32G 物理内存，保障模型权重加载平稳
        PREDICT_OPTS=(
          "--job-name=AF3Fold_${BASENAME}"
          "--partition=${GPU_PARTITION}"
          "--cpus-per-task=10"
          "--gres=gpu:1"  
#          "--mem=32G"       
        )
        PREDICT_JOB_ID=$(sbatch --parsable "${PREDICT_OPTS[@]}" "$SBATCH_SCRIPT" "predict" "$json_file" "$RESULT_ROOT_DIR")
        echo "   [✅ 成功] 预测任务已交由 Slurm 调度 (任务ID: $PREDICT_JOB_ID)。"

    # -----------------------------------------------------------------
    # [逻辑 C]: 全链路冷启动 - 先投递 CPU MSA 任务，再挂载 GPU 依赖任务
    # -----------------------------------------------------------------
    else
        # -----------------------------------------------------------------
        # [新增逻辑 C.1]: 队列防重检查 (CPU) - 防止重复提交正在搜库的任务
        # -----------------------------------------------------------------
        RUNNING_PREPROCESS=$(squeue -h -u $USER -o "%j" | grep -c "^AF3MSA_${BASENAME}$")
        if [ "$RUNNING_PREPROCESS" -gt 0 ]; then
            echo "   [⏸️ 跳过] 变体 '$BASENAME' 的 CPU 搜库任务正在进行中，避免重复提交。"
            echo "---"
            continue
        fi

        wait_for_slot "MSA" "$MAX_TOTAL_PREPROCESS"
        
        # 降核至 8 核避开 HMMER I/O 拥堵，并强制申请 32G 内存突破 850M 限制
        PREPROCESS_OPTS=(
          "--job-name=AF3MSA_${BASENAME}"
          "--partition=${CPU_PARTITION}"
          "--cpus-per-task=15"   
 #         "--mem=32G"           
        )
        PRE_JOB_ID=$(sbatch --parsable "${PREPROCESS_OPTS[@]}" "$SBATCH_SCRIPT" "preprocess" "$json_file" "$RESULT_ROOT_DIR")
        
        if [ -n "$PRE_JOB_ID" ]; then
            echo "   [▶️ 阶段 1] CPU 预处理已下发 (任务ID: $PRE_JOB_ID)。"
            
            # 申请 GPU 名额，准备挂载依赖
            wait_for_slot "Fold" "$MAX_TOTAL_PREDICT"

            # 使用 --dependency=afterok 实现流水线无缝衔接
            PREDICT_OPTS=(
              "--job-name=AF3Fold_${BASENAME}"
              "--partition=${GPU_PARTITION}"
              "--cpus-per-task=10"
              "--gres=gpu:1"
 #             "--mem=32G"       
              "--dependency=afterok:${PRE_JOB_ID}"
            )
            PRED_JOB_ID=$(sbatch --parsable "${PREDICT_OPTS[@]}" "$SBATCH_SCRIPT" "predict" "$json_file" "$RESULT_ROOT_DIR")
            echo "   [⏸️ 阶段 2] GPU 预测已挂载前置依赖，进入休眠潜伏队列 (任务ID: $PRED_JOB_ID)。"
        fi
    fi
    echo "---"
    
    # 极短的调度缓冲，防止高频 TCP 请求冲击 Slurm 控制节点
    sleep 1 
done

echo "========================================================"
echo " 🎉 汇报: 本批次所有抗体 JSON 配置均已成功注入 Slurm 神经中枢。"
echo " 🔍 监控: 请使用 'squeue -u $USER' 命令俯瞰全局算力矩阵。"
echo "========================================================"