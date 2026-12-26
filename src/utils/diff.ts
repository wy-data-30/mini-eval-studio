export type DiffOp = 'equal' | 'delete' | 'insert';

export interface DiffSegment {
  op: DiffOp;
  text: string;
}

/**
 * 基于 LCS（最长公共子序列）的通用序列 Diff，针对超长序列做安全阈值回退以保障前端渲染零卡顿
 */
function diffSequences(seqA: string[], seqB: string[], maxCells = 160_000): DiffSegment[] {
  const m = seqA.length;
  const n = seqB.length;

  if (m === 0 && n === 0) return [];
  if (m === 0) return [{ op: 'insert', text: seqB.join('') }];
  if (n === 0) return [{ op: 'delete', text: seqA.join('') }];

  // 剥离公共前后缀，大幅降低 DP 矩阵规模
  let start = 0;
  while (start < m && start < n && seqA[start] === seqB[start]) {
    start++;
  }

  let endA = m - 1;
  let endB = n - 1;
  while (endA >= start && endB >= start && seqA[endA] === seqB[endB]) {
    endA--;
    endB--;
  }

  const prefix = seqA.slice(0, start).join('');
  const suffix = seqA.slice(endA + 1).join('');

  const midA = seqA.slice(start, endA + 1);
  const midB = seqB.slice(start, endB + 1);
  const midM = midA.length;
  const midN = midB.length;

  const rawSegments: DiffSegment[] = [];
  if (prefix) rawSegments.push({ op: 'equal', text: prefix });

  if (midM === 0 && midN > 0) {
    rawSegments.push({ op: 'insert', text: midB.join('') });
  } else if (midN === 0 && midM > 0) {
    rawSegments.push({ op: 'delete', text: midA.join('') });
  } else if (midM > 0 && midN > 0) {
    if (midM * midN > maxCells) {
      // 超长文本快速降级为整块替换，防止内存与主线程阻塞
      rawSegments.push({ op: 'delete', text: midA.join('') });
      rawSegments.push({ op: 'insert', text: midB.join('') });
    } else {
      const cols = midN + 1;
      const dp = new Uint16Array((midM + 1) * cols);

      for (let i = midM - 1; i >= 0; i--) {
        for (let j = midN - 1; j >= 0; j--) {
          if (midA[i] === midB[j]) {
            dp[i * cols + j] = dp[(i + 1) * cols + (j + 1)] + 1;
          } else {
            const down = dp[(i + 1) * cols + j];
            const right = dp[i * cols + (j + 1)];
            dp[i * cols + j] = down >= right ? down : right;
          }
        }
      }

      let i = 0;
      let j = 0;
      while (i < midM && j < midN) {
        if (midA[i] === midB[j]) {
          rawSegments.push({ op: 'equal', text: midA[i] });
          i++;
          j++;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
          rawSegments.push({ op: 'delete', text: midA[i] });
          i++;
        } else {
          rawSegments.push({ op: 'insert', text: midB[j] });
          j++;
        }
      }
      while (i < midM) {
        rawSegments.push({ op: 'delete', text: midA[i++] });
      }
      while (j < midN) {
        rawSegments.push({ op: 'insert', text: midB[j++] });
      }
    }
  }

  if (suffix) rawSegments.push({ op: 'equal', text: suffix });

  // 合并相邻同类型片段
  const merged: DiffSegment[] = [];
  for (const seg of rawSegments) {
    if (!seg.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.op === seg.op) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * 词级（SQL 标识符 / 标点 / 空白 / 中文字符粒度）Diff，适合精准定位过滤条件与函数差异
 */
export function computeTokenDiff(textA: string, textB: string): DiffSegment[] {
  if (textA === textB) {
    return textA ? [{ op: 'equal', text: textA }] : [];
  }
  const tokenize = (s: string) =>
    s.match(/[A-Za-z0-9_]+|\s+|[\u4e00-\u9fa5]|[^\sA-Za-z0-9_\u4e00-\u9fa5]/g) ?? [];
  return diffSequences(tokenize(textA), tokenize(textB));
}

export interface LineDiffItem {
  op: DiffOp;
  line: string;
  lineNoA?: number;
  lineNoB?: number;
}

/**
 * 行级 Diff，保留左右行号映射，适合长多行 SQL / 结构化文本对比
 */
export function computeLineDiff(textA: string, textB: string): LineDiffItem[] {
  const linesA = textA.split('\n').map((l, idx, arr) => (idx < arr.length - 1 ? l + '\n' : l));
  const linesB = textB.split('\n').map((l, idx, arr) => (idx < arr.length - 1 ? l + '\n' : l));
  const segments = diffSequences(linesA, linesB);

  const items: LineDiffItem[] = [];
  let noA = 1;
  let noB = 1;

  for (const seg of segments) {
    const rawLines = seg.text.endsWith('\n')
      ? seg.text.slice(0, -1).split('\n')
      : seg.text.split('\n');
    for (const line of rawLines) {
      if (seg.op === 'equal') {
        items.push({ op: 'equal', line, lineNoA: noA++, lineNoB: noB++ });
      } else if (seg.op === 'delete') {
        items.push({ op: 'delete', line, lineNoA: noA++ });
      } else {
        items.push({ op: 'insert', line, lineNoB: noB++ });
      }
    }
  }
  return items;
}
