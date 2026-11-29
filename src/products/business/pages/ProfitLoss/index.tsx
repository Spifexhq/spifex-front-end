import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { api } from "@/core/api/requests";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { formatCurrency } from "@/lib";
import type { PnlConfig, PnlReportPayload, PnlSource } from "@/models/finance/profitLoss";
import Badge from "@/shared/ui/Badge";
import Button from "@/shared/ui/Button";
import Card from "@/shared/ui/Card";
import Input from "@/shared/ui/Input";
import MetricCard from "@/shared/ui/MetricCard";
import { Select } from "@/shared/ui/Select";
import Snackbar from "@/shared/ui/Snackbar";
import TableCard from "@/shared/ui/TableCard";
import TopProgress from "@/shared/ui/Loaders/TopProgress";

type Snack =
  | { message: string; severity: "success" | "error" | "warning" | "info" }
  | null;

type SourceValue = PnlSource | "";
type CompareValue = "" | "previous_period" | "previous_year";

const SECONDARY_LINK =
  "inline-flex h-8 items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-xs font-medium text-gray-900 transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-400";

const SUBTOTAL_ORDER = [
  "gross_profit",
  "ebitda",
  "operating_profit",
  "profit_before_tax",
  "net_profit",
];

/**
 * Standard template line names come from the backend in English. Keep custom
 * line names untouched, but map the known system lines to the active locale.
 */
const LINE_LABEL_KEYS: Record<string, string> = {
  "Operating revenue": "operatingRevenue",
  "Service revenue": "serviceRevenue",
  "Product sales": "productSales",
  "Sales deductions": "salesDeductions",
  "Discounts and credits": "discountsAndCredits",
  "Discounts and returns": "discountsAndReturns",
  "Subcontracted services": "subcontractedServices",
  "Cost of goods sold": "costOfGoodsSold",
  "Cost of sales": "costOfSales",
  "Payroll": "payroll",
  "Operating expenses": "operatingExpenses",
  "Other operating expenses": "otherOperatingExpenses",
  "Depreciation and amortization": "depreciationAmortization",
  "Financial income": "financialIncome",
  "Financial expenses": "financialExpenses",
  "Income tax": "incomeTax",
  "Other income and expenses": "otherIncomeExpenses",
};

function defaultPeriod() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  return { start: iso(start), end: iso(now) };
}

