import React, { useMemo } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Gavel,
  Loader2,
  Play,
  RotateCw,
  Settings2,
  Square,
} from 'lucide-react';
import { getEffectiveJudgeModel } from '../../services/judgeService';
import { useEvalStore } from '../../store/useEvalStore';

export const RunProgressBar: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);
  const isDemoMode = useEvalStore((s) => s.isDemoMode);
  const apiSettings = useEvalStore((s) => s.apiSettings);
  const batchRun = useEvalStore((s) => s.batchRun);

  const startBatchEval = useEvalStore((s) => s.startBatchEval);
  const stopBatchEval = useEvalStore((s) => s.stopBatchEval);
  const retryAllFailedEval = useEvalStore((s) => s.retryAllFailedEval);
  const setSettingsOpen = useEvalStore((s) => s.setSettingsOpen);

  const hasApiKey = apiSettings.apiKey.trim().length > 0;
  const effectiveJudgeModel = getEffectiveJudgeModel(apiSettings);

  // 实时统计所有用例 A/B 双版本的生成与打分阶段状态
  const stats = useMemo(() => {
    const totalCases = cases.length;
    const totalRequests = totalCases * 2;
    let fullyScoredRequests = 0;
    let unscoredGeneratedRequests = 0;
    let runErrorRequests = 0;
    let judgeErrorRequests = 0;
    let runningRequests = 0;
    let judgingRequests = 0;
    let completedCases = 0;

    for (const c of cases) {
      const rec = records[c.id];
      if (!rec) continue;

      for (const v of [rec.variantA, rec.variantB]) {
        if (v.status === 'running') runningRequests += 1;
        else if (v.status === 'judging') judgingRequests += 1;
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

    const totalErrors = runErrorRequests + judgeErrorRequests;
    const finishedRequests = fullyScoredRequests + totalErrors;
    const actionableRetryCount = totalRequests - fullyScoredRequests;

    const progressDenominator =
      batchRun.isRunning && batchRun.totalTasks > 0
        ? batchRun.totalTasks
        : totalRequests;
    const progressNumerator =
      batchRun.isRunning && batchRun.totalTasks > 0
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
      totalErrors,
      runningRequests,
      judgingRequests,
      finishedRequests,
      actionableRetryCount,
      progressNumerator,
      progressDenominator,
      percent,
    };
  }, [cases, records, batchRun]);

  const showProgressPanel =
    batchRun.isRunning ||
    batchRun.wasStopped ||
    (!isDemoMode &&
      (stats.finishedRequests > 0 || stats.unscoredGeneratedRequests > 0));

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

  return (
    <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
              被测：<strong className="font-mono">{apiSettings.targetModel}</strong>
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
              （尚未填写 API Key，点击「开始评测」将自动打开配置框）
            </span>
          )}
        </div>

        {/* 右侧操作按钮组 */}
        <div className="flex flex-wrap items-center gap-2">
          {!batchRun.isRunning &&
            !isDemoMode &&
            (stats.finishedRequests > 0 || stats.unscoredGeneratedRequests > 0) &&
            stats.actionableRetryCount > 0 && (
              <button
                type="button"
                onClick={() => void retryAllFailedEval()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 shadow-sm transition hover:bg-amber-100"
                title="已生成输出的条目将仅补跑裁判打分，生成失败或未跑的条目将执行完整跑测"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>补跑未完成/失败项 ({stats.actionableRetryCount})</span>
              </button>
            )}

          {batchRun.isRunning ? (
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
              onClick={() => void startBatchEval()}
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
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-medium text-slate-800">
              {batchRun.isRunning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  <span>{renderRunningStageText()}</span>
                </>
              ) : batchRun.wasStopped ? (
                <>
                  <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                  <span className="text-amber-800">评测已手动停止</span>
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

            <div className="flex flex-wrap items-center gap-2.5 font-mono text-xs">
              <span className="text-slate-600">
                已完成：
                <strong className="text-slate-900">
                  {stats.progressNumerator} / {stats.progressDenominator}
                </strong>
              </span>
              <span className="text-slate-500">
                （用例 {stats.completedCases} / {stats.totalCases}）
              </span>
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

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                batchRun.isRunning
                  ? stats.judgingRequests > 0 && stats.runningRequests === 0
                    ? 'bg-violet-600'
                    : 'bg-indigo-600'
                  : batchRun.wasStopped
                  ? 'bg-amber-500'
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
