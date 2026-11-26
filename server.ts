import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Client as SshClient } from 'ssh2';
import { createServer as createViteServer } from 'vite';
import {
  assertSafeIdentifier,
  assertSafeRemotePath,
  bashQuote,
  generateBatchDispatcherScript,
  generateTargetPipelineEnv,
  generateUnifiedPipelineScript,
} from './src/server/scriptTemplates';
import {
  AntibodyType,
  BatchJobStatus,
  StageCheckpoint,
  TargetJobStatus,
  TargetPipelineParams,
  ToolchainSettings,
} from './src/types';
import { parseDocxBuffer } from './src/server/docxParser';

const app = express();
const PORT = 3000;
const serverDir = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: '200mb' }));

interface SshConfig {
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshPass: string;
}

let globalSshConfig: SshConfig | null = null;

async function withSSH<T>(callback: (ssh: SshClient) => Promise<T>): Promise<T> {
  if (!globalSshConfig) {
    throw new Error('SSH Client is not connected. Please connect in Settings first.');
  }
  const ssh = new SshClient();
  try {
    await new Promise<void>((resolve, reject) => {
      ssh
        .on('ready', () => resolve())
        .on('error', (err) => reject(err))
        .connect({
          host: globalSshConfig!.sshHost,
          port: globalSshConfig!.sshPort || 22,
          username: globalSshConfig!.sshUser,
          password: globalSshConfig!.sshPass,
          readyTimeout: 15000,
        });
    });
    return await callback(ssh);
  } finally {
    try {
      ssh.end();
    } catch {
      // ignore
    }
    try {
      ssh.destroy();
    } catch {
      // ignore
    }
  }
}

function execSSH(
  ssh: SshClient,
  command: string,
  stdinContent?: string | Buffer
): Promise<{ out: string; errOut: string; code: number }> {
  return new Promise((resolve, reject) => {
    ssh.exec(command, (err, stream) => {
      if (err) return reject(err);
      let out = '';
      let errOut = '';
      stream.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8');
      });
      stream.stderr.on('data', (chunk: Buffer) => {
        errOut += chunk.toString('utf8');
      });
      stream.on('close', (code: number | null) => {
        resolve({ out, errOut, code: code ?? 0 });
      });
      stream.on('error', reject);
      if (stdinContent !== undefined) {
        stream.end(stdinContent);
      }
    });
  });
}

async function uploadContentViaSsh(ssh: SshClient, remoteFilePath: string, content: string): Promise<void> {
  const b64 = Buffer.from(content, 'utf8').toString('base64');
  const cmd = `base64 -d > ${bashQuote(remoteFilePath)}`;
  const res = await execSSH(ssh, cmd, b64);
  if (res.code !== 0) {
    throw new Error(`Failed to upload ${path.posix.basename(remoteFilePath)}: ${res.errOut || 'write error'}`);
  }
}

