import { Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/theme/ThemeProvider";

/** Shared light/dark switch used by every product header. */
export default function ThemeToggle({ className = "" }: { className?: string }) {
  const { t } = useTranslation("navbar");
  const { theme, toggleTheme } = useTheme();
  const label = theme === "dark" ? t("theme.toLight") : t("theme.toDark");

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-md p-0 text-gray-500 transition-colors hover:bg-gray-50 hover:text-gray-900 ${className}`.trim()}
      aria-label={label}
      title={label}
      aria-pressed={theme === "dark"}
    >
      {theme === "dark" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
    </button>
  );
}
