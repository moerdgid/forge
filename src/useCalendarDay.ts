import { useEffect, useState } from "react";
import { localDay } from "./trainingInsights";

/** Re-render an open or resumed mobile app when the local calendar day changes. */
export function useCalendarDay() {
  const [day, setDay] = useState(() => localDay(new Date()));
  useEffect(() => {
    const refresh = () => setDay(localDay(new Date()));
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return day;
}