// ==================== Health & Built-in Sample Loader ====================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/samples', (_req, res) => {
  try {
    const inputRoot = path.resolve(process.cwd(), 'input');
    const targetsDir = path.resolve(inputRoot, 'Targets');
    const mutationDir = path.resolve(inputRoot, 'Mutation');

    const safeReadDir = (dir: string): Array<{ fileName: string; content: string }> => {
      if (!dir.startsWith(inputRoot + path.sep) || !fs.existsSync(dir)) return [];
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.txt'))
        .sort();
      return files.map((fileName) => {
        const fullPath = path.resolve(dir, fileName);
        if (!fullPath.startsWith(dir + path.sep)) {
          throw new Error('Path traversal blocked');
        }
        return {
          fileName,
          content: fs.readFileSync(fullPath, 'utf-8'),
        };
      });
    };

    res.json({
      targets: safeReadDir(targetsDir),
      mutations: safeReadDir(mutationDir),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SSH Connection Management ====================

app.get('/api/ssh/status', async (_req, res) => {
  if (!globalSshConfig) {
    return res.json({ connected: false });
  }
  try {
    await withSSH(async (ssh) => {
      await execSSH(ssh, 'echo "OK"');
    });
    res.json({
      connected: true,
      host: globalSshConfig.sshHost,
      user: globalSshConfig.sshUser,
    });
  } catch {
    res.json({ connected: false });
  }
});

app.post('/api/ssh/connect', async (req, res) => {
  try {
    const { sshHost, sshPort, sshUser, sshPass, scriptDir } = req.body || {};
    const host = String(sshHost || '').trim();
    const user = String(sshUser || '').trim();
    const port = Number(sshPort) || 22;
    if (!host || !user) {
      return res.status(400).json({ success: false, message: 'SSH 主机和用户名不能为空' });
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({ success: false, message: 'SSH 端口号无效' });
    }

    globalSshConfig = {
      sshHost: host,
      sshPort: port,
      sshUser: user,
      sshPass: String(sshPass ?? ''),
    };

    let hostname = host;
    let scriptDirExists = true;
    let slurmAvailable = false;

    await withSSH(async (ssh) => {
      const checkCmd = scriptDir
        ? `hostname && ([ -d ${bashQuote(assertSafeRemotePath(scriptDir, 'scriptDir'))} ] && echo "SCRIPT_OK" || echo "SCRIPT_MISSING") && (command -v squeue >/dev/null 2>&1 && echo "SLURM_OK" || echo "SLURM_MISSING")`
        : `hostname && echo "SCRIPT_OK" && (command -v squeue >/dev/null 2>&1 && echo "SLURM_OK" || echo "SLURM_MISSING")`;
      const result = await execSSH(ssh, checkCmd);
      const lines = result.out.trim().split('\n');
      if (lines[0]) hostname = lines[0].trim();
      scriptDirExists = result.out.includes('SCRIPT_OK');
      slurmAvailable = result.out.includes('SLURM_OK');
    });

    res.json({
      success: true,
      message: 'SSH 连接已建立',
      hostname,
      scriptDirExists,
      slurmAvailable,
    });
  } catch (error: any) {
    globalSshConfig = null;
    res.status(500).json({ success: false, message: error.message || 'SSH 连接失败' });
  }
});

app.post('/api/ssh/disconnect', (_req, res) => {
  globalSshConfig = null;
  res.json({ success: true, message: 'SSH 连接已断开' });
});

// ==================== Submit Sequential Batch Job ====================

interface SubmitTargetPayload {
  prefix: string;
  antibodyType: AntibodyType;
  baseName: string;
  slurmTargetId: string;
  rawContent: string;
  mandatorySitesText: string;
  selectedSitesContent: string | null;
  effectiveParams: TargetPipelineParams;
}

app.post('/api/submit', async (req, res) => {
  try {
    const { batchId, toolchain, targets } = req.body as {
      batchId: string;
      toolchain: ToolchainSettings;
      targets: SubmitTargetPayload[];
    };

    if (!toolchain?.remoteBasePath) {
      return res.status(400).json({ error: '缺少远程工作根目录 (remoteBasePath)' });
    }
    if (!Array.isArray(targets) || targets.length === 0) {
      return res.status(400).json({ error: '至少需要提交 1 个有效靶点' });
    }

    const safeBatchId = assertSafeIdentifier(batchId || `batch_${Date.now()}`, 'batchId');
    const safeRemoteBase = assertSafeRemotePath(toolchain.remoteBasePath, 'remoteBasePath');
    const batchPath = `${safeRemoteBase}/jobs/${safeBatchId}`;

    // Validate all targets up front before touching remote server
    const validatedTargets = targets.map((t) => ({
      ...t,
      prefix: assertSafeIdentifier(t.prefix, 'target prefix'),
      antibodyType: (t.antibodyType === 'VHH' ? 'VHH' : 'VHVL') as AntibodyType,
    }));

    const orderedPrefixes = validatedTargets.map((t) => t.prefix);
    const unifiedPipelineScript = generateUnifiedPipelineScript(toolchain);
    const batchDispatcherScript = generateBatchDispatcherScript(
      batchPath,
      orderedPrefixes,
      toolchain.cooldownSeconds ?? 15
    );

    const manifest = {
      batchId: safeBatchId,
      createdAt: new Date().toISOString(),
      scheduleMode: 'sequential',
      cooldownSeconds: toolchain.cooldownSeconds ?? 15,
      scriptDir: toolchain.scriptDir,
      targets: validatedTargets.map((t, idx) => ({
        order: idx + 1,
        prefix: t.prefix,
        antibodyType: t.antibodyType,
        baseName: t.baseName,
        slurmTargetId: t.slurmTargetId,
        hasMandatorySites: Boolean(t.mandatorySitesText && t.mandatorySitesText.trim()),
        effectiveParams: t.effectiveParams,
      })),
    };

    await withSSH(async (ssh) => {
      const mkdirCmd = `mkdir -p ${bashQuote(`${batchPath}/Targets`)} ${bashQuote(`${batchPath}/Mutation`)} ${bashQuote(`${batchPath}/logs`)}`;
      const mkdirRes = await execSSH(ssh, mkdirCmd);
      if (mkdirRes.code !== 0) {
        throw new Error(`创建远程目录失败: ${mkdirRes.errOut || '权限不足或路径不存在'}`);
      }

      // Upload manifest and unified scripts
      await uploadContentViaSsh(ssh, `${batchPath}/batch_manifest.json`, JSON.stringify(manifest, null, 2));
      await uploadContentViaSsh(ssh, `${batchPath}/run_ultimate_pipeline_full.sh`, unifiedPipelineScript);
      await uploadContentViaSsh(ssh, `${batchPath}/batch_run_all.sh`, batchDispatcherScript);

      // Upload each target .txt, per-target pipeline.env, optional mandatory sites & selected sites
      for (const target of validatedTargets) {
        const targetSandbox = `${batchPath}/Targets/${target.prefix}`;
        await execSSH(ssh, `mkdir -p ${bashQuote(targetSandbox)}`);
        await uploadContentViaSsh(ssh, `${batchPath}/Targets/${target.prefix}.txt`, target.rawContent);

        const envText = generateTargetPipelineEnv(target.effectiveParams, toolchain, target.antibodyType);
        await uploadContentViaSsh(ssh, `${targetSandbox}/pipeline.env`, envText);

        if (target.mandatorySitesText && target.mandatorySitesText.trim()) {
          await uploadContentViaSsh(
            ssh,
            `${batchPath}/Mutation/${target.prefix}_mutation_sites.txt`,
            target.mandatorySitesText
          );
        }

        if (target.selectedSitesContent && target.selectedSitesContent.trim()) {
          await uploadContentViaSsh(
            ssh,
            `${targetSandbox}/stage1_selected_sites.txt`,
            target.selectedSitesContent
          );
        }
      }

      await execSSH(
        ssh,
        `chmod +x ${bashQuote(`${batchPath}/batch_run_all.sh`)} ${bashQuote(`${batchPath}/run_ultimate_pipeline_full.sh`)}`
      );

      // Launch strictly sequential batch dispatcher in background via nohup
      const launchCmd = `nohup bash ${bashQuote(`${batchPath}/batch_run_all.sh`)} > ${bashQuote(`${batchPath}/logs/batch_run.log`)} 2>&1 < /dev/null &`;
      const launchRes = await execSSH(ssh, launchCmd);
      if (launchRes.code !== 0) {
        throw new Error(`启动远程批处理脚本失败: ${launchRes.errOut}`);
      }
    });

    res.json({
      success: true,
      batchId: safeBatchId,
      batchPath,
      targetCount: validatedTargets.length,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || '提交任务失败' });
  }
});

// ==================== Query Jobs, 5-Stage Progress & Live Slurm Queue ====================

app.post('/api/jobs', async (req, res) => {
  try {
    const { remoteBasePath } = req.body || {};
    if (!remoteBasePath) {
      return res.status(400).json({ error: 'remoteBasePath is required' });
    }
    const safeRemoteBase = assertSafeRemotePath(remoteBasePath, 'remoteBasePath');
    const jobsRoot = `${safeRemoteBase}/jobs`;

    const probeScript = `
set +e
echo "===SQUEUE==="
squeue -h -u "$USER" -o "%j|%t" 2>/dev/null || true
echo "===PS==="
ps -u "$USER" -o args= 2>/dev/null | grep -E "batch_run_all|run_ultimate_pipeline_full" | grep -v grep || true
echo "===BATCHES==="
if [ -d ${bashQuote(jobsRoot)} ]; then
  cd ${bashQuote(jobsRoot)} || exit 0
  for b in $(ls -1t 2>/dev/null); do
    [ -d "$b/Targets" ] || continue
    b_mtime=$(stat -c "%Y" "$b" 2>/dev/null || echo "0")
    echo "BATCH|$b|$b_mtime"
    if [ -f "$b/batch_manifest.json" ]; then
      echo "MANIFEST_BEGIN|$b"
      cat "$b/batch_manifest.json"
      echo ""
      echo "MANIFEST_END|$b"
    fi
    for f in "$b"/Targets/*.txt; do
      [ -e "$f" ] || continue
      fname=$(basename "$f")
      prefix="\${fname%.txt}"
      tdir="$b/Targets/$prefix"
      ab_type="VHH"
      grep -q " VL" "$f" 2>/dev/null && ab_type="VHVL"
      head_base=$(grep -m1 " VH" "$f" 2>/dev/null | awk '{print $1}')
      s1_done=0; [ -s "$tdir/stage1_af3_structure_analysis.csv" ] && s1_done=1
      s1_started=0; [ -d "$tdir/stage1_af3_json" ] && s1_started=1
      s2_done=0; [ -s "$tdir/stage2_af3_structure_analysis.csv" ] && s2_done=1
      s2_started=0; [ -d "$tdir/stage2_af3_json" ] && s2_started=1
      s3_done=0; [ -s "$tdir/stage3_af3_structure_analysis.csv" ] && s3_done=1
      s3_started=0; [ -d "$tdir/stage3_af3_json" ] && s3_started=1
      s4a_done=0; [ -s "$tdir/stage4a_progen2.csv" ] && s4a_done=1
      s4b_done=0; [ -s "$tdir/stage4b_ada.csv" ] && s4b_done=1
      s4c_done=0; [ -s "$tdir/stage4c_biophi_oasis.csv" ] && s4c_done=1
      has_docx=0
      if [ -s "$tdir/\${prefix}_Humanization_Report.docx" ] || [ -s "$tdir/\${prefix}_antibody_humanization_report.docx" ]; then has_docx=1; fi
      has_fasta=0; [ -s "$tdir/\${prefix}_top_dreamteam_for_synthesis.fasta" ] && has_fasta=1
      has_dash=0; [ -s "$tdir/\${prefix}_ultimate_af3_full_report_dashboard.csv" ] && has_dash=1
      has_dream=0; [ -s "$tdir/\${prefix}_top_dreamteam_report.csv" ] && has_dream=1
      latest_log=$(ls -1t "$tdir/\${prefix}_logs"/pipeline_audit_trail_*.log 2>/dev/null | head -n 1 || true)
      latest_log_name=$(basename "$latest_log" 2>/dev/null || true)
      echo "TARGET|$b|$prefix|$ab_type|$head_base|$s1_started|$s1_done|$s2_started|$s2_done|$s3_started|$s3_done|$s4a_done|$s4b_done|$s4c_done|$has_docx|$has_fasta|$has_dash|$has_dream|$latest_log_name"
    done
  done
fi
`;

    const { out } = await withSSH(async (ssh) => execSSH(ssh, probeScript));

    const squeueSection = out.split('===SQUEUE===')[1]?.split('===PS===')[0]?.trim() || '';
    const psSection = out.split('===PS===')[1]?.split('===BATCHES===')[0]?.trim() || '';
    const batchesSection = out.split('===BATCHES===')[1]?.trim() || '';

    const slurmJobs: Array<{ name: string; state: string }> = squeueSection
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.includes('|'))
      .map((l) => {
        const [name, state] = l.split('|');
        return { name: name.trim(), state: state.trim() };
      });

    const psLines = psSection.split('\n').map((l) => l.trim()).filter(Boolean);

    const batchesMap = new Map<string, BatchJobStatus>();
    const manifestsMap = new Map<string, any>();

    const lines = batchesSection.split('\n');
    let readingManifestFor: string | null = null;
    let manifestBuf: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith('MANIFEST_BEGIN|')) {
        readingManifestFor = line.slice('MANIFEST_BEGIN|'.length);
        manifestBuf = [];
        continue;
      }
      if (line.startsWith('MANIFEST_END|')) {
        if (readingManifestFor) {
          try {
            manifestsMap.set(readingManifestFor, JSON.parse(manifestBuf.join('\n')));
          } catch {
            // ignore malformed manifest
          }
        }
        readingManifestFor = null;
        manifestBuf = [];
        continue;
      }
      if (readingManifestFor) {
        manifestBuf.push(rawLine);
        continue;
      }

      if (line.startsWith('BATCH|')) {
        const [, batchId, mtimeStr] = line.split('|');
        const mtime = Number(mtimeStr) || 0;
        const batchRunning = psLines.some((p) => p.includes(`/jobs/${batchId}/`));
        batchesMap.set(batchId, {
          batchId,
          createdAt: mtime > 0 ? new Date(mtime * 1000).toISOString() : '',
          batchRunning,
          totalTargets: 0,
          completedTargets: 0,
          failedTargets: 0,
          targets: [],
        });
        continue;
      }

      if (line.startsWith('TARGET|')) {
        const parts = line.split('|');
        const [
          ,
          batchId,
          prefix,
          abType,
          headBase,
          s1Started,
          s1Done,
          s2Started,
          s2Done,
          s3Started,
          s3Done,
          s4aDone,
          s4bDone,
          s4cDone,
          hasDocx,
          hasFasta,
          hasDash,
          hasDream,
          latestLogFile,
        ] = parts;

        const batch = batchesMap.get(batchId);
        if (!batch) continue;

        const manifest = manifestsMap.get(batchId);
        const manifestTarget = manifest?.targets?.find((mt: any) => mt.prefix === prefix);
        const targetIdToken =
          manifestTarget?.slurmTargetId ||
          (headBase ? `000000001_${headBase}_Parental_Murine`.split('_').slice(1, 3).join('_') : prefix);

        let slurmMsaRunning = 0;
        let slurmMsaPending = 0;
        let slurmFoldRunning = 0;
        let slurmFoldPending = 0;

        for (const sj of slurmJobs) {
          if (targetIdToken && sj.name.includes(targetIdToken)) {
            if (sj.name.startsWith('AF3MSA_')) {
              if (sj.state === 'R') slurmMsaRunning += 1;
              else slurmMsaPending += 1;
            } else if (sj.name.startsWith('AF3Fold_')) {
              if (sj.state === 'R') slurmFoldRunning += 1;
              else slurmFoldPending += 1;
            }
          }
        }

        const isTargetProcActive = psLines.some((p) => p.includes(prefix) && p.includes(batchId));
        const hasSlurmActive = slurmMsaRunning + slurmMsaPending + slurmFoldRunning + slurmFoldPending > 0;
        const isCompleted = hasDocx === '1';

        const s1Ok = s1Done === '1';
        const s2Ok = s2Done === '1';
        const s3Ok = s3Done === '1';
        const s4Ok = s4cDone === '1';
        const s5Ok = isCompleted;

        let currentStage = 0;
        if (s5Ok) currentStage = 5;
        else if (s4Ok) currentStage = 5;
        else if (s3Ok) currentStage = 4;
        else if (s2Ok) currentStage = 3;
        else if (s1Ok) currentStage = 2;
        else if (s1Started === '1' || isTargetProcActive || hasSlurmActive) currentStage = 1;

        let status: TargetJobStatus['status'] = 'Pending';
        if (isCompleted) {
          status = 'Completed';
        } else if (isTargetProcActive || hasSlurmActive) {
          status = 'Running';
        } else if (batch.batchRunning && currentStage === 0) {
          status = 'Queued';
        } else if (currentStage > 0 || s1Started === '1' || s2Started === '1' || s3Started === '1') {
          status = 'Failed/Stopped';
        } else if (!batch.batchRunning) {
          status = 'Failed/Stopped';
        }

        const mkStage = (num: number, label: string, done: boolean, started: boolean, detail?: string): StageCheckpoint => {
          if (done) return { stage: num, label, status: 'completed', detail };
          if (status === 'Running' && currentStage === num) return { stage: num, label, status: 'running', detail };
          if (status === 'Failed/Stopped' && (currentStage === num || started)) {
            return { stage: num, label, status: 'failed', detail };
          }
          return { stage: num, label, status: 'pending', detail };
        };

        const s4Parts = [
          s4aDone === '1' ? 'ProGen2' : '',
          s4bDone === '1' ? 'ADA' : '',
          s4cDone === '1' ? 'OASIS' : '',
        ].filter(Boolean);

        const stages: StageCheckpoint[] = [
          mkStage(1, 'S1 初筛', s1Ok, s1Started === '1'),
          mkStage(2, 'S2 MBE重组', s2Ok, s2Started === '1'),
          mkStage(3, 'S3 AF3精修', s3Ok, s3Started === '1'),
          mkStage(4, 'S4 免疫评估', s4Ok, s4aDone === '1' || s4bDone === '1', s4Parts.length ? s4Parts.join('/') : undefined),
          mkStage(5, 'S5 报告交付', s5Ok, hasDash === '1' || hasDream === '1'),
        ];

        batch.targets.push({
          prefix,
          antibodyType: abType === 'VHVL' ? 'VHVL' : 'VHH',
          status,
          currentStage,
          stages,
          slurmMsaRunning,
          slurmMsaPending,
          slurmFoldRunning,
          slurmFoldPending,
          hasWordReport: hasDocx === '1',
          hasFasta: hasFasta === '1',
          hasDashboardCsv: hasDash === '1',
          hasDreamteamCsv: hasDream === '1',
          latestLogFile: latestLogFile || undefined,
          effectiveParams: manifestTarget?.effectiveParams,
        });
      }
    }

    // Reorder targets by manifest order if present & calculate summary stats
    const result: BatchJobStatus[] = [];
    for (const batch of batchesMap.values()) {
      const manifest = manifestsMap.get(batch.batchId);
      if (manifest?.createdAt) batch.createdAt = manifest.createdAt;
      if (Array.isArray(manifest?.targets)) {
        const orderMap = new Map<string, number>();
        manifest.targets.forEach((mt: any, i: number) => orderMap.set(mt.prefix, i));
        batch.targets.sort((a, b) => (orderMap.get(a.prefix) ?? 9999) - (orderMap.get(b.prefix) ?? 9999));
      }
      batch.totalTargets = batch.targets.length;
      batch.completedTargets = batch.targets.filter((t) => t.status === 'Completed').length;
      batch.failedTargets = batch.targets.filter((t) => t.status === 'Failed/Stopped').length;
      result.push(batch);
    }

    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== Live Audit Logs ====================

app.get('/api/jobs/:batchId/logs', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const remoteBasePath = assertSafeRemotePath(String(req.query.remoteBasePath || ''), 'remoteBasePath');
    const targetPrefix = req.query.target ? assertSafeIdentifier(String(req.query.target), 'target') : null;
    const tailLines = Math.max(50, Math.min(2000, Number(req.query.lines) || 350));

    const batchPath = `${remoteBasePath}/jobs/${batchId}`;
    let cmd = `tail -n ${tailLines} ${bashQuote(`${batchPath}/logs/batch_run.log`)} 2>/dev/null || echo "(暂无批处理日志)"`;
    if (targetPrefix) {
      const logDir = `${batchPath}/Targets/${targetPrefix}/${targetPrefix}_logs`;
      cmd = `LATEST=$(ls -1t ${bashQuote(logDir)}/pipeline_audit_trail_*.log 2>/dev/null | head -n 1); if [ -n "$LATEST" ]; then echo "=== FILE: $LATEST ==="; tail -n ${tailLines} "$LATEST"; else echo "(该靶点尚未生成审计日志，可能仍在排队等待顺序调度)"; fi`;
    }

    const { out } = await withSSH(async (ssh) => execSSH(ssh, cmd));
    res.json({ log: out });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== Resume or Stage-Level Partial Rerun ====================

app.post('/api/jobs/:batchId/resume', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const { remoteBasePath, targetPrefix, fromStage, updatedParams, toolchain, antibodyType } = req.body as {
      remoteBasePath: string;
      targetPrefix?: string;
      fromStage?: number;
      updatedParams?: TargetPipelineParams;
      toolchain?: ToolchainSettings;
      antibodyType?: AntibodyType;
    };

    const safeRemoteBase = assertSafeRemotePath(remoteBasePath, 'remoteBasePath');
    const batchPath = `${safeRemoteBase}/jobs/${batchId}`;
    const safeTarget = targetPrefix ? assertSafeIdentifier(targetPrefix, 'targetPrefix') : null;

    await withSSH(async (ssh) => {
      if (safeTarget) {
        const targetDir = `${batchPath}/Targets/${safeTarget}`;

        // Update pipeline.env if user tweaked downstream params before rerunning
        if (updatedParams && toolchain) {
          const envText = generateTargetPipelineEnv(
            updatedParams,
            toolchain,
            antibodyType === 'VHH' ? 'VHH' : 'VHVL'
          );
          await uploadContentViaSsh(ssh, `${targetDir}/pipeline.env`, envText);
        }

        // Clean only anchors for fromStage and downstream stages, preserving upstream AF3 cache!
        const stageNum = Number(fromStage);
        if (Number.isInteger(stageNum) && stageNum >= 1 && stageNum <= 5) {
          const filesToClean: string[] = [];
          if (stageNum <= 5) {
            filesToClean.push(
              `${targetDir}/${safeTarget}_Humanization_Report.docx`,
              `${targetDir}/${safeTarget}_antibody_humanization_report.docx`,
              `${targetDir}/${safeTarget}_top_dreamteam_report.csv`,
              `${targetDir}/${safeTarget}_top_dreamteam_for_synthesis.fasta`,
              `${targetDir}/${safeTarget}_ultimate_af3_full_report.csv`,
              `${targetDir}/${safeTarget}_ultimate_af3_full_report_dashboard.csv`
            );
          }
          if (stageNum <= 4) {
            filesToClean.push(
              `${targetDir}/stage4a_progen2.csv`,
              `${targetDir}/stage4b_ada.csv`,
              `${targetDir}/stage4c_biophi_oasis.xlsx`,
              `${targetDir}/stage4c_biophi_oasis.csv`
            );
          }
          if (stageNum <= 3) {
            filesToClean.push(
              `${targetDir}/stage3_elite_300.csv`,
              `${targetDir}/stage3_af3_structure_analysis.csv`,
              `${targetDir}/stage3_af3_json/.done_3_2_msa_hijack`,
              `${targetDir}/stage3_af3_json/result/.done_3_3_af3`
            );
          }
          if (stageNum <= 2) {
            filesToClean.push(
              `${targetDir}/stage2_antibody_combinations.csv`,
              `${targetDir}/stage2_af3_structure_analysis.csv`,
              `${targetDir}/stage2_af3_json/.done_2_2_msa_hijack`,
              `${targetDir}/stage2_af3_json/result/.done_2_3_af3`
            );
          }
          if (stageNum <= 1) {
            filesToClean.push(
              `${targetDir}/stage1_antibody_combinations.csv`,
              `${targetDir}/stage1_af3_structure_analysis.csv`,
              `${targetDir}/stage1_af3_json/.done_1_2_msa_hijack`,
              `${targetDir}/stage1_af3_json/result/.done_1_3_af3`
            );
          }
          if (filesToClean.length > 0) {
            const rmCmd = `rm -f ${filesToClean.map(bashQuote).join(' ')}`;
            await execSSH(ssh, rmCmd);
          }
        }

        const cmd = `nohup bash ${bashQuote(`${batchPath}/batch_run_all.sh`)} ${bashQuote(safeTarget)} >> ${bashQuote(`${batchPath}/logs/batch_run.log`)} 2>&1 < /dev/null &`;
        await execSSH(ssh, cmd);
      } else {
        const cmd = `nohup bash ${bashQuote(`${batchPath}/batch_run_all.sh`)} >> ${bashQuote(`${batchPath}/logs/batch_run.log`)} 2>&1 < /dev/null &`;
        await execSSH(ssh, cmd);
      }
    });

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== Safe Cancel (pkill + targeted Slurm scancel) & Delete ====================

app.post('/api/jobs/:batchId/cancel', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const safeRemoteBase = assertSafeRemotePath(req.body?.remoteBasePath || '', 'remoteBasePath');
    const batchPath = `${safeRemoteBase}/jobs/${batchId}`;

    const cancelScript = `
pkill -f ${bashQuote(`/jobs/${batchId}/`)} 2>/dev/null || true
if [ -d ${bashQuote(`${batchPath}/Targets`)} ]; then
  for f in ${bashQuote(`${batchPath}/Targets`)}/*.txt; do
    [ -e "$f" ] || continue
    head_base=$(grep -m1 " VH" "$f" 2>/dev/null | awk '{print $1}')
    if [ -n "$head_base" ]; then
      tid=$(echo "000000001_\${head_base}_Parental_Murine" | awk -F'_' '{print $2"_"$3}')
      if [ -n "$tid" ]; then
        squeue -h -u "$USER" -o "%i %j" 2>/dev/null | awk -v pat="$tid" '$2 ~ /^(AF3MSA_|AF3Fold_)/ && index($2, pat) > 0 {print $1}' | xargs -r scancel 2>/dev/null || true
      fi
    fi
  done
fi
`;
    await withSSH(async (ssh) => execSSH(ssh, cancelScript));
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/jobs/:batchId/cancel/:targetName', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const targetName = assertSafeIdentifier(req.params.targetName, 'targetName');
    const safeRemoteBase = assertSafeRemotePath(req.body?.remoteBasePath || '', 'remoteBasePath');
    const targetTxt = `${safeRemoteBase}/jobs/${batchId}/Targets/${targetName}.txt`;

    const cancelScript = `
pkill -f ${bashQuote(`${batchId}/Targets/${targetName}`)} 2>/dev/null || true
pkill -f ${bashQuote(`input.txt ${targetName}`)} 2>/dev/null || true
if [ -f ${bashQuote(targetTxt)} ]; then
  head_base=$(grep -m1 " VH" ${bashQuote(targetTxt)} 2>/dev/null | awk '{print $1}')
  if [ -n "$head_base" ]; then
    tid=$(echo "000000001_\${head_base}_Parental_Murine" | awk -F'_' '{print $2"_"$3}')
    if [ -n "$tid" ]; then
      squeue -h -u "$USER" -o "%i %j" 2>/dev/null | awk -v pat="$tid" '$2 ~ /^(AF3MSA_|AF3Fold_)/ && index($2, pat) > 0 {print $1}' | xargs -r scancel 2>/dev/null || true
    fi
  fi
fi
`;
    await withSSH(async (ssh) => execSSH(ssh, cancelScript));
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/jobs/:batchId/delete', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const safeRemoteBase = assertSafeRemotePath(req.body?.remoteBasePath || '', 'remoteBasePath');
    const batchPath = `${safeRemoteBase}/jobs/${batchId}`;

    await withSSH(async (ssh) => {
      await execSSH(ssh, `pkill -f ${bashQuote(`/jobs/${batchId}/`)} 2>/dev/null || true`);
      await execSSH(ssh, `rm -rf ${bashQuote(batchPath)}`);
    });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/jobs/:batchId/delete/:targetName', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const targetName = assertSafeIdentifier(req.params.targetName, 'targetName');
    const safeRemoteBase = assertSafeRemotePath(req.body?.remoteBasePath || '', 'remoteBasePath');
    const batchPath = `${safeRemoteBase}/jobs/${batchId}`;

    await withSSH(async (ssh) => {
      await execSSH(ssh, `rm -rf ${bashQuote(`${batchPath}/Targets/${targetName}`)} ${bashQuote(`${batchPath}/Targets/${targetName}.txt`)} ${bashQuote(`${batchPath}/Mutation/${targetName}_mutation_sites.txt`)}`);
    });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== Remote Results Reader (Dashboard & Dreamteam CSV) ====================

app.get('/api/jobs/:batchId/results/:targetName', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const targetName = assertSafeIdentifier(req.params.targetName, 'targetName');
    const safeRemoteBase = assertSafeRemotePath(String(req.query.remoteBasePath || ''), 'remoteBasePath');
    const tdir = `${safeRemoteBase}/jobs/${batchId}/Targets/${targetName}`;

    let dashboardCsv = '';
    let dreamteamCsv = '';
    let reportTxt = '';
    let hasOrigBackup = false;
    let hasWordReport = false;

    await withSSH(async (ssh) => {
      const d1 = await execSSH(
        ssh,
        `cat ${bashQuote(`${tdir}/${targetName}_ultimate_af3_full_report_dashboard.csv`)} 2>/dev/null || true`
      );
      dashboardCsv = d1.out;

      const d2 = await execSSH(
        ssh,
        `cat ${bashQuote(`${tdir}/${targetName}_top_dreamteam_report.csv`)} 2>/dev/null || true`
      );
      dreamteamCsv = d2.out;

      const d3 = await execSSH(
        ssh,
        `cat ${bashQuote(`${tdir}/stage1_antibody_analysis_report_final.txt`)} 2>/dev/null || true`
      );
      reportTxt = d3.out;

      const d4 = await execSSH(
        ssh,
        `([ -s ${bashQuote(`${tdir}/${targetName}_top_dreamteam_report.orig.csv`)} ] && echo "ORIG_OK" || true); ([ -s ${bashQuote(`${tdir}/${targetName}_Humanization_Report.docx`)} ] || [ -s ${bashQuote(`${tdir}/${targetName}_antibody_humanization_report.docx`)} ] && echo "DOCX_OK" || true)`
      );
      hasOrigBackup = d4.out.includes('ORIG_OK');
      hasWordReport = d4.out.includes('DOCX_OK');
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ dashboardCsv, dreamteamCsv, reportTxt, hasOrigBackup, hasWordReport });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== Curated Dreamteam CSV -> Regenerate Word Report (18 Script) ====================

app.post('/api/jobs/:batchId/regenerate-word/:targetName', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const targetName = assertSafeIdentifier(req.params.targetName, 'targetName');
    const { remoteBasePath, toolchain, csvContent, fastaContent, syncFasta } = req.body as {
      remoteBasePath: string;
      toolchain: ToolchainSettings;
      csvContent: string;
      fastaContent?: string;
      syncFasta?: boolean;
    };

    if (!csvContent || typeof csvContent !== 'string' || !csvContent.trim()) {
      return res.status(400).json({ error: '删减后的 CSV 内容不能为空' });
    }

    const safeRemoteBase = assertSafeRemotePath(remoteBasePath, 'remoteBasePath');
    const safeScriptDir = assertSafeRemotePath(toolchain?.scriptDir || '', 'scriptDir');
    const safeCondaProfile = assertSafeRemotePath(toolchain?.condaProfile || '', 'condaProfile');
    const safeEnvAntibody = assertSafeIdentifier(toolchain?.envAntibody || 'antibody', 'envAntibody');
    const safeImgtDir = assertSafeRemotePath(toolchain?.imgtDbDir || '', 'imgtDbDir');

    const tdir = `${safeRemoteBase}/jobs/${batchId}/Targets/${targetName}`;
    const csvPath = `${tdir}/${targetName}_top_dreamteam_report.csv`;
    const origCsvPath = `${tdir}/${targetName}_top_dreamteam_report.orig.csv`;
    const fastaPath = `${tdir}/${targetName}_top_dreamteam_for_synthesis.fasta`;
    const origFastaPath = `${tdir}/${targetName}_top_dreamteam_for_synthesis.orig.fasta`;
    const reportTxtPath = `${tdir}/stage1_antibody_analysis_report_final.txt`;
    const outputDocxPath = `${tdir}/${targetName}_Humanization_Report.docx`;

    let runOutput = '';

    await withSSH(async (ssh) => {
      const checkDir = await execSSH(ssh, `[ -d ${bashQuote(tdir)} ] && echo "OK" || echo "MISSING"`);
      if (checkDir.out.trim() !== 'OK') {
        throw new Error(`远程靶点目录不存在: ${targetName}`);
      }

      // Preserve original _top_dreamteam_report.csv once before first overwrite
      await execSSH(
        ssh,
        `[ -s ${bashQuote(origCsvPath)} ] || ( [ -s ${bashQuote(csvPath)} ] && cp ${bashQuote(csvPath)} ${bashQuote(origCsvPath)} || true )`
      );
      await uploadContentViaSsh(ssh, csvPath, csvContent);

      if (syncFasta && fastaContent && fastaContent.trim()) {
        await execSSH(
          ssh,
          `[ -s ${bashQuote(origFastaPath)} ] || ( [ -s ${bashQuote(fastaPath)} ] && cp ${bashQuote(fastaPath)} ${bashQuote(origFastaPath)} || true )`
        );
        await uploadContentViaSsh(ssh, fastaPath, fastaContent);
      }

      // Run 18_generate_word_report.py synchronously (typically completes in 3-15 seconds)
      const regenCmd = [
        `set -e`,
        `cd ${bashQuote(tdir)}`,
        `SCRIPT_DIR=${bashQuote(safeScriptDir)}`,
        `CONDA_PROFILE=${bashQuote(safeCondaProfile)}`,
        `ENV_ANTIBODY=${bashQuote(safeEnvAntibody)}`,
        `IMGT_DB_DIR=${bashQuote(safeImgtDir)}`,
        `if [ -f "./pipeline.env" ]; then source "./pipeline.env"; fi`,
        `source "$CONDA_PROFILE"`,
        `conda activate "$ENV_ANTIBODY"`,
        `python "$SCRIPT_DIR/18_generate_word_report.py" --csv_file ${bashQuote(csvPath)} --report_txt ${bashQuote(reportTxtPath)} --imgt_dir "$IMGT_DB_DIR" --output_docx ${bashQuote(outputDocxPath)}`,
        `[ -s ${bashQuote(outputDocxPath)} ] || { echo "ERROR: Word output file empty or missing" >&2; exit 1; }`,
      ].join(' && ');

      const result = await execSSH(ssh, regenCmd);
      runOutput = `${result.out}\n${result.errOut}`.trim();
      if (result.code !== 0) {
        throw new Error(`重新生成 Word 报告失败 (code=${result.code}): ${runOutput.slice(-600)}`);
      }
    });

    res.json({
      success: true,
      outputDocx: `${targetName}_Humanization_Report.docx`,
      log: runOutput,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || '重新生成 Word 报告失败' });
  }
});

app.post('/api/jobs/:batchId/restore-dreamteam/:targetName', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const targetName = assertSafeIdentifier(req.params.targetName, 'targetName');
    const safeRemoteBase = assertSafeRemotePath(req.body?.remoteBasePath || '', 'remoteBasePath');
    const tdir = `${safeRemoteBase}/jobs/${batchId}/Targets/${targetName}`;
    const csvPath = `${tdir}/${targetName}_top_dreamteam_report.csv`;
    const origCsvPath = `${tdir}/${targetName}_top_dreamteam_report.orig.csv`;
    const fastaPath = `${tdir}/${targetName}_top_dreamteam_for_synthesis.fasta`;
    const origFastaPath = `${tdir}/${targetName}_top_dreamteam_for_synthesis.orig.fasta`;

    await withSSH(async (ssh) => {
      const check = await execSSH(ssh, `[ -s ${bashQuote(origCsvPath)} ] && echo "YES" || echo "NO"`);
      if (check.out.trim() !== 'YES') {
        throw new Error('未找到原始备份文件 (.orig.csv)');
      }
      await execSSH(ssh, `cp ${bashQuote(origCsvPath)} ${bashQuote(csvPath)}`);
      await execSSH(ssh, `[ -s ${bashQuote(origFastaPath)} ] && cp ${bashQuote(origFastaPath)} ${bashQuote(fastaPath)} || true`);
    });

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || '恢复原始名单失败' });
  }
});

// ==================== Streaming Downloads (Single Target & Batch Deliverables Bundle) ====================

app.get('/api/jobs/:batchId/download/:targetName', async (req, res) => {
  try {
    req.setTimeout(0);
    res.setTimeout(0);
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const targetName = assertSafeIdentifier(req.params.targetName, 'targetName');
    const safeRemoteBase = assertSafeRemotePath(String(req.query.remoteBasePath || ''), 'remoteBasePath');
    const downloadType = String(req.query.type || 'results');
    const tdir = `${safeRemoteBase}/jobs/${batchId}/Targets/${targetName}`;

    await withSSH(async (ssh) => {
      if (downloadType === 'docx') {
        const primary = `${tdir}/${targetName}_Humanization_Report.docx`;
        const fallback = `${tdir}/${targetName}_antibody_humanization_report.docx`;
        const check = await execSSH(
          ssh,
          `if [ -s ${bashQuote(primary)} ]; then echo ${bashQuote(primary)}; elif [ -s ${bashQuote(fallback)} ]; then echo ${bashQuote(fallback)}; fi`
        );
        const targetFile = check.out.trim();
        if (!targetFile) {
          res.status(404).send('Word 报告尚未生成');
          return;
        }
        res.setHeader('Content-Disposition', `attachment; filename="${targetName}_Humanization_Report.docx"`);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
        res.setHeader('Cache-Control', 'no-store');
        res.flushHeaders();
        await new Promise<void>((resolve, reject) => {
          ssh.exec(`cat ${bashQuote(targetFile)}`, (err, stream) => {
            if (err) return reject(err);
            stream.pipe(res);
            stream.on('close', () => resolve());
            stream.on('error', reject);
          });
        });
        return;
      }

      if (downloadType === 'dreamteam_csv' || downloadType === 'dashboard_csv') {
        const fileName =
          downloadType === 'dreamteam_csv'
            ? `${targetName}_top_dreamteam_report.csv`
            : `${targetName}_ultimate_af3_full_report_dashboard.csv`;
        const csvFilePath = `${tdir}/${fileName}`;
        const check = await execSSH(ssh, `[ -s ${bashQuote(csvFilePath)} ] && echo "YES" || echo "NO"`);
        if (check.out.trim() !== 'YES') {
          res.status(404).send(`文件 ${fileName} 尚未生成`);
          return;
        }
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.flushHeaders();
        await new Promise<void>((resolve, reject) => {
          ssh.exec(`cat ${bashQuote(csvFilePath)}`, (err, stream) => {
            if (err) return reject(err);
            stream.pipe(res);
            stream.on('close', () => resolve());
            stream.on('error', reject);
          });
        });
        return;
      }

      if (downloadType === 'fasta') {
        const fastaPath = `${tdir}/${targetName}_top_dreamteam_for_synthesis.fasta`;
        res.setHeader('Content-Disposition', `attachment; filename="${targetName}_top_dreamteam_for_synthesis.fasta"`);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.flushHeaders();
        await new Promise<void>((resolve, reject) => {
          ssh.exec(`cat ${bashQuote(fastaPath)}`, (err, stream) => {
            if (err) return reject(err);
            stream.pipe(res);
            stream.on('close', () => resolve());
            stream.on('error', reject);
          });
        });
        return;
      }

      const suffix = downloadType === 'all' ? 'all' : 'deliverables';
      res.setHeader('Content-Disposition', `attachment; filename="${targetName}_${suffix}.tar.gz"`);
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Cache-Control', 'no-store');
      res.flushHeaders();

      const tarCmd =
        downloadType === 'all'
          ? `cd ${bashQuote(tdir)} && tar -czf - .`
          : `cd ${bashQuote(tdir)} && LIST=$(mktemp) && find . -maxdepth 2 -type f \\( -name "*.docx" -o -name "*_dashboard.csv" -o -name "*_top_dreamteam*" -o -name "*_ultimate_af3_full_report.csv" -o -name "pipeline.env" \\) > "$LIST" && tar -czf - -T "$LIST" && rm -f "$LIST"`;

      await new Promise<void>((resolve, reject) => {
        ssh.exec(tarCmd, (err, stream) => {
          if (err) return reject(err);
          stream.pipe(res);
          stream.on('close', () => resolve());
          stream.on('error', reject);
        });
      });
    });
  } catch (error: any) {
    if (!res.headersSent) res.status(500).send(error.message);
  }
});

app.get('/api/jobs/:batchId/download', async (req, res) => {
  try {
    req.setTimeout(0);
    res.setTimeout(0);
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const safeRemoteBase = assertSafeRemotePath(String(req.query.remoteBasePath || ''), 'remoteBasePath');
    const downloadType = String(req.query.type || 'deliverables');
    const batchPath = `${safeRemoteBase}/jobs/${batchId}`;

    await withSSH(async (ssh) => {
      const check = await execSSH(ssh, `[ -d ${bashQuote(batchPath)} ] && echo "YES" || echo "NO"`);
      if (check.out.trim() !== 'YES') {
        res.status(404).send('批次目录不存在');
        return;
      }

      const suffix = downloadType === 'all' ? 'all' : 'deliverables';
      res.setHeader('Content-Disposition', `attachment; filename="${batchId}_${suffix}.tar.gz"`);
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Cache-Control', 'no-store');
      res.flushHeaders();

      const tarCmd =
        downloadType === 'all'
          ? `cd ${bashQuote(batchPath)} && tar -czf - .`
          : `cd ${bashQuote(batchPath)} && LIST=$(mktemp) && find . -maxdepth 3 -type f \\( -name "*.docx" -o -name "*_top_dreamteam_for_synthesis.fasta" -o -name "*_top_dreamteam_report.csv" -o -name "*_dashboard.csv" -o -name "batch_manifest.json" \\) > "$LIST" && tar -czf - -T "$LIST" && rm -f "$LIST"`;

      await new Promise<void>((resolve, reject) => {
        ssh.exec(tarCmd, (err, stream) => {
          if (err) return reject(err);
          stream.pipe(res);
          stream.on('close', () => resolve());
          stream.on('error', reject);
        });
      });
    });
  } catch (error: any) {
    if (!res.headersSent) res.status(500).send(error.message);
  }
});

// ==================== Remote Word (.docx) Online Preview & PDB Superposition ====================

function sanitizePdbFilename(raw?: string): string | null {
  if (!raw) return null;
  const base = raw.split(/[/\\]/).pop()?.trim() || '';
  if (!base || base.includes('..') || !/^[A-Za-z0-9._-]+\.pdb$/i.test(base)) {
    return null;
  }
  return base;
}

app.get('/api/jobs/:batchId/word-preview/:targetName', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const targetName = assertSafeIdentifier(req.params.targetName, 'targetName');
    const safeRemoteBase = assertSafeRemotePath(String(req.query.remoteBasePath || ''), 'remoteBasePath');
    const tdir = `${safeRemoteBase}/jobs/${batchId}/Targets/${targetName}`;

    const primary = `${tdir}/${targetName}_Humanization_Report.docx`;
    const fallback = `${tdir}/${targetName}_antibody_humanization_report.docx`;

    let b64 = '';
    let resolvedFileName = `${targetName}_Humanization_Report.docx`;

    await withSSH(async (ssh) => {
      const check = await execSSH(
        ssh,
        `if [ -s ${bashQuote(primary)} ]; then echo ${bashQuote(primary)}; elif [ -s ${bashQuote(fallback)} ]; then echo ${bashQuote(fallback)}; fi`
      );
      const targetFile = check.out.trim();
      if (!targetFile) {
        throw new Error('WORD_NOT_FOUND');
      }
      resolvedFileName = path.posix.basename(targetFile);
      const readRes = await execSSH(ssh, `base64 ${bashQuote(targetFile)} | tr -d '\\n'`);
      if (readRes.code !== 0 || !readRes.out.trim()) {
        throw new Error('读取远程 Word 报告失败');
      }
      b64 = readRes.out.trim();
    });

    const buf = Buffer.from(b64, 'base64');
    const doc = await parseDocxBuffer(buf, resolvedFileName);
    res.setHeader('Cache-Control', 'no-store');
    res.json(doc);
  } catch (error: any) {
    if (error.message === 'WORD_NOT_FOUND') {
      return res.status(404).json({ error: '远程 Word 报告尚未生成' });
    }
    res.status(500).json({ error: error.message || '解析远程 Word 报告失败' });
  }
});

