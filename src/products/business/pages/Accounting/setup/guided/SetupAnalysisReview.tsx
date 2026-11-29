import { useTranslation } from "react-i18next";
import { CircleAlert, Check } from "lucide-react";
import type { AiSetupAnalysis, AiSetupAnalysisStage } from "@/models/settings/accountingAiSetup";

function stageTone(status: AiSetupAnalysisStage["status"]) {
  return status === "pass"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : "border-amber-200 bg-amber-50 text-amber-800";
}

export default function SetupAnalysisReview({ analysis }: { analysis: AiSetupAnalysis }) {
  const { t } = useTranslation("accountingSettings");
  const countLabel = (key: string) => t(`guidedSetup.analysis.counts.${key}`, { defaultValue: key.replace(/_/g, " ") });
  return <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-gray-900">{t("guidedSetup.analysis.title")}</h3>
        <p className="mt-1 text-xs leading-5 text-gray-500">{t(`guidedSetup.analysis.strategy.${analysis.category_strategy}`)}</p>
      </div>
      <span className="inline-flex shrink-0 items-center rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-medium text-gray-600">
        {t("guidedSetup.analysis.categoryCounts", {
          existing: analysis.counts.existing_categories,
          generated: analysis.counts.complementary_categories,
        })}
      </span>
    </div>

    <ol className="grid gap-2 sm:grid-cols-2">
      {analysis.stages.map((stage, index) => {
        const counts = Object.entries(stage.counts).filter(([, value]) => Number(value) > 0);
        return <li key={stage.key} className="rounded-lg border border-gray-200 bg-gray-50/60 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-gray-800">{index + 1}. {t(`guidedSetup.analysis.stages.${stage.key}`)}</span>
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${stageTone(stage.status)}`}>
              {stage.status === "pass" ? <Check size={10} aria-hidden="true"/> : <CircleAlert size={10} aria-hidden="true"/>}
              {t(`guidedSetup.analysis.status.${stage.status}`)}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-5 text-gray-500">
            {counts.length
              ? counts.map(([key, value]) => `${value} ${countLabel(key)}`).join(" · ")
              : t("guidedSetup.analysis.noCounts")}
          </p>
        </li>;
      })}
    </ol>

    {analysis.issues.length ? <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900"><CircleAlert size={12} aria-hidden="true"/>{t("guidedSetup.analysis.issuesTitle")}</p>
      <ul className="mt-2 space-y-1.5">
        {analysis.issues.slice(0, 6).map((issue, index) => <li key={`${issue.stage}-${issue.code}-${index}`} className="text-[11px] leading-5 text-amber-950">
          <span className="font-medium">{t(`guidedSetup.analysis.stages.${issue.stage}`)}:</span> {issue.message}
        </li>)}
      </ul>
    </div> : <p className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-700"><Check size={12} aria-hidden="true"/>{t("guidedSetup.analysis.allClear")}</p>}
  </section>;
}
