import { useEffect, useState } from 'react';

/**
 * Current time, re-rendering once per minute exactly on the minute boundary.
 * Re-arms every tick, so it self-corrects after sleep or a clock change.
 */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      const d = new Date();
      const msToNextMinute = 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 20;
      timer = setTimeout(() => {
        setNow(new Date());
        arm();
      }, msToNextMinute);
    };
    arm();
    const resync = () => setNow(new Date());
    window.addEventListener('focus', resync);
    document.addEventListener('visibilitychange', resync);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', resync);
      document.removeEventListener('visibilitychange', resync);
    };
  }, []);
  return now;
}