app.get('/api/jobs/:batchId/pdb/:targetName', async (req, res) => {
  try {
    const batchId = assertSafeIdentifier(req.params.batchId, 'batchId');
    const targetName = assertSafeIdentifier(req.params.targetName, 'targetName');
    const safeRemoteBase = assertSafeRemotePath(String(req.query.remoteBasePath || ''), 'remoteBasePath');
    const tdir = `${safeRemoteBase}/jobs/${batchId}/Targets/${targetName}`;

    const predictFile = sanitizePdbFilename(String(req.query.predictFile || ''));
    const templateFile = sanitizePdbFilename(String(req.query.templateFile || ''));
    const rawCleanNo = String(req.query.cleanNo || '').replace(/[^0-9]/g, '').slice(0, 12);

    const stageDirs = ['stage3_af3_final_pdb', 'stage2_af3_final_pdb', 'stage1_af3_final_pdb'];

    let parentalPdb = '';
    let candidatePdb = '';
    let parentalFile = '';
    let candidateFile = '';
    let sourceStage = '';

    await withSSH(async (ssh) => {
      // Find Parental PDB inside stage3 -> stage2 -> stage1
      const findParentalLines: string[] = [];
      for (const sd of stageDirs) {
        if (templateFile) {
          findParentalLines.push(`[ -s ${bashQuote(`${tdir}/${sd}/${templateFile}`)} ] && echo "${sd}/${templateFile}"`);
        }
        findParentalLines.push(
          `ls ${bashQuote(`${tdir}/${sd}`)}/*Parental_Murine*.pdb 2>/dev/null | head -n 1 | sed "s|^${tdir}/||"`
        );
      }
      const pCheck = await execSSH(
        ssh,
        `for p in $( (${findParentalLines.join('; ')}) | grep -E '\\.pdb$' | head -n 1 ); do echo "$p"; done`
      );
      const pRel = pCheck.out.trim();
      if (!pRel || pRel.includes('..')) {
        throw new Error('远程靶点目录中未找到 Parental_Murine 模板 PDB');
      }

      // Find Candidate PDB inside stage3 -> stage2 -> stage1
      const findCandLines: string[] = [];
      for (const sd of stageDirs) {
        if (predictFile) {
          findCandLines.push(`[ -s ${bashQuote(`${tdir}/${sd}/${predictFile}`)} ] && echo "${sd}/${predictFile}"`);
        }
        if (rawCleanNo) {
          findCandLines.push(
            `ls ${bashQuote(`${tdir}/${sd}`)}/${rawCleanNo}_*.pdb 2>/dev/null | head -n 1 | sed "s|^${tdir}/||"`
          );
        }
      }
      const cCheck = await execSSH(
        ssh,
        `for p in $( (${findCandLines.join('; ')}) | grep -E '\\.pdb$' | head -n 1 ); do echo "$p"; done`
      );
      const cRel = cCheck.out.trim();
      if (!cRel || cRel.includes('..')) {
        throw new Error('远程靶点目录中未找到对应候选体的 PDB 结构文件');
      }

      const [pStage, pBase] = pRel.split('/');
      const [cStage, cBase] = cRel.split('/');
      if (!stageDirs.includes(pStage) || !stageDirs.includes(cStage)) {
        throw new Error('PDB 路径超出允许的 stage 目录范围');
      }
      const safePBase = sanitizePdbFilename(pBase);
      const safeCBase = sanitizePdbFilename(cBase);
      if (!safePBase || !safeCBase) {
        throw new Error('无效的 PDB 文件名');
      }

      parentalFile = safePBase;
      candidateFile = safeCBase;
      sourceStage = cStage;

      const pRead = await execSSH(ssh, `cat ${bashQuote(`${tdir}/${pStage}/${safePBase}`)}`);
      parentalPdb = pRead.out;
      if (pStage === cStage && safePBase === safeCBase) {
        candidatePdb = parentalPdb;
      } else {
        const cRead = await execSSH(ssh, `cat ${bashQuote(`${tdir}/${cStage}/${safeCBase}`)}`);
        candidatePdb = cRead.out;
      }
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      parentalPdb,
      candidatePdb,
      parentalFile,
      candidateFile,
      sourceStage,
      isApproximateDemo: false,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || '读取远程 PDB 结构失败' });
  }
});

