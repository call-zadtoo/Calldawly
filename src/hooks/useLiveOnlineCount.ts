import { useEffect, useState } from 'react';

const MIN_ONLINE = 100;
const MAX_ONLINE = 250;

export function useLiveOnlineCount(realCount = 0): number {
  const [count, setCount] = useState<number>(() => {
    const base = 128 + Math.floor(Math.random() * 75); // 128..202
    return Math.min(MAX_ONLINE, Math.max(MIN_ONLINE, base + Math.min(20, realCount)));
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      setCount((prev) => {
        // Dynamic up/down fluctuation across 100..250
        const step = Math.floor(Math.random() * 19) - 9; // -9 .. +9
        const delta = step === 0 ? (Math.random() > 0.5 ? 2 : -2) : step;
        let next = prev + delta;
        if (next < MIN_ONLINE) {
          next = MIN_ONLINE + Math.floor(Math.random() * 15) + 1;
        } else if (next > MAX_ONLINE) {
          next = MAX_ONLINE - Math.floor(Math.random() * 15) - 1;
        }
        return next;
      });
    }, 1800);
    return () => window.clearInterval(id);
  }, []);

  return count;
}
