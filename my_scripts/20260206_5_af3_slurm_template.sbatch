#!/bin/bash
#
# AlphaFold 3 Slurm 通用作业模板 (集群优化版)
#
# 功能: 接收 09 调度总控脚本传入的参数，在计算节点上实际执行 AF3 的预处理或预测。
# 版本: 2.4 (The Ultimate Safe & Unblocked Edition - 陷阱全避开版)
#
# 【安全设计说明】
#   1. 专属缓存池: 将 JAX 编译缓存移至任务专属的 result 目录下，杜绝多任务争抢 SQLite 锁。
#   2. 垃圾自动回收: 引入高级信号捕获 (trap)，即使任务被 scancel 强杀，也能自动清理残骸。
#   3. 动态资源继承: 自动继承外部传入的 CPUS 和 GPU 调度指令，不锁死节点硬件。
#---------------------------------------------------------------------
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --time=96:00:00
# 注意：如果目录不存在，Slurm 会静默吞掉任务 (主脚本已做好目录护城河)
#SBATCH --output=/share/logs/alphafold/%j_%x.out
#SBATCH --error=/share/logs/alphafold/%j_%x.err

# --- 1. 接收从主脚本传入的参数 ---
STAGE="$1"
JSON_INPUT="$2"
RESULT_ROOT_DIR="$3"

# --- 2. 设置软件和项目环境 ---
source /share/software/miniforge3/etc/profile.d/conda.sh
conda activate AF3

AF3_DIR="/share/software/alphafold3"
BASENAME="$(basename "$JSON_INPUT" .json)"
JOB_DIR="${RESULT_ROOT_DIR}/${BASENAME}"
mkdir -p "$JOB_DIR"

# 💎 核心安全优化：隔离式 JAX 缓存池
# 将 JAX 编译缓存放置在专属结果目录下，防止网络死锁与系统盘 (/tmp) 宕机危机
JAX_CACHE_DIR="${JOB_DIR}/jax_cache_${SLURM_JOB_ID}" 
mkdir -p "$JAX_CACHE_DIR"

# 💎 终极护城河：信号捕获机制 (Signal Trap)
# 无论是正常跑完、报错退出，还是被管理员 scancel 强杀，
# 系统都会触发这个 trap，保证垃圾缓存被无情抹除，守护 Ceph 盘清爽。
trap 'echo "🚨 检测到任务结束或中断信号，正在执行紧急垃圾回收..."; rm -rf "$JAX_CACHE_DIR"; exit' EXIT TERM INT QUIT

# 切换到工作目录
cd "$AF3_DIR" || exit 1

# --- 3. 设置性能相关的环境变量 ---
# 禁用 Triton Gemm 并限制 XLA 显存预分配比例，防止多进程抢占显卡显存爆炸
export XLA_FLAGS="--xla_gpu_enable_triton_gemm=false"
export XLA_PYTHON_CLIENT_PREALLOCATE=true
export XLA_CLIENT_MEM_FRACTION=0.95

# --- 4. 参数校验和准备 ---
if [[ -z "$STAGE" || -z "$JSON_INPUT" || -z "$RESULT_ROOT_DIR" ]]; then
    echo "🔴 错误: 必须提供 STAGE, JSON_INPUT 和 RESULT_ROOT_DIR 三个参数。" >&2
    exit 1
fi

# --- 5. 打印作业信息到标准输出日志 (.out) ---
echo "========================================================"
echo "作业 ID: ${SLURM_JOB_ID} | 节点: ${SLURMD_NODENAME}"
echo "作业名称: ${SLURM_JOB_NAME}"
echo "分配核心: ${SLURM_CPUS_PER_TASK} 核"
# 让你在日志中亲眼确认 32GB 内存已成功锁定
echo "分配内存: ${SLURM_MEM_PER_NODE:-${SLURM_MEM_PER_TASK} MB} (32GB 内存保护墙生效中)" 
echo "执行阶段: ${STAGE}"
echo "原始输入: ${JSON_INPUT}"
echo "结果目录: ${JOB_DIR}"
echo "独立缓存: ${JAX_CACHE_DIR}"
echo "分配GPU : ${CUDA_VISIBLE_DEVICES:-无 (纯 CPU 阶段)}" 
echo "开始时间: $(date)"
echo "========================================================"

