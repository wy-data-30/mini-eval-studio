import React, { useMemo } from 'react';
import {
  AlertCircle,
  Download,
  Filter,
  ListFilter,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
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

  // 统计各快捷筛选按钮在当前 Tag 下的数量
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
    icon: React.ReactNode;
    activeClass: string;
  }> = [
    {
      key: 'all',
      label: '全部用例',
      count: counts.all,
      icon: <ListFilter className="h-3.5 w-3.5" />,
      activeClass: 'bg-slate-900 text-white border-slate-900',
    },
    {
      key: 'badcase',
      label: '仅看 Badcase',
      count: counts.badcase,
      icon: <AlertCircle className="h-3.5 w-3.5" />,
      activeClass: 'bg-rose-600 text-white border-rose-600',
    },
    {
      key: 'assertion_failed',
      label: '断言未通过',
      count: counts.assertion_failed,
      icon: <ShieldAlert className="h-3.5 w-3.5" />,
      activeClass: 'bg-orange-600 text-white border-orange-600',
    },
    {
      key: 'b_better',
      label: '仅看 B 优于 A',
      count: counts.b_better,
      icon: <TrendingUp className="h-3.5 w-3.5" />,
      activeClass: 'bg-emerald-600 text-white border-emerald-600',
    },
    {
      key: 'b_worse',
      label: '仅看 B 劣于 A',
      count: counts.b_worse,
      icon: <TrendingDown className="h-3.5 w-3.5" />,
      activeClass: 'bg-amber-600 text-white border-amber-600',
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
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-t-xl border-b border-slate-200 bg-white px-4 py-2.5">
      {/* 快捷对比筛选按钮组 */}
      <div className="flex flex-wrap items-center gap-1.5">
        {filterButtons.map((btn) => {
          const active = quickFilter === btn.key;
          return (
            <button
              key={btn.key}
              type="button"
              onClick={() => setQuickFilter(btn.key)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                active
                  ? btn.activeClass
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {btn.icon}
              <span>{btn.label}</span>
              <span
                className={`ml-0.5 rounded-full px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {btn.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tag 筛选 + CSV 评测报告导出 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 text-xs text-slate-600">
          <Filter className="h-3.5 w-3.5 text-slate-400" />
          <span>标签：</span>
          <select
            value={selectedTag}
            onChange={(e) => setSelectedTag(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:bg-white focus:outline-none"
          >
            <option value="ALL">全部标签 ({cases.length})</option>
            {tagOptions.map((t) => (
              <option key={t.tag} value={t.tag}>
                {t.tag} ({t.count})
              </option>
            ))}
          </select>
        </div>

        {isFiltered && (
          <button
            type="button"
            onClick={() => {
              setQuickFilter('all');
              setSelectedTag('ALL');
            }}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
          >
            重置筛选
          </button>
        )}

        <div className="hidden h-4 w-px bg-slate-200 sm:block" />

        {isFiltered ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={filteredCases.length === 0}
              onClick={handleExportFiltered}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              title="仅导出当前筛选列表中的评测结果（带 UTF-8 BOM）"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出筛选 ({filteredCases.length})</span>
            </button>
            <button
              type="button"
              disabled={cases.length === 0}
              onClick={handleExportAll}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/40 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            title="导出包含扩展变量、规则断言结果、最新人工校准得分与校准备注的 CSV 报告（带 UTF-8 BOM）"
          >
            <Download className="h-3.5 w-3.5 text-indigo-600" />
            <span>导出 CSV 报告 ({cases.length})</span>
          </button>
        )}
      </div>
    </div>
  );
};