// ==================== Built-in Demo Dataset (0001_TS607_Ab18_Mask_VH3_VL3) ====================

const DEMO_TARGET_PREFIX = '0001_TS607_Ab18_Mask_VH3_VL3';
const DEMO_TARGET_DIR = path.resolve(serverDir, 'demo_data', DEMO_TARGET_PREFIX);
const DEMO_PDB_DIR = path.resolve(DEMO_TARGET_DIR, 'stage1_af3_final_pdb');

function readConfinedFile(baseDir: string, fileName: string): Buffer | null {
  if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    return null;
  }
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return fs.readFileSync(resolved);
}

app.get('/api/demo/results', (_req, res) => {
  try {
    if (!fs.existsSync(DEMO_TARGET_DIR)) {
      return res.status(404).json({ error: '内置示例数据集未就绪' });
    }
    const dreamteamBuf = readConfinedFile(DEMO_TARGET_DIR, `${DEMO_TARGET_PREFIX}_top_dreamteam_report.csv`);
    const dashboardBuf = readConfinedFile(
      DEMO_TARGET_DIR,
      `${DEMO_TARGET_PREFIX}_ultimate_af3_full_report_dashboard.csv`
    );
    const reportBuf = readConfinedFile(DEMO_TARGET_DIR, 'stage1_antibody_analysis_report_final.txt');
    const hasWordReport = fs.existsSync(
      path.resolve(DEMO_TARGET_DIR, `${DEMO_TARGET_PREFIX}_Humanization_Report.docx`)
    );

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      targetPrefix: DEMO_TARGET_PREFIX,
      antibodyType: 'VHVL',
      dreamteamCsv: dreamteamBuf ? dreamteamBuf.toString('utf-8') : '',
      dashboardCsv: dashboardBuf ? dashboardBuf.toString('utf-8') : '',
      reportTxt: reportBuf ? reportBuf.toString('utf-8') : '',
      hasOrigBackup: false,
      hasWordReport,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || '加载示例数据失败' });
  }
});

