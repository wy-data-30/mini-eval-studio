import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  downloadSampleCsvTemplate,
  parseDatasetFile,
} from '../../services/fileIo';
import { useEvalStore } from '../../store/useEvalStore';

interface DatasetUploaderProps {
  expanded: boolean;
  onImportSuccess?: () => void;
  onImportError?: () => void;
}

export const DatasetUploader: React.FC<DatasetUploaderProps> = ({
  expanded,
  onImportSuccess,
  onImportError,
}) => {
  const importDataset = useEvalStore((s) => s.importDataset);
  const isDemoMode = useEvalStore((s) => s.isDemoMode);
  const datasetSessionId = useEvalStore((s) => s.datasetSessionId);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isDemoMode) {
      setSuccessMsg(null);
      setErrorMsg(null);
    }
  }, [isDemoMode, datasetSessionId]);

  const handleFile = async (file: File) => {
    setIsParsing(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const result = await parseDatasetFile(file);
      if (!result.ok) {
        setErrorMsg(result.error);
        onImportError?.();
        return;
      }

      importDataset(result.fileName, result.cases);
      setSuccessMsg(
        `已成功导入「${result.fileName}」（共 ${result.cases.length} 条用例），旧跑测结果已清空，准备就绪。`
      );
      onImportSuccess?.();
    } finally {
      setIsParsing(false);
    }
  };

  const handleInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleFile(file);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await handleFile(file);
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.json,text/csv,application/json"
        onChange={handleInputChange}
        className="hidden"
      />

      {expanded && (
        <div className="border-t border-slate-200/80 bg-slate-50/40 px-3.5 py-3">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* 拖拽与点击上传区 */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-4 py-4 text-center transition-colors lg:col-span-8 ${
                isDragging
                  ? 'border-indigo-500 bg-indigo-50/40'
                  : 'border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50/50'
              }`}
            >
              <div className="flex items-center gap-1.5 text-slate-800">
                <UploadCloud className="h-4 w-4 text-slate-500" />
                <span className="text-xs font-semibold">
                  {isParsing
                    ? '正在解析并校验文件...'
                    : '点击选择或拖拽上传评测集（.csv / .json，兼容 UTF-8 与 Excel GBK）'}
                </span>
              </div>

              <p className="mt-1.5 text-[11px] leading-4 text-slate-500">
                必填：
                <code className="mx-0.5 rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                  id
                </code>
                、
                <code className="mx-0.5 rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                  input
                </code>
                、
                <code className="mx-0.5 rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                  expected_output
                </code>
                ；选填{' '}
                <code className="mx-0.5 rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                  tag
                </code>
                ，其余扩展列自动转为{' '}
                <code className="mx-0.5 rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                  {'{{列名}}'}
                </code>{' '}
                插值变量
              </p>
            </div>

            {/* 右侧：示例 CSV 模板下载卡片 */}
            <div className="flex flex-col justify-between rounded-md border border-slate-200/80 bg-white p-3 lg:col-span-4">
              <div className="flex items-start gap-2">
                <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div>
                  <h4 className="text-xs font-semibold text-slate-800">
                    不确定字段格式？
                  </h4>
                  <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                    下载含 3 条标准样例的 CSV 模板（内置 UTF-8 BOM，Excel 打开不乱码）。
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={downloadSampleCsvTemplate}
                className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
              >
                <Download className="h-3.5 w-3.5 text-slate-500" />
                <span>下载示例 CSV 模板</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 校验错误提示横幅 */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 border-t border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div className="min-w-0">
              <p className="font-semibold text-rose-800">评测集导入校验未通过</p>
              <p className="mt-0.5 break-words [overflow-wrap:anywhere] leading-relaxed">
                {errorMsg}
              </p>
              <p className="mt-0.5 text-[11px] leading-4 text-rose-700/80">
                当前工作区已有的评测集与跑测数据未被覆盖，请修正文件后重新上传。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="rounded p-0.5 text-rose-400 transition-colors hover:bg-rose-100 hover:text-rose-700"
            title="关闭提示"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 导入成功提示横幅 */}
      {successMsg && (
        <div className="flex items-center justify-between gap-3 border-t border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900">
          <div className="flex min-w-0 items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="truncate font-medium">{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="rounded p-0.5 text-emerald-500 transition-colors hover:bg-emerald-100 hover:text-emerald-800"
            title="关闭提示"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
};
