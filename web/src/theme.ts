import { useEffect, useState } from "react";

export type Theme = "dark" | "light";
const KEY = "krikbuzz.theme";

function savedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

/** The look of the app: dark by default, the fan's choice is kept on this device. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(savedTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#f4f1ea" : "#070c18");
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* private mode: the choice lasts for this visit only */
    }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "dark" ? "light" : "dark"))];
}
