import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { api } from "@/core/api/requests";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { useAuthContext } from "@/hooks/useAuth";
import type { PnlConfig, PnlSource, PnlTreatment } from "@/models/finance/profitLoss";
import type { AccountingBook } from "@/models/settings/accounting";
import type { LedgerAccount } from "@/models/settings/ledgerAccounts";
import Button from "@/shared/ui/Button";
import Card from "@/shared/ui/Card";
import Checkbox from "@/shared/ui/Checkbox";
import Input from "@/shared/ui/Input";
import { Select } from "@/shared/ui/Select";
import Snackbar from "@/shared/ui/Snackbar";
import TableCard from "@/shared/ui/TableCard";
import { PageSkeletonShell } from "@/shared/ui/Loaders/PageSkeleton";
import { pnlLineLabel } from "./labels";

type Snack =
  | { message: string; severity: "success" | "error" | "warning" | "info" }
  | null;

type Row = {
  categoryId: string;
  code: string;
  name: string;
  treatment: PnlTreatment;
  line: string;
};

const TREATMENT_SECTION: Record<PnlTreatment, string | null> = {
  operating_revenue: "revenue",
  revenue_deduction: "revenue_deductions",
  cost_of_sales: "cost_of_sales",
  operating_expense: "operating_expenses",
  depreciation: "depreciation_amortization",
  financial_income: "financial_income",
  financial_expense: "financial_expenses",
  income_tax: "income_tax",
  other: "other",
  exclude: null,
  unclassified: null,
};

const TREATMENTS: PnlTreatment[] = [
  "operating_revenue",
  "revenue_deduction",
  "cost_of_sales",
  "operating_expense",
  "depreciation",
  "financial_income",
  "financial_expense",
  "income_tax",
  "other",
  "exclude",
  "unclassified",
];