export default function ProfitLossReport() {
  const { t } = useTranslation("profitLoss");
  const initial = useMemo(defaultPeriod, []);
  const [config, setConfig] = useState<PnlConfig | null>(null);
  const [periodStart, setPeriodStart] = useState(initial.start);
  const [periodEnd, setPeriodEnd] = useState(initial.end);
  const [source, setSource] = useState<SourceValue>("");
  const [compare, setCompare] = useState<CompareValue>("");
  const [report, setReport] = useState<PnlReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [finalizing, setFinalizing] = useState(false);
  const [snack, setSnack] = useState<Snack>(null);

  const loadConfig = useCallback(async () => {
    try {
      const response = await api.getProfitLossConfig();
      setConfig(response.data);
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("report.loadError")), severity: "error" });
    }
  }, [t]);

  const generate = useCallback(async () => {
    setBusy(true);
    try {
      const response = await api.getProfitLossReport({
        period_start: periodStart,
        period_end: periodEnd,
        source: source || undefined,
        compare: compare || undefined,
      });
      setReport(response.data.report);
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("report.loadError")), severity: "error" });
    } finally {
      setBusy(false);
      setLoading(false);
    }
  }, [compare, periodEnd, periodStart, source, t]);

  useEffect(() => {
    void (async () => {
      await loadConfig();
      await generate();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exportReport = async () => {
    try {
      await api.exportProfitLoss({
        period_start: periodStart,
        period_end: periodEnd,
        source: source || undefined,
        filename: `profit-loss-${periodStart}-${periodEnd}.csv`,
      });
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("report.exportError")), severity: "error" });
    }
  };

  const finalize = async () => {
    setBusy(true);
    try {
      const response = await api.finalizeProfitLossPeriod({
        period_start: periodStart,
        period_end: periodEnd,
        source: source || undefined,
        current_password: password,
      });
      setReport(response.data.report);
      setPassword("");
      setSnack({ message: t("report.finalized"), severity: "success" });
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("report.finalizeError")), severity: "error" });
    } finally {
      setBusy(false);
      setFinalizing(false);
    }
  };

  const sourceItems = useMemo<Array<{ value: SourceValue; label: string }>>(() => {
    const items: Array<{ value: SourceValue; label: string }> = [
      {
        value: "",
        label: t("report.workspaceDefault", {
          mode: config ? t(`sources.${config.source_mode}.short`) : "",
        }),
      },
      { value: "cash_settled", label: t("sources.cash_settled.short") },
      { value: "cash_committed", label: t("sources.cash_committed.short") },
    ];
    if (config?.account_mappings?.length || config?.source_mode === "ledger") {
      items.push({ value: "ledger", label: t("sources.ledger.short") });
    }
    return items;
  }, [config, t]);

  const compareItems = useMemo<Array<{ value: CompareValue; label: string }>>(
    () => [
      { value: "", label: t("report.noComparison") },
      { value: "previous_period", label: t("report.previousPeriod") },
      { value: "previous_year", label: t("report.previousYear") },
    ],
    [t],
  );

  const reportLabel = report
    ? t(`sources.${report.source}.label`)
    : t("nav.title");

  const lineLabel = (label: string) => {
    const key = LINE_LABEL_KEYS[label];
    return key ? t(`report.lines.${key}`, { defaultValue: label }) : label;
  };

  const subtotals = useMemo(
    () =>
      report
        ? SUBTOTAL_ORDER.filter((key) => key in report.subtotals).map((key) => ({
            key,
            label: t(`subtotals.${key}`),
            value: formatCurrency(Number(report.subtotals[key]), report.base_currency),
          }))
        : [],
    [report, t],
  );

  if (loading && !report) return <TopProgress active variant="center" />;

  return (
    <main className="min-w-0 px-4 py-6 text-gray-900 md:px-7">
      <div className="mx-auto w-full max-w-[1440px] space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            {t("nav.title")}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-gray-900">
            {reportLabel}
          </h1>
          {report ? (
            <p className="mt-1 text-xs leading-5 text-gray-500">
              {report.period.start} – {report.period.end} · {report.base_currency} ·{" "}
              {t("report.mappingVersion", { version: report.mapping_version })}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {report?.finalized ? (
            <Badge tone="success" dot>
              {t("report.finalizedBadge")}
            </Badge>
          ) : null}
          <Link to="/b/pnl/configuration" className={SECONDARY_LINK}>
            {t("report.configure")}
          </Link>
        </div>
      </header>

      <Card as="section" tone="slate" radius="xl" padding="compact" className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1.3fr_1.3fr_auto]">
          <Input
            kind="date"
            label={t("report.from")}
            value={periodStart}
            onValueChange={setPeriodStart}
          />
          <Input
            kind="date"
            label={t("report.to")}
            value={periodEnd}
            onValueChange={setPeriodEnd}
          />
          <Select<{ value: SourceValue; label: string }>
            label={t("report.source")}
            buttonLabel={t("report.source")}
            items={sourceItems}
            selected={sourceItems.filter((item) => item.value === source)}
            onChange={(items) => setSource(items[0]?.value ?? "")}
            getItemKey={(item) => item.value || "workspace-default"}
            getItemLabel={(item) => item.label}
            singleSelect
            hideCheckboxes
          />
          <Select<{ value: CompareValue; label: string }>
            label={t("report.compare")}
            buttonLabel={t("report.compare")}
            items={compareItems}
            selected={compareItems.filter((item) => item.value === compare)}
            onChange={(items) => setCompare(items[0]?.value ?? "")}
            getItemKey={(item) => item.value || "no-comparison"}
            getItemLabel={(item) => item.label}
            singleSelect
            hideCheckboxes
          />
          <div className="flex items-end">
            <Button fullWidth onClick={() => void generate()} isLoading={busy}>
              {t("report.generate")}
            </Button>
          </div>
        </div>
      </Card>

      {report ? (
        <>
          {subtotals.length ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {subtotals.map((item) => (
                <MetricCard key={item.key} label={item.label} value={item.value} />
              ))}
            </div>
          ) : null}

          <TableCard
            title={t("nav.title")}
            actions={
              <Button variant="secondary" size="sm" onClick={() => void exportReport()}>
                {t("report.export")}
              </Button>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-[11px] uppercase tracking-wide text-slate-500">
                    <th scope="col" className="px-5 py-3 font-medium">{t("report.line")}</th>
                    <th scope="col" className="px-5 py-3 text-right font-medium">{t("report.amount")}</th>
                    {report.comparison ? (
                      <th scope="col" className="px-5 py-3 text-right font-medium">{t("report.previous")}</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {report.sections.map((section) => (
                    <SectionRows
                      key={section.key}
                      label={t(`report.sections.${section.key}`, { defaultValue: section.label })}
                      rows={section.lines.map((line) => ({
                        code: line.code,
                        label: lineLabel(line.label),
                        amount: line.amount,
                        previous: line.previous,
                      }))}
                      total={section.total}
                      showPrevious={Boolean(report.comparison)}
                      currency={report.base_currency}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </TableCard>

          <p className="text-[11px] leading-5 text-gray-500">{t("report.disclaimer")}</p>

          {report.warnings.length > 0 ? (
            <Card
              as="section"
              tone="slate"
              radius="xl"
              padding="default"
              title={t("report.warnings")}
              actions={<Badge tone="warning">{report.warnings.length}</Badge>}
              className="space-y-3"
            >
              <ul className="space-y-1.5 text-xs leading-5 text-amber-800">
                {report.warnings.map((warning) => (
                  <li key={warning.code}>
                    {t(`warnings.${warning.code}`, {
                      count: warning.count ?? 0,
                      defaultValue: warning.message ?? warning.code,
                    })}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {!report.finalized ? (
            <Card
              as="section"
              tone="slate"
              radius="xl"
              padding="default"
              title={t("report.finalizeTitle")}
              description={t("report.finalizeHint")}
              className="space-y-3"
            >
              {finalizing ? (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-full max-w-sm">
                    <Input
                      type="password"
                      label={t("report.password")}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                    />
                  </div>
                  <Button onClick={() => void finalize()} disabled={!password} isLoading={busy}>
                    {t("report.confirmFinalize")}
                  </Button>
                  <Button variant="secondary" onClick={() => setFinalizing(false)}>
                    {t("report.cancel")}
                  </Button>
                </div>
              ) : (
                <Button variant="secondary" onClick={() => setFinalizing(true)}>
                  {t("report.finalize")}
                </Button>
              )}
            </Card>
          ) : null}
        </>
      ) : null}

        <Snackbar
          open={snack != null}
          message={snack?.message}
          severity={snack?.severity}
          onClose={() => setSnack(null)}
        />
      </div>
    </main>
  );
}

function SectionRows({
  label,
  rows,
  total,
  showPrevious,
  currency,
}: {
  label: string;
  rows: Array<{ code: string; label: string; amount: string; previous?: string | null }>;
  total: string;
  showPrevious: boolean;
  currency: string;
}) {
  const { t } = useTranslation("profitLoss");
  return (
    <>
      <tr className="bg-slate-50/60">
        <td
          className="px-5 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500"
          colSpan={showPrevious ? 3 : 2}
        >
          {label}
        </td>
      </tr>
      {rows.map((row) => (
        <tr key={row.code} className="border-b border-slate-100 transition-colors hover:bg-slate-50/60">
          <td className="px-5 py-2.5 text-slate-700">{row.label}</td>
          <td className="px-5 py-2.5 text-right tabular-nums text-slate-900">
            {formatCurrency(Number(row.amount), currency)}
          </td>
          {showPrevious ? (
            <td className="px-5 py-2.5 text-right tabular-nums text-slate-500">
              {row.previous != null ? formatCurrency(Number(row.previous), currency) : "–"}
            </td>
          ) : null}
        </tr>
      ))}
      <tr className="border-y border-slate-200 bg-slate-50/60">
        <td className="px-5 py-2.5 font-medium text-slate-900">
          {t("report.sectionTotal", { label })}
        </td>
        <td className="px-5 py-2.5 text-right font-medium tabular-nums text-slate-900">
          {formatCurrency(Number(total), currency)}
        </td>
        {showPrevious ? <td /> : null}
      </tr>
    </>
  );
}
