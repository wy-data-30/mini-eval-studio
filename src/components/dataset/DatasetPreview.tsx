import React, { useMemo } from 'react';
import { useEvalStore } from '../../store/useEvalStore';

const MAX_PREVIEW_ROWS = 20;

interface DatasetPreviewProps {
  expanded: boolean;
}

export const DatasetPreview: React.FC<DatasetPreviewProps> = ({ expanded }) => {
  const cases = useEvalStore((s) => s.cases);

  const previewRows = useMemo(
    () => cases.slice(0, MAX_PREVIEW_ROWS),
    [cases]
  );

  const hasCustomVariables = useMemo(
    () => cases.some((c) => c.variables && Object.keys(c.variables).length > 0),
    [cases]
  );

  const totalCount = cases.length;
  const isTruncated = totalCount > MAX_PREVIEW_ROWS;

  if (!expanded) return null;

  return (
    <div className="border-t border-slate-200/80 bg-white">
      <div className="max-h-60 overflow-auto">
        <table className="w-full min-w-[760px] table-fixed border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-slate-200/80 bg-slate-50 text-[11px] font-medium leading-4 text-slate-500">
            <tr>
              <th className="w-12 px-3 py-2 text-center">#</th>
              <th className="w-28 px-3 py-2">id（编号）</th>
              <th className="w-24 px-3 py-2">tag（标签）</th>
              {hasCustomVariables && (
                <th className="w-44 px-3 py-2">variables（扩展插值列）</th>
              )}
              <th className="px-3 py-2">input（用户输入）</th>
              <th className="px-3 py-2">expected_output（参考答案）</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {previewRows.map((row, idx) => (
              <tr key={row.id} className="hover:bg-slate-50/80">
                <td className="align-top px-3 py-2 text-center font-mono text-[11px] leading-4 tabular-nums text-slate-400">
                  {idx + 1}
                </td>
                <td className="align-top px-3 py-2 font-mono text-xs font-semibold text-slate-800 break-words [overflow-wrap:anywhere]">
                  {row.id}
                </td>
                <td className="align-top px-3 py-2 break-words [overflow-wrap:anywhere]">
                  {row.tag ? (
                    <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-slate-600 break-words [overflow-wrap:anywhere]">
                      {row.tag}
                    </span>
                  ) : (
                    <span className="text-[11px] leading-4 text-slate-400">未分类</span>
                  )}
                </td>
                {hasCustomVariables && (
                  <td className="align-top px-3 py-2">
                    {row.variables && Object.keys(row.variables).length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(row.variables).map(([k, v]) => (
                          <span
                            key={k}
                            className="inline-block max-w-full break-words [overflow-wrap:anywhere] rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] leading-4 text-slate-600"
                            title={`{{${k}}} = ${v}`}
                          >
                            <span className="font-medium text-slate-800">{k}</span>:{v}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] leading-4 text-slate-300">-</span>
                    )}
                  </td>
                )}
                <td className="align-top min-w-0 px-3 py-2 text-slate-700">
                  <div
                    className="line-clamp-2 break-words [overflow-wrap:anywhere] leading-relaxed"
                    title={row.input}
                  >
                    {row.input}
                  </div>
                </td>
                <td className="align-top min-w-0 px-3 py-2 font-mono text-[11px] leading-4 text-slate-600">
                  <div
                    className="line-clamp-2 break-words [overflow-wrap:anywhere]"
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
        <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-1.5 text-[11px] leading-4 text-slate-500">
          仅展示前 {MAX_PREVIEW_ROWS} 条预览数据，完整 {totalCount} 条用例均已载入评测队列。
        </div>
      )}
    </div>
  );
};