function toRows(config: PnlConfig): Row[] {
  const rows = new Map<string, Row>();
  for (const mapping of config.category_mappings) {
    rows.set(mapping.category_id, {
      categoryId: mapping.category_id,
      code: mapping.code,
      name: mapping.name,
      treatment: mapping.treatment,
      line: mapping.line ?? "",
    });
  }
  for (const category of config.unmapped_categories) {
    if (!rows.has(category.id)) {
      rows.set(category.id, {
        categoryId: category.id,
        code: category.code,
        name: category.name,
        treatment: "unclassified",
        line: "",
      });
    }
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export default function ProfitLossConfiguration() {
  const { t } = useTranslation("profitLoss");
  const { permissions, isOwner, isSuperUser } = useAuthContext();
  const canViewLedger =
    isOwner || isSuperUser || permissions.includes("view_ledger_account");
  const [config, setConfig] = useState<PnlConfig | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [password, setPassword] = useState("");
  const [template, setTemplate] = useState("generic");
  const [sourceMode, setSourceMode] = useState<PnlSource>("cash_settled");
  const [acknowledgeLedger, setAcknowledgeLedger] = useState(false);
  const [books, setBooks] = useState<AccountingBook[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [bookId, setBookId] = useState("");
  const [accountDraft, setAccountDraft] = useState<Record<string, string>>({});
  const [dirtyAccounts, setDirtyAccounts] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState<Snack>(null);

  const applyConfig = useCallback((next: PnlConfig) => {
    setConfig(next);
    setRows(toRows(next));
    setDirty(new Set());
    setTemplate(next.template_code);
    setSourceMode(next.source_mode);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getProfitLossConfig();
      applyConfig(response.data);
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("config.loadError")), severity: "error" });
    } finally {
      setLoading(false);
    }
  }, [applyConfig, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!config?.accounting_enabled || !canViewLedger) {
      setBooks([]);
      setAccounts([]);
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const [booksResponse, accountsResponse] = await Promise.all([
          api.getAccountingBooks(),
          api.getLedgerAccounts({ active: "true", account_type: "posting", page_size: 500 }),
        ]);
        if (!alive) return;
        const bookList = Array.isArray(booksResponse.data)
          ? booksResponse.data
          : (booksResponse.data as { results?: AccountingBook[] }).results ?? [];
        const accountList = Array.isArray(accountsResponse.data)
          ? accountsResponse.data
          : (accountsResponse.data as { results?: LedgerAccount[] }).results ?? [];
        setBooks(bookList);
        setAccounts(
          accountList.filter(
            (account) => account.statement_section === "income" || account.statement_section === "expense"
          )
        );
        const primary = bookList.find((book) => book.is_primary && book.is_active) ?? bookList[0];
        setBookId(primary?.id ?? "");
      } catch (cause) {
        setSnack({ message: apiErrorMessage(cause, t("config.saveError")), severity: "error" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [config?.accounting_enabled, canViewLedger, t]);

  useEffect(() => {
    if (!config || !bookId) return;
    const draft: Record<string, string> = {};
    for (const mapping of config.account_mappings) {
      if (mapping.book_id === bookId && mapping.ledger_account_id) {
        draft[mapping.ledger_account_id] = mapping.line;
      }
    }
    setAccountDraft(draft);
    setDirtyAccounts(new Set());
  }, [bookId, config]);

  const lineOptions = useMemo(() => {
    if (!config) return {} as Record<string, Array<{ code: string; name: string }>>;
    const bySection: Record<string, Array<{ code: string; name: string }>> = {};
    for (const line of config.lines) {
      if (line.is_subtotal) continue;
      bySection[line.section] = bySection[line.section] ?? [];
      bySection[line.section].push({ code: line.code, name: line.name });
    }
    return bySection;
  }, [config]);

  const treatmentItems = useMemo(
    () => TREATMENTS.map((value) => ({ value, label: t(`treatments.${value}`) })),
    [t],
  );

  const sourceItems = useMemo(
    () =>
      (["cash_settled", "cash_committed", "ledger"] as PnlSource[]).map((value) => ({
        value,
        label: t(`sources.${value}.label`),
      })),
    [t],
  );

  const templateItems = useMemo(
    () =>
      (["generic", "services", "retail"] as const).map((value) => ({
        value,
        label: t(`templates.${value}`),
      })),
    [t],
  );

  const updateRow = (categoryId: string, patch: Partial<Row>) => {
    setRows((current) =>
      current.map((row) => (row.categoryId === categoryId ? { ...row, ...patch } : row))
    );
    setDirty((current) => new Set(current).add(categoryId));
  };

  const saveMappings = async () => {
    const changed = rows.filter((row) => dirty.has(row.categoryId));
    if (!changed.length) return;
    setBusy(true);
    try {
      const response = await api.updateProfitLossCategoryMappings({
        mappings: changed.map((row) => ({
          category_id: row.categoryId,
          treatment: row.treatment,
          line: row.treatment === "exclude" || row.treatment === "unclassified" ? null : row.line || null,
        })),
        current_password: password,
      });
      applyConfig(response.data);
      setPassword("");
      setSnack({ message: t("config.savedMappings"), severity: "success" });
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("config.saveError")), severity: "error" });
    } finally {
      setBusy(false);
    }
  };

  const applyTemplate = async () => {
    setBusy(true);
    try {
      const response = await api.applyProfitLossTemplate({
        template_code: template,
        current_password: password,
      });
      applyConfig(response.data);
      setPassword("");
      setSnack({ message: t("config.templateApplied"), severity: "success" });
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("config.saveError")), severity: "error" });
    } finally {
      setBusy(false);
    }
  };

  const saveSource = async () => {
    setBusy(true);
    try {
      const response = await api.updateProfitLossSettings({
        source_mode: sourceMode,
        acknowledge_ledger_source: acknowledgeLedger,
        current_password: password,
      });
      applyConfig(response.data);
      setPassword("");
      setSnack({ message: t("config.sourceSaved"), severity: "success" });
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("config.saveError")), severity: "error" });
    } finally {
      setBusy(false);
    }
  };

  const saveLedgerMappings = async () => {
    const changed = Object.entries(accountDraft).filter(([accountId]) =>
      dirtyAccounts.has(accountId)
    );
    if (!bookId || !changed.length) return;
    setBusy(true);
    try {
      const response = await api.updateProfitLossAccountMappings({
        book_id: bookId,
        mappings: changed.map(([accountId, line]) => ({
          ledger_account_id: accountId,
          line: line || null,
        })),
        current_password: password,
      });
      applyConfig(response.data);
      setPassword("");
      setSnack({ message: t("config.savedLedger"), severity: "success" });
    } catch (cause) {
      setSnack({ message: apiErrorMessage(cause, t("config.saveError")), severity: "error" });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !config) return <PageSkeletonShell variant="form" rows={6} />;

  if (!config) {
    return (
      <main className="min-w-0 px-4 py-6 text-gray-900 md:px-7">
        <div className="mx-auto w-full max-w-[1440px] space-y-4">
          <Card padding="compact" className="space-y-3">
            <p className="text-[13px] text-gray-800">{t("config.loadError")}</p>
            <Button variant="secondary" onClick={() => void load()}>
              {t("config.retry")}
            </Button>
          </Card>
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

  return (
    <main className="min-w-0 px-4 py-6 text-gray-900 md:px-7">
      <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            {t("nav.title")}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-gray-900">
            {t("nav.configuration")}
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-gray-500">{t("config.intro")}</p>
        </div>
        <Link className="inline-flex h-8 items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-xs font-medium text-gray-900 transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-400" to="/b/pnl">
          {t("config.backToReport")}
        </Link>
      </header>

      <Card
        as="section"
        tone="slate"
        radius="xl"
        title={t("config.passwordTitle")}
        description={t("config.passwordHint")}
      >
        <div className="w-full max-w-sm">
          <Input
            type="password"
            label={t("config.password")}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
          />
        </div>
      </Card>

      <Card as="section" tone="slate" radius="xl" title={t("config.templateTitle")}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-xs">
            <Select<{ value: string; label: string }>
              label={t("config.template")}
              buttonLabel={t("config.template")}
              items={templateItems}
              selected={templateItems.filter((item) => item.value === template)}
              onChange={(items) => setTemplate(items[0]?.value ?? "generic")}
              getItemKey={(item) => item.value}
              getItemLabel={(item) => item.label}
              singleSelect
              hideCheckboxes
            />
          </div>
          <Button variant="secondary" onClick={() => void applyTemplate()} isLoading={busy} disabled={!password}>
            {t("config.applyTemplate")}
          </Button>
          <span className="pb-2 text-xs text-gray-500">
            {t("config.currentTemplate", { template: t(`templates.${config.template_code}`) })}
          </span>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">{t("config.templateHint")}</p>
      </Card>

      <TableCard title={t("config.mappingsTitle")}>
        <div className="space-y-3 px-5 py-4">
          <p className="text-xs leading-5 text-slate-500">{t("config.mappingsHint")}</p>
          {config.unmapped_categories.length > 0 ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {t("config.unmapped", { count: config.unmapped_categories.length })}
            </div>
          ) : null}
        </div>
        <div className="max-h-[520px] overflow-auto border-t border-slate-100">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-left text-[11px] uppercase tracking-wide text-slate-500 backdrop-blur">
              <tr>
                <th scope="col" className="px-5 py-2.5 font-medium">{t("config.category")}</th>
                <th scope="col" className="w-[260px] px-5 py-2.5 font-medium">{t("config.treatment")}</th>
                <th scope="col" className="w-[280px] px-5 py-2.5 font-medium">{t("config.line")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const section = TREATMENT_SECTION[row.treatment];
                const options = section ? lineOptions[section] ?? [] : [];
                const lineItems = section
                  ? [{ code: "", name: t("config.clearLine") }, ...options]
                  : options;
                return (
                  <tr key={row.categoryId} className="border-b border-slate-100 align-middle last:border-b-0">
                    <td className="px-5 py-2.5">
                      <p className="font-medium text-slate-900">{row.name}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">{row.code}</p>
                    </td>
                    <td className="px-5 py-2.5">
                      <Select<{ value: PnlTreatment; label: string }>
                        ariaLabel={t("config.treatment")}
                        items={treatmentItems}
                        selected={treatmentItems.filter((item) => item.value === row.treatment)}
                        onChange={(items) => {
                          const treatment = items[0]?.value;
                          if (!treatment) return;
                          const nextSection = TREATMENT_SECTION[treatment];
                          const firstLine = nextSection ? lineOptions[nextSection]?.[0]?.code ?? "" : "";
                          updateRow(row.categoryId, { treatment, line: firstLine });
                        }}
                        getItemKey={(item) => item.value}
                        getItemLabel={(item) => item.label}
                        singleSelect
                        hideCheckboxes
                        hideFilter
                        size="sm"
                      />
                    </td>
                    <td className="px-5 py-2.5">
                      {section ? (
                        <Select<{ code: string; name: string }>
                          ariaLabel={t("config.line")}
                          buttonLabel={t("config.chooseLine")}
                          items={lineItems}
                          selected={lineItems.filter((line) => line.code === row.line)}
                          onChange={(items) => {
                            const code = items[0]?.code ?? "";
                            updateRow(row.categoryId, code
                              ? { line: code }
                              : { treatment: "unclassified", line: "" });
                          }}
                          getItemKey={(line) => line.code}
                          getItemLabel={(line) => pnlLineLabel(line.name, t)}
                          singleSelect
                          hideCheckboxes
                          hideFilter
                          size="sm"
                        />
                      ) : (
                        <div className="flex h-8 items-center rounded-md border border-slate-200 bg-slate-50 px-3 text-xs text-slate-400">
                          {t("config.notApplicable")}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 px-5 py-3">
          <Button
            onClick={() => void saveMappings()}
            isLoading={busy}
            disabled={!password || dirty.size === 0}
          >
            {t("config.saveMappings", { count: dirty.size })}
          </Button>
        </div>
      </TableCard>

      <Card as="section" tone="slate" radius="xl" title={t("config.sourceTitle")}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-sm">
            <Select<{ value: PnlSource; label: string }>
              label={t("config.source")}
              buttonLabel={t("config.source")}
              items={sourceItems}
              selected={sourceItems.filter((item) => item.value === sourceMode)}
              onChange={(items) => setSourceMode(items[0]?.value ?? "cash_settled")}
              getItemKey={(item) => item.value}
              getItemLabel={(item) => item.label}
              singleSelect
              hideCheckboxes
            />
          </div>
          {sourceMode === "ledger" ? (
            <div className="flex items-center gap-2 pb-2 text-xs text-gray-700">
              <Checkbox
                checked={acknowledgeLedger}
                aria-label={t("config.acknowledgeLedger")}
                onChange={(event) => setAcknowledgeLedger(event.target.checked)}
              />
              <span>{t("config.acknowledgeLedger")}</span>
            </div>
          ) : null}
          <Button variant="secondary" onClick={() => void saveSource()} isLoading={busy} disabled={!password}>
            {t("config.saveSource")}
          </Button>
        </div>
        {!config.accounting_enabled ? (
          <p className="mt-3 text-xs text-gray-500">{t("config.ledgerUnavailable")}</p>
        ) : null}
      </Card>

      {config.accounting_enabled && canViewLedger && (
        <TableCard
          title={t("config.ledgerTitle")}
          actions={
            <div className="w-full min-w-[220px] max-w-[280px]">
              <Select<AccountingBook>
                ariaLabel={t("config.ledgerTitle")}
                buttonLabel={t("config.ledgerTitle")}
                items={books}
                selected={books.filter((book) => book.id === bookId)}
                onChange={(items) => setBookId(items[0]?.id ?? "")}
                getItemKey={(book) => book.id}
                getItemLabel={(book) => `${book.code} · ${book.name}`}
                singleSelect
                hideCheckboxes
                hideFilter
                size="sm"
              />
            </div>
          }
        >
          <p className="px-5 py-4 text-xs leading-5 text-slate-500">{t("config.ledgerHint")}</p>
          <div className="max-h-[420px] overflow-auto border-t border-slate-100">
            <table className="w-full min-w-[680px] text-[13px]">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-left text-[11px] uppercase tracking-wide text-slate-500 backdrop-blur">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">{t("config.ledgerAccount")}</th>
                  <th scope="col" className="w-[300px] px-5 py-2.5 font-medium">{t("config.ledgerLine")}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => {
                  const lines = config.lines.filter((line) => !line.is_subtotal);
                  const lineItems = [
                    { code: "", name: t("config.clearMapping") },
                    ...lines,
                  ];
                  return (
                    <tr key={account.id} className="border-b border-slate-100 align-middle last:border-b-0">
                      <td className="px-5 py-2.5">
                        <p className="font-medium text-slate-900">
                          {account.code} · {account.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {account.statement_section}
                          {account.report_group ? ` · ${account.report_group}` : ""}
                        </p>
                      </td>
                      <td className="px-5 py-2.5">
                        <Select<{ code: string; name: string }>
                          ariaLabel={t("config.ledgerLine")}
                          buttonLabel={t("config.chooseLine")}
                          items={lineItems}
                          selected={accountDraft[account.id]
                            ? lineItems.filter((line) => line.code === accountDraft[account.id])
                            : []}
                          onChange={(items) => {
                            const line = items[0]?.code ?? "";
                            setAccountDraft((current) => ({ ...current, [account.id]: line }));
                            setDirtyAccounts((current) => new Set(current).add(account.id));
                          }}
                          getItemKey={(line) => line.code}
                          getItemLabel={(line) => pnlLineLabel(line.name, t)}
                          singleSelect
                          hideCheckboxes
                          hideFilter
                          size="sm"
                        />
                      </td>
                    </tr>
                  );
                })}
                {accounts.length === 0 ? (
                  <tr>
                    <td className="px-5 py-6 text-xs text-slate-500" colSpan={2}>
                      {t("config.noLedgerAccounts")}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end border-t border-slate-100 px-5 py-3">
            <Button
              variant="secondary"
              onClick={() => void saveLedgerMappings()}
              isLoading={busy}
              disabled={!password || dirtyAccounts.size === 0}
            >
              {t("config.saveLedger", { count: dirtyAccounts.size })}
            </Button>
          </div>
        </TableCard>
      )}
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