app.get('/api/demo/word-preview', async (_req, res) => {
  try {
    const fileName = `${DEMO_TARGET_PREFIX}_Humanization_Report.docx`;
    const buf = readConfinedFile(DEMO_TARGET_DIR, fileName);
    if (!buf) {
      return res.status(404).json({ error: '示例 Word 报告不存在' });
    }
    const doc = await parseDocxBuffer(buf, fileName);
    res.setHeader('Cache-Control', 'no-store');
    res.json(doc);
  } catch (error: any) {
    res.status(500).json({ error: error.message || '解析示例 Word 报告失败' });
  }
});

app.get('/api/demo/pdb', (req, res) => {
  try {
    if (!fs.existsSync(DEMO_PDB_DIR)) {
      return res.status(404).json({ error: '示例 PDB 目录不存在' });
    }
    const availableFiles = fs
      .readdirSync(DEMO_PDB_DIR)
      .filter((f) => /^[A-Za-z0-9._-]+\.pdb$/i.test(f))
      .sort();

    const parentalFile =
      availableFiles.find((f) => f.includes('Parental_Murine')) || availableFiles[0];
    if (!parentalFile) {
      return res.status(404).json({ error: '示例目录中无可用 PDB 文件' });
    }

    const reqPredict = sanitizePdbFilename(String(req.query.predictFile || ''));
    const reqCleanNo = String(req.query.cleanNo || '').replace(/[^0-9]/g, '').slice(0, 12);
    const reqName = String(req.query.candidateName || '').trim();

    let candidateFile: string | undefined;
    let isApproximateDemo = false;
    let demoNote = '';

    // 1. Exact filename match
    if (reqPredict && availableFiles.includes(reqPredict)) {
      candidateFile = reqPredict;
    }
    // 2. CleanNo prefix match
    if (!candidateFile && reqCleanNo) {
      candidateFile = availableFiles.find((f) => f.startsWith(`${reqCleanNo}_`));
    }
    // 3. Name match (e.g. Parental_Murine or Humanized_Original)
    if (!candidateFile && reqName) {
      if (reqName.endsWith('Parental_Murine')) {
        candidateFile = parentalFile;
      } else if (reqName.endsWith('VH_Humanized_Original_VL_Humanized_Original')) {
        candidateFile = availableFiles.find((f) =>
          f.includes('VH_Humanized_Original_VL_Humanized_Original')
        );
      }
    }
    // 4. Demo fallback for Stage 3 multi-point Dreamteam variants (result.zip only packed stage1_af3_final_pdb)
    if (!candidateFile) {
      isApproximateDemo = true;
      // Pick best shared back-mutation PDB from Stage 1 (e.g., A97L or L45F or I2V)
      const mutTokens = reqName.match(/[A-Z]\d+[A-Z]/g) || [];
      for (const tok of ['A97L', 'L45F', 'G49A', 'I2V', ...mutTokens]) {
        const hit = availableFiles.find((f) => f.includes(`_${tok}_`) || f.includes(`_${tok}.pdb`));
        if (hit) {
          candidateFile = hit;
          break;
        }
      }
      if (!candidateFile) {
        candidateFile =
          availableFiles.find((f) => f.includes('VH_A97L')) ||
          availableFiles.find((f) => f.includes('Humanized_Original')) ||
          parentalFile;
      }
      demoNote = `Demo Mode: 示例压缩包仅包含 Stage 1 单点突变 PDB，当前以共享核心回复突变（${candidateFile}）展示叠合效果；连接远程 HPC 服务器时将自动加载 Stage 3 精确多点突变 PDB。`;
    }

    const pBuf = readConfinedFile(DEMO_PDB_DIR, parentalFile);
    const cBuf = readConfinedFile(DEMO_PDB_DIR, candidateFile);
    if (!pBuf || !cBuf) {
      return res.status(404).json({ error: '读取示例 PDB 文件失败' });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      parentalPdb: pBuf.toString('utf-8'),
      candidatePdb: cBuf.toString('utf-8'),
      parentalFile,
      candidateFile,
      sourceStage: 'stage1_af3_final_pdb',
      isApproximateDemo,
      demoNote,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || '加载示例 PDB 失败' });
  }
});

