import React, { useMemo } from 'react';
import { Download, Filter } from 'lucide-react';
import { exportEvalReportCsv } from '../../services/fileIo';
import { useEvalStore } from '../../store/useEvalStore';
import { QuickFilterType } from '../../types/eval';
import { filterEvalCases, getTagDistribution } from '../../utils/metrics';

export const FilterToolbar: React.FC = () => {
  const cases = useEvalStore((s) => s.cases);
  const records = useEvalStore((s) => s.records);
  const quickFilter = useEvalStore((s) => s.quickFilter);
  const selectedTag = useEvalStore((s) => s.selectedTag);
  const setQuickFilter = useEvalStore((s) => s.setQuickFilter);
  const setSelectedTag = useEvalStore((s) => s.setSelectedTag);

  const tagOptions = useMemo(() => getTagDistribution(cases), [cases]);

  const filteredCases = useMemo(
    () => filterEvalCases(cases, records, quickFilter, selectedTag),
    [cases, records, quickFilter, selectedTag]
  );

  const counts = useMemo(() => {
    return {
      all: filterEvalCases(cases, records, 'all', selectedTag).length,
      badcase: filterEvalCases(cases, records, 'badcase', selectedTag).length,
      assertion_failed: filterEvalCases(
        cases,
        records,
        'assertion_failed',
        selectedTag
      ).length,
      b_better: filterEvalCases(cases, records, 'b_better', selectedTag).length,
      b_worse: filterEvalCases(cases, records, 'b_worse', selectedTag).length,
    };
  }, [cases, records, selectedTag]);

  const filterButtons: Array<{
    key: QuickFilterType;
    label: string;
    count: number;
    dotClass?: string;
  }> = [
    { key: 'all', label: '全部用例', count: counts.all },
    {
      key: 'badcase',
      label: 'Badcase',
      count: counts.badcase,
      dotClass: 'bg-rose-500',
    },
    {
      key: 'assertion_failed',
      label: '断言未通过',
      count: counts.assertion_failed,
      dotClass: 'bg-amber-500',
    },
    {
      key: 'b_better',
      label: 'B 优于 A',
      count: counts.b_better,
      dotClass: 'bg-emerald-500',
    },
    {
      key: 'b_worse',
      label: 'B 劣于 A',
      count: counts.b_worse,
      dotClass: 'bg-rose-400',
    },
  ];

  const isFiltered = quickFilter !== 'all' || selectedTag !== 'ALL';

  const handleExportAll = () => {
    if (cases.length === 0) return;
    exportEvalReportCsv({
      cases,
      records,
      scopeLabel: 'all',
    });
  };

  const handleExportFiltered = () => {
    if (filteredCases.length === 0) return;
    exportEvalReportCsv({
      cases: filteredCases,
      records,
      scopeLabel: 'filtered',
    });
  };

  return (
    <div className="flex flex-col gap-2 rounded-t-lg border-b border-slate-200/80 bg-white px-3.5 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      {/* 快捷对比筛选按钮组（移动端单行轻滑轨防 5 行折行，克制单色激活态 + 6px 语义色点） */}
      <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto sm:flex-wrap sm:overflow-visible">
        {filterButtons.map((btn) => {
          const active = quickFilter === btn.key;
          return (
            <button
              key={btn.key}
              type="button"
              onClick={() => setQuickFilter(btn.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-transparent bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {btn.dotClass && (
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${btn.dotClass}`}
                />
              )}
              <span>{btn.label}</span>
              <span
                className={`rounded px-1 font-mono text-[11px] leading-4 tabular-nums ${
                  active
                    ? 'bg-white/15 text-slate-100'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {btn.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tag 筛选 + CSV 评测报告导出 */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <Filter className="h-3.5 w-3.5 text-slate-400" />
          <select
            aria-label="按场景标签筛选"
            value={selectedTag}
            onChange={(e) => setSelectedTag(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:border-slate-400 focus:outline-none"
          >
            <option value="ALL">全部标签 ({cases.length})</option>
            {tagOptions.map((t) => (
              <option key={t.tag} value={t.tag}>
                {t.tag} ({t.count})
              </option>
            ))}
          </select>

          {isFiltered && (
            <button
              type="button"
              onClick={() => {
                setQuickFilter('all');
                setSelectedTag('ALL');
              }}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
            >
              重置
            </button>
          )}
        </div>

        <div className="hidden h-3.5 w-px bg-slate-200 sm:block" />

        {isFiltered ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={filteredCases.length === 0}
              onClick={handleExportFiltered}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              title="仅导出当前筛选列表中的评测结果（带 UTF-8 BOM）"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出筛选 ({filteredCases.length})</span>
            </button>
            <button
              type="button"
              disabled={cases.length === 0}
              onClick={handleExportAll}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
              title="导出全量评测报告（带 UTF-8 BOM）"
            >
              <span>全量 ({cases.length})</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={cases.length === 0}
            onClick={handleExportAll}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
            title="导出包含扩展变量、规则断言结果、最新人工校准得分与校准备注的 CSV 报告（带 UTF-8 BOM）"
          >
            <Download className="h-3.5 w-3.5 text-slate-400" />
            <span>导出 CSV ({cases.length})</span>
          </button>
        )}
      </div>
    </div>
  );
};
