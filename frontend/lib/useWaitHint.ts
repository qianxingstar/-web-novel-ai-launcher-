'use client';

// 可感知进度的等待提示 —— 对应 technical_design.md §6.4
// 0–15 秒「正在处理…」，之后切换为「免费模型响应较慢，仍在等待…」

import { useEffect, useState } from 'react';

export function useWaitHint(active: boolean): string {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!active) {
      setSeconds(0);
      return;
    }
    const t = setInterval(() => setSeconds((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [active]);

  if (!active) return '';
  return seconds < 15 ? '正在处理…' : '免费模型响应较慢，仍在等待，请勿关闭页面';
}