app.get('/api/demo/download/:type', (req, res) => {
  try {
    const fileType = String(req.params.type || '');
    const map: Record<string, { fileName: string; contentType: string }> = {
      docx: {
        fileName: `${DEMO_TARGET_PREFIX}_Humanization_Report.docx`,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
      dreamteam_csv: {
        fileName: `${DEMO_TARGET_PREFIX}_top_dreamteam_report.csv`,
        contentType: 'text/csv; charset=utf-8',
      },
      dashboard_csv: {
        fileName: `${DEMO_TARGET_PREFIX}_ultimate_af3_full_report_dashboard.csv`,
        contentType: 'text/csv; charset=utf-8',
      },
      fasta: {
        fileName: `${DEMO_TARGET_PREFIX}_top_dreamteam_for_synthesis.fasta`,
        contentType: 'text/plain; charset=utf-8',
      },
    };

    const entry = map[fileType];
    if (!entry) {
      return res.status(400).send('不支持的示例下载类型');
    }
    const buf = readConfinedFile(DEMO_TARGET_DIR, entry.fileName);
    if (!buf) {
      return res.status(404).send('示例文件不存在');
    }
    res.setHeader('Content-Disposition', `attachment; filename="${entry.fileName}"`);
    res.setHeader('Content-Type', entry.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (error: any) {
    res.status(500).send(error.message || '下载示例文件失败');
  }
});

// ==================== Vite Dev / Production Server ====================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(serverDir, 'dist');
    app.use(express.static(distPath));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AbHumanize Studio server running on http://localhost:${PORT}`);
  });
}

startServer();
