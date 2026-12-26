import React, { useMemo } from 'react';
import { ChevronDown, ChevronUp, Database, Tag } from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { getTagDistribution } from '../../utils/metrics';

const MAX_PREVIEW_ROWS = 20;

interface DatasetPreviewProps {
  expanded: boolean;
  onToggleExpand: () => void;
}

export const DatasetPreview: React.FC<DatasetPreviewProps> = ({
  expanded,
  onToggleExpand,
}) => {
  const datasetName = useEvalStore((s) => s.datasetName);
  const isDemoMode = useEvalStore((s) => s.isDemoMode);
  const cases = useEvalStore((s) => s.cases);

  const tagDistribution = useMemo(() => getTagDistribution(cases), [cases]);
  const previewRows = useMemo(
    () => cases.slice(0, MAX_PREVIEW_ROWS),
    [cases]
  );

  const totalCount = cases.length;
  const isTruncated = totalCount > MAX_PREVIEW_ROWS;

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      {/* 顶部统计栏：总条数 + Tag 分布统计 + 展开/收起按钮 */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <Database className="h-3.5 w-3.5 text-indigo-600" />
            <span>{datasetName}</span>
          </span>

          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              isDemoMode
                ? 'bg-slate-100 text-slate-600'
                : 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/20'
            }`}
          >
            总计 {totalCount} 条用例
            {isTruncated ? `（预览前 ${MAX_PREVIEW_ROWS} 条）` : ''}
          </span>

          <div className="hidden h-3.5 w-px bg-slate-200 sm:block" />

          {/* Tag 分布统计 */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <Tag className="h-3 w-3" />
              标签分布：
            </span>
            {tagDistribution.map((item) => {
              const pct =
                totalCount > 0 ? Math.round((item.count / totalCount) * 100) : 0;
              return (
                <span
                  key={item.tag}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                >
                  <span>{item.tag}</span>
                  <span className="font-mono text-slate-500">
                    {item.count} ({pct}%)
                  </span>
                </span>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleExpand}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <span>
            {expanded
              ? '收起预览表格'
              : `预览数据（前 ${Math.min(totalCount, MAX_PREVIEW_ROWS)} 条）`}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* 前 20 条数据预览表格 */}
      {expanded && (
        <div className="border-t border-slate-200">
          <div className="max-h-72 overflow-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="w-14 px-3.5 py-2.5 text-center">#</th>
                  <th className="w-32 px-3.5 py-2.5">id（用例编号）</th>
                  <th className="w-28 px-3.5 py-2.5">tag（标签）</th>
                  <th className="px-3.5 py-2.5">input（用户输入）</th>
                  <th className="px-3.5 py-2.5">expected_output（参考答案）</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewRows.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-slate-50/80">
                    <td className="px-3.5 py-2.5 text-center font-mono text-[11px] text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-800">
                      {row.id}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {row.tag ? (
                        <span className="inline-block rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                          {row.tag}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">未分类</span>
                      )}
                    </td>
                    <td className="max-w-xs px-3.5 py-2.5 text-slate-700">
                      <div className="line-clamp-2 leading-relaxed" title={row.input}>
                        {row.input}
                      </div>
                    </td>
                    <td className="max-w-sm px-3.5 py-2.5 font-mono text-[11px] text-slate-600">
                      <div
                        className="line-clamp-2 leading-relaxed"
                        title={row.expected_output}
                      >
                        {row.expected_output}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {isTruncated && (
            <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-500">
              仅展示前 {MAX_PREVIEW_ROWS} 条预览数据，完整 {totalCount} 条用例均已载入评测队列。
            </div>
          )}
        </div>
      )}
    </div>
  );
};