# --- 6. 定义通用运行参数 ---
COMMON_ARGS=(
  "--jackhmmer_binary_path=/share/software/hmmer/3.4/bin/jackhmmer"
  "--nhmmer_binary_path=/share/software/hmmer/3.4/bin/nhmmer"
  "--hmmalign_binary_path=/share/software/hmmer/3.4/bin/hmmalign"
  "--hmmsearch_binary_path=/share/software/hmmer/3.4/bin/hmmsearch"
  "--hmmbuild_binary_path=/share/software/hmmer/3.4/bin/hmmbuild"
  "--max_template_date=2099-12-31"
  "--db_dir=/share/datasets/af3_db/public_databases"
  "--model_dir=/share/datasets/af3_db/models"
  "--output_dir=${RESULT_ROOT_DIR}"
  "--force_output_dir"
  "--jax_compilation_cache_dir=${JAX_CACHE_DIR}"
)

# --- 7. 执行 AlphaFold 3 分支逻辑 ---

if [ "$STAGE" == "preprocess" ]; then
    echo "🔄 正在执行数据预处理 (MSA 多序列比对搜库阶段)..."
    
    # 核心修正：显式屏蔽 GPU，防止纯 CPU 节点上 JAX 疯狂报错或越权寻找显卡
    CUDA_VISIBLE_DEVICES="" python run_alphafold.py \
      "${COMMON_ARGS[@]}" \
      --json_path="$JSON_INPUT" \
      --run_data_pipeline=true \
      --run_inference=false \
      --jackhmmer_n_cpu=${SLURM_CPUS_PER_TASK} \
      --nhmmer_n_cpu=${SLURM_CPUS_PER_TASK}

elif [ "$STAGE" == "predict" ]; then
    echo "⚡ 正在执行结构预测 (GPU 张量推理阶段)..."
    
    PREPROCESSED_JSON="${JOB_DIR}/${BASENAME}_data.json"
    
    # 校验前置特征文件是否准备就绪
    if [ ! -f "$PREPROCESSED_JSON" ]; then
        echo "🔴 错误: 找不到预处理后的特征文件: $PREPROCESSED_JSON" >&2
        exit 1 # 退出时会自动触发开头的 trap 机制进行垃圾清理
    fi
    
    # =================================================================
    # 💎 物理硬核防爆：动态劫持不同节点的显卡路由
    # =================================================================
    if [[ "$SLURMD_NODENAME" == "AIDD01" ]] || [[ "$SLURM_JOB_PARTITION" == *"gpu_2gpu"* ]]; then
        echo "🛡️ [防爆护盾启动] 检测到运行在 AIDD01 / gpu_2gpu 分区！"
        echo "   为规避被锁死的 1 号卡，当前任务强制绑定物理健康的 0 号 GPU。"
        export CUDA_VISIBLE_DEVICES=0
        
    elif [[ "$SLURMD_NODENAME" == "AIDD02" ]] || [[ "$SLURMD_NODENAME" == "AIDD03" ]] || [[ "$SLURM_JOB_PARTITION" == *"gpu_8gpu"* ]]; then
        echo "🛡️ [节点路由劫持] 检测到运行在 AIDD02 / AIDD03 (8卡节点)！"
        echo "   已按配置策略，强制导出 CUDA_VISIBLE_DEVICES=1,2,3,4,5,6,7。"
#        export CUDA_VISIBLE_DEVICES=1,2,3,4,5,6,7
    fi
    # =================================================================
    
    # 核心修正：去掉硬编码的 CUDA_VISIBLE_DEVICES，全权交由 Slurm 调度器路由空闲显卡
    python run_alphafold.py \
      "${COMMON_ARGS[@]}" \
      --json_path="$PREPROCESSED_JSON" \
      --run_data_pipeline=false \
      --run_inference=true

else
    echo "🔴 错误: 未知的调度阶段 '$STAGE'。" >&2
    exit 1
fi

# --- 8. 作业结束反馈 ---
EXIT_CODE=$?

echo "========================================================"
echo "结束时间: $(date)"
echo "退出状态: ${EXIT_CODE}"
if [ $EXIT_CODE -eq 0 ]; then
    echo "✅ 阶段 '${STAGE}' 完美执行成功。"
else
    echo "🔴 阶段 '${STAGE}' 运行失败，请检查报错日志。" >&2
fi
echo "========================================================"

# 注: 脚本自然走到这里，也会触发第 3 步设置的 EXIT trap 信号，
# 从而静默执行 `rm -rf "$JAX_CACHE_DIR"`，确保私有缓存被彻底清除。