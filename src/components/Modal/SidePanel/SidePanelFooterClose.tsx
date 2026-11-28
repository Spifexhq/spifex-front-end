import { useTranslation } from "react-i18next";
import Button from "@/shared/ui/Button";
import { useSidePanel } from "./SidePanelContext";

/**
 * Footer close. Main actions lead on the left; Close keeps the right edge.
 */
export default function SidePanelFooterClose() {
  const { t } = useTranslation("common");
  const context = useSidePanel();
  if (!context) return null;
  return (
    <Button
      variant="ghost"
      className="settings-modal-footer-close"
      disabled={context.busy}
      onClick={context.onClose}
    >
      {t("modal.close")}
    </Button>
  );
}
