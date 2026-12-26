import React, { useMemo } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Gavel,
  Loader2,
  PauseCircle,
  Play,
  RotateCw,
  Settings2,
  Square,
} from 'lucide-react';
import { getEffectiveJudgeModel } from '../../services/judgeService';
import { useEvalStore } from '../../store/useEvalStore';
import { getEffectiveVariantModel } from '../../utils/assertions';

export const RunProgressBar: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);
  const isDemoMode = useEvalStore((s) => s.isDemoMode);
  const promptA = useEvalStore((s) => s.promptA);
  const promptB = useEvalStore((s) => s.promptB);
  const apiSettings = useEvalStore((s) => s.apiSettings);
  const batchRun = useEvalStore((s) => s.batchRun);

  const startBatchEval = useEvalStore((s) => s.startBatchEval);
  const stopBatchEval = useEvalStore((s) => s.stopBatchEval);
  const retryAllFailedEval = useEvalStore((s) => s.retryAllFailedEval);
  const setSettingsOpen = useEvalStore((s) => s.setSettingsOpen);
  const openConfirmDialog = useEvalStore((s) => s.openConfirmDialog);

  const hasApiKey = apiSettings.apiKey.trim().length > 0;
  const effectiveJudgeModel = getEffectiveJudgeModel(apiSettings);
  const modelA = getEffectiveVariantModel(promptA, apiSettings);
  const modelB = getEffectiveVariantModel(promptB, apiSettings);
  const modelLabel =
    modelA === modelB ? modelA : `A:${modelA} vs B:${modelB}`;

  // 实时统计所有用例 A/B 双版本的生成、打分、主动停止与真实失败状态
  const stats = useMemo(() => {
    const totalCases = cases.length;
    const totalRequests = totalCases * 2;
    let fullyScoredRequests = 0;
    let unscoredGeneratedRequests = 0;
    let runErrorRequests = 0;
    let judgeErrorRequests = 0;
    let cancelledRequests = 0;
    let runningRequests = 0;
    let judgingRequests = 0;
    let completedCases = 0;
    let calibratedRequests = 0;
    let hasNonIdleData = false;

    for (const c of cases) {
      const rec = records[c.id];
      if (!rec) continue;

      for (const v of [rec.variantA, rec.variantB]) {
        if (v.status !== 'idle') hasNonIdleData = true;
        if (v.isCalibrated) calibratedRequests += 1;

        if (v.status === 'running') runningRequests += 1;
        else if (v.status === 'judging') judgingRequests += 1;
        else if (v.status === 'cancelled') cancelledRequests += 1;
        else if (v.status === 'run_error') runErrorRequests += 1;
        else if (v.status === 'judge_parse_error') judgeErrorRequests += 1;
        else if (v.status === 'success') {
          if (v.score !== null) fullyScoredRequests += 1;
          else unscoredGeneratedRequests += 1;
        }
      }

      const aTerminal =
        (rec.variantA.status === 'success' && rec.variantA.score !== null) ||
        rec.variantA.status === 'run_error' ||
        rec.variantA.status === 'judge_parse_error';
      const bTerminal =
        (rec.variantB.status === 'success' && rec.variantB.score !== null) ||
        rec.variantB.status === 'run_error' ||
        rec.variantB.status === 'judge_parse_error';

      if (aTerminal && bTerminal) {
        completedCases += 1;
      }
    }

    // 真实失败数不包含主动停止（cancelled）
    const totalErrors = runErrorRequests + judgeErrorRequests;
    const finishedRequests = fullyScoredRequests + totalErrors;
    const actionableRetryCount = totalRequests - fullyScoredRequests;

    // 保持批次运行中与点击「停止评测」后的进度分母/分子一致，消除停止瞬间的进度百分比跳变
    const useBatchWindow =
      (batchRun.isRunning || batchRun.wasStopped) && batchRun.totalTasks > 0;
    const progressDenominator = useBatchWindow
      ? batchRun.totalTasks
      : totalRequests;
    const progressNumerator = useBatchWindow
      ? batchRun.completedTasks
      : finishedRequests;

    const percent =
      progressDenominator > 0
        ? Math.min(100, Math.round((progressNumerator / progressDenominator) * 100))
        : 0;

    return {
      totalCases,
      completedCases,
      totalRequests,
      fullyScoredRequests,
      unscoredGeneratedRequests,
      runErrorRequests,
      judgeErrorRequests,
      cancelledRequests,
      totalErrors,
      runningRequests,
      judgingRequests,
      finishedRequests,
      actionableRetryCount,
      calibratedRequests,
      hasNonIdleData,
      progressNumerator,
      progressDenominator,
      percent,
    };
  }, [cases, records, batchRun]);

  const isAnyTaskInFlight =
    batchRun.isRunning || stats.runningRequests > 0 || stats.judgingRequests > 0;

  const showProgressPanel =
    batchRun.isRunning ||
    batchRun.wasStopped ||
    stats.runningRequests > 0 ||
    stats.judgingRequests > 0 ||
    (!isDemoMode &&
      (stats.finishedRequests > 0 ||
        stats.cancelledRequests > 0 ||
        stats.unscoredGeneratedRequests > 0));

  const renderRunningStageText = () => {
    if (stats.runningRequests > 0 && stats.judgingRequests > 0) {
      return `流水线并发执行中：模型生成中 (${stats.runningRequests}) → 裁判打分中 (${stats.judgingRequests})`;
    }
    if (stats.judgingRequests > 0) {
      return `当前阶段：裁判打分中（${stats.judgingRequests} 项正在调用 ${effectiveJudgeModel} 评判）`;
    }
    if (stats.runningRequests > 0) {
      return `当前阶段：模型生成中（${stats.runningRequests} 项正在调用 ${apiSettings.targetModel}）`;
    }
    return '正在调度评测流水线...';
  };

  const handleStartEvalClick = () => {
    if (!hasApiKey) {
      void startBatchEval();
      return;
    }

    // 若当前已有跑测产出或人工校准记录，二次确认防止误触清空
    if (stats.hasNonIdleData) {
      const calibNotice =
        stats.calibratedRequests > 0
          ? `（包含 ${stats.calibratedRequests} 项人工校准评分）`
          : '';
      openConfirmDialog({
        title: '确认开始新一轮全量评测？',
        description: `重新全量跑测将清空当前列表中已有的模型输出与评分记录${calibNotice}，并按当前 A/B Prompt 配置重新请求接口。若仅需补跑失败或已停止条目，可使用旁边的「补跑未完成/失败项」。`,
        confirmLabel: '确认全量重跑',
        tone: 'primary',
        onConfirm: () => {
          void startBatchEval();
        },
      });
      return;
    }

    void startBatchEval();
  };

  return (
    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* 左侧模型与并发参数概览 */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700"
            title="点击修改被测模型、裁判模型或并发设置"
          >
            <Settings2 className="h-3.5 w-3.5 text-slate-400" />
            <span>
              被测：<strong className="font-mono">{modelLabel}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span className="inline-flex items-center gap-1">
              <Gavel className="h-3 w-3 text-indigo-500" />
              裁判：<strong className="font-mono">{effectiveJudgeModel}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>并发：{apiSettings.concurrency}</span>
          </button>

          {!hasApiKey && (
            <span className="text-[11px] text-amber-700">
              （尚未配置 API Key，点击「开始评测」将打开设置框）
            </span>
          )}
        </div>

        {/* 右侧操作按钮组 */}
        <div className="flex flex-wrap items-center gap-2">
          {!isAnyTaskInFlight &&
            !isDemoMode &&
            (stats.finishedRequests > 0 ||
              stats.cancelledRequests > 0 ||
              stats.unscoredGeneratedRequests > 0) &&
            stats.actionableRetryCount > 0 && (
              <button
                type="button"
                onClick={() => void retryAllFailedEval()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 shadow-sm transition hover:bg-amber-100"
                title="已生成输出的条目将仅补跑裁判打分，已停止/生成失败/待跑条目将按需继续执行"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>补跑未完成/失败项 ({stats.actionableRetryCount})</span>
              </button>
            )}

          {isAnyTaskInFlight ? (
            <button
              type="button"
              onClick={stopBatchEval}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>停止评测</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartEvalClick}
              disabled={cases.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>开始评测</span>
            </button>
          )}
        </div>
      </div>

      {/* 实时进度条与阶段反馈 */}
      {showProgressPanel && (
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-medium text-slate-800">
              {isAnyTaskInFlight ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  <span>{renderRunningStageText()}</span>
                </>
              ) : batchRun.wasStopped || stats.cancelledRequests > 0 ? (
                <>
                  <PauseCircle className="h-3.5 w-3.5 text-slate-600" />
                  <span className="text-slate-700">
                    评测已手动停止（已保留完成结果，可点击「补跑未完成/失败项」继续）
                  </span>
                </>
              ) : stats.totalErrors > 0 ? (
                <>
                  <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
                  <span>
                    评测结束（生成失败 {stats.runErrorRequests} 项，裁判解析失败{' '}
                    {stats.judgeErrorRequests} 项）
                  </span>
                </>
              ) : stats.unscoredGeneratedRequests > 0 ? (
                <>
                  <AlertCircle className="h-3.5 w-3.5 text-indigo-600" />
                  <span>
                    检测到 {stats.unscoredGeneratedRequests} 项已生成输出尚未打分，可点击「补跑未完成/失败项」直接完成打分
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-800">
                    全部 A/B 生成与 LLM-as-a-Judge 自动打分已完成
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
              <span className="text-slate-600">
                进度：
                <strong className="text-slate-900">
                  {stats.progressNumerator} / {stats.progressDenominator}
                </strong>
              </span>
              <span className="text-slate-500">
                （完结用例 {stats.completedCases} / {stats.totalCases}）
              </span>
              {stats.cancelledRequests > 0 && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  已停止 {stats.cancelledRequests}
                </span>
              )}
              {stats.runErrorRequests > 0 && (
                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
                  生成失败 {stats.runErrorRequests}
                </span>
              )}
              {stats.judgeErrorRequests > 0 && (
                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                  裁判解析失败 {stats.judgeErrorRequests}
                </span>
              )}
              <span className="font-semibold text-indigo-700">{stats.percent}%</span>
            </div>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isAnyTaskInFlight
                  ? stats.judgingRequests > 0 && stats.runningRequests === 0
                    ? 'bg-violet-600'
                    : 'bg-indigo-600'
                  : batchRun.wasStopped || stats.cancelledRequests > 0
                  ? 'bg-slate-500'
                  : stats.totalErrors > 0
                  ? 'bg-rose-500'
                  : 'bg-emerald-500'
              }`}
              style={{ width: `${stats.percent}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
