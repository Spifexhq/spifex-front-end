import TransactionAttachments from "./TransactionAttachments";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from "lucide-react";
import ResultsPerPage from "@/shared/ui/DataTable/ResultsPerPage";
import { personalApi } from "../services/api";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { useTranslation } from "react-i18next";
import SidePanel, { SidePanelDetails } from "@/components/Modal/SidePanel";
import Button from "@/shared/ui/Button";
import { formatCurrency, formatDateFromISO, formatDateTimeFromISO } from "@/lib";
import type { PersonalPreviewCollection, PersonalRecord, PersonalTransaction, PersonalGoal, PersonalGoalContribution } from "@/products/personal/types";

const fieldsByCollection: Record<PersonalPreviewCollection, string[]> = {
  transactions: ["kind", "amount", "paid_amount", "open_amount", "status", "due_date", "category_name", "bank_name", "installment_index", "installment_count", "notes"],
  categories: ["kind", "is_active"],
  budgets: ["month", "category_name", "limit", "spent", "remaining", "progress"],
  goals: ["target", "saved", "remaining", "progress", "target_date"],
  transfers: ["amount", "value_date", "source_bank_name", "destination_bank_name"],
};
const moneyFields = new Set(["amount", "paid_amount", "open_amount", "balance", "initial_balance", "limit", "spent", "remaining", "target", "saved"]);
const dateFields = new Set(["due_date", "value_date", "month", "target_date"]);
export default function PersonalRecordPreview({ collection, record, currency, readOnly, onClose, onEdit, onSettle, onContribute, onEditContribution, onDeleteContribution }: {
  collection: PersonalPreviewCollection; record: PersonalRecord | null; currency?: string; readOnly: boolean;
  onClose(): void; onEdit(record: PersonalRecord): void; onSettle(record: PersonalRecord): void; onContribute(record: PersonalRecord): void;
  onEditContribution?(goal: PersonalGoal, contribution: PersonalGoalContribution): void;
  onDeleteContribution?(goal: PersonalGoal, contribution: PersonalGoalContribution): Promise<void>;
}) {
  const { t } = useTranslation("personal");
  const { t: commonT } = useTranslation("common");
  const [detail, setDetail] = useState<PersonalTransaction | null>(null), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const id = collection === "transactions" ? record?.id : undefined;
  useEffect(() => {
    setDetail(null); setError("");
    if (!id) return;
    let active = true;
    void personalApi.transaction(id).then(result => { if (active) setDetail(result.data); }).catch(cause => { if (active) setError(apiErrorMessage(cause, t("error"))); });
    return () => { active = false; };
  }, [id, retry, t]);
  const goal = collection === "goals" ? (record as PersonalGoal | null) : null;
  const goalId = goal?.id;
  const [contributions, setContributions] = useState<PersonalGoalContribution[]>([]);
  const [contribTotal, setContribTotal] = useState(0);
  const [contribPage, setContribPage] = useState(1);
  const [contribPageSize, setContribPageSize] = useState(20);
  const [contribLoading, setContribLoading] = useState(false);
  const [contribError, setContribError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PersonalGoalContribution | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  useEffect(() => {
    setContribPage(1);
    setContribPageSize(20);
  }, [goalId]);
  useEffect(() => {
    setContributions([]);
    setContribTotal(0);
    setContribError("");
    setDeleteTarget(null);
    if (!goalId) return;
    let active = true;
    setContribLoading(true);
    void personalApi.goalContributions(goalId, {
      page: contribPage,
      page_size: contribPageSize,
    })
      .then(({ data }) => {
        if (!active) return;
        setContributions(data.results);
        setContribTotal(data.count);
      })
      .catch(cause => { if (active) setContribError(apiErrorMessage(cause, t("error"))); })
      .finally(() => { if (active) setContribLoading(false); });
    return () => { active = false; };
  }, [goalId, contribPage, contribPageSize, t]);
  const changePageSize = (value: number) => {
    setContribPageSize(value);
    setContribPage(1);
  };
  const deleteContribution = async () => {
    if (!goal || !deleteTarget || !onDeleteContribution) return;
    setDeleteBusy(true);
    setContribError("");
    try {
      await onDeleteContribution(goal, deleteTarget);
      setDeleteTarget(null);
    } catch (cause) {
      setContribError(apiErrorMessage(cause, t("error")));
    } finally {
      setDeleteBusy(false);
    }
  };
  const loaded = id ? detail?.id === id ? detail : null : record;
  const values = (loaded || record || {}) as Record<string, unknown>;
  const transfer = values.kind === "transfer" || collection === "transfers";
  const fields = transfer ? ["amount", "due_date", "source_bank_name", "destination_bank_name"] : fieldsByCollection[collection];
  const format = (key: string) => {
    const value = values[key];
    if (value === undefined || value === null || value === "") return null;
    if (moneyFields.has(key)) return formatCurrency(String(value), String(values.currency || currency || "EUR"));
    if (dateFields.has(key)) return formatDateFromISO(String(value));
    if (["kind", "status", "account_type"].includes(key)) return t(String(value));
    if (key === "is_active") return t(value ? "active" : "inactive");
    if (key === "category_name") return String(value);
    if (key === "progress") return `${Math.round(Number(value))}%`;
    return String(value);
  };
  const contribStart = contributions.length ? (contribPage - 1) * contribPageSize + 1 : 0;
  const contribEnd = contributions.length ? contribStart + contributions.length - 1 : 0;
  return <SidePanel isOpen={!!record} loading={!!id && !loaded && !error} skeletonRows={fields.length} title={collection === "categories" ? String(values.name || "") : String(values.description || values.name || "")} eyebrow={t(transfer ? "transfer" : collection)} onClose={onClose} footer={loaded && !readOnly ? <>
    {!transfer && <Button variant="secondary" onClick={() => { onClose(); onEdit(loaded); }}>{t("edit")}</Button>}
    {collection === "transactions" && !transfer && values.status !== "settled" && <Button onClick={() => { onClose(); onSettle(loaded); }}>{t("settle")}</Button>}
    {collection === "goals" && <Button onClick={() => { onClose(); onContribute(loaded); }}>{t("contribute")}</Button>}
  </> : undefined}>
    {error ? <div role="alert" className="space-y-3 text-xs text-red-700"><p>{error}</p><Button variant="secondary" onClick={() => setRetry(value => value + 1)}>{t("retry")}</Button></div> : loaded && <>
      <SidePanelDetails fields={fields.map(key => ({ label: t(key === "saved" ? "savedAmount" : key), value: format(key) }))}/>
      {collection === "goals" && <section className="mt-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-xs font-semibold text-gray-800">{t("savingsHistory")}</h3>
        </div>
        {contribError && <p role="alert" className="mt-2 text-xs text-red-700">{contribError}</p>}
        {contribLoading && !contributions.length ? <p role="status" className="mt-3 text-xs text-slate-500">{t("loading")}</p> : contributions.length ? <ul className="mt-3 divide-y divide-gray-100">{contributions.map(contribution => {
          const amount = Number(contribution.amount);
          return <li key={contribution.id} className="flex items-start justify-between gap-3 py-3 text-xs">
            <div className="min-w-0">
              <p className="font-medium leading-7 tabular-nums text-gray-700">{formatDateTimeFromISO(contribution.created_at)}</p>
              <p className="mt-1 break-words leading-5 text-slate-500">{contribution.note || t("noNote")}</p>
              {contribution.actor_name && <p className="mt-0.5 text-[11px] leading-4 text-slate-400">{contribution.actor_name}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <span className={`min-w-24 text-right leading-7 tabular-nums font-medium ${amount < 0 ? "text-rose-700" : "text-emerald-700"}`}>{formatCurrency(contribution.amount, currency)}</span>
              {!readOnly && onEditContribution && <button type="button" aria-label={t("edit")} title={t("edit")} className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => onEditContribution(goal!, contribution)}><Pencil size={13} aria-hidden="true"/></button>}
              {!readOnly && onDeleteContribution && <button type="button" aria-label={t("delete")} title={t("delete")} className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => setDeleteTarget(contribution)}><Trash2 size={13} aria-hidden="true"/></button>}
            </div>
          </li>;
        })}</ul> : <p className="mt-3 text-xs text-slate-500">{t("noSavingsHistory")}</p>}
        {contribTotal > 20 && <div className="mt-3 flex flex-wrap items-center justify-end gap-1 border-t border-gray-100 pt-2">
          <button type="button" disabled={contribLoading || contribPage <= 1} aria-label={commonT("pagination.previous")} className="inline-flex size-8 items-center justify-center rounded-md text-slate-500 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40" onClick={() => setContribPage(page => Math.max(1, page - 1))}><ChevronLeft size={15} aria-hidden="true"/></button>
          <button type="button" disabled={contribLoading || contribEnd >= contribTotal} aria-label={commonT("pagination.next")} className="inline-flex size-8 items-center justify-center rounded-md text-slate-500 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40" onClick={() => setContribPage(page => page + 1)}><ChevronRight size={15} aria-hidden="true"/></button>
          <ResultsPerPage value={contribPageSize} disabled={contribLoading} onChange={changePageSize}><span aria-live="polite">{commonT("pagination.rangeTotal", { start: contribStart, end: contribEnd, count: contribTotal })}</span></ResultsPerPage>
        </div>}
        {deleteTarget && <div role="alertdialog" aria-modal="true" aria-labelledby="delete-contribution-title" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3">
          <p id="delete-contribution-title" className="text-xs font-medium text-rose-900">{t("deleteContributionConfirm")}</p>
          <p className="mt-1 text-xs text-rose-800">{formatCurrency(deleteTarget.amount, currency)}</p>
          <div className="mt-3 flex justify-end gap-2"><Button type="button" size="sm" variant="secondary" disabled={deleteBusy} onClick={() => setDeleteTarget(null)}>{t("cancel")}</Button><Button type="button" size="sm" variant="danger" isLoading={deleteBusy} disabled={deleteBusy} onClick={() => void deleteContribution()}>{t("delete")}</Button></div>
        </div>}
      </section>}
      {collection === "transactions" && !transfer && detail && <section className="mt-6"><h3 className="text-xs font-semibold text-gray-800">{t("paymentHistory")}</h3>{detail.payments?.length ? <ul className="mt-3 divide-y divide-gray-100">{detail.payments.map(payment => <li key={payment.id} className="flex items-center justify-between gap-4 py-3 text-xs"><div><p className="font-medium text-gray-700">{payment.bank_name}</p><p className="mt-1 text-gray-500">{formatDateFromISO(payment.value_date)}</p></div><span className="tabular-nums text-gray-800">{formatCurrency(payment.amount, currency)}</span></li>)}</ul> : <p className="mt-3 text-xs text-gray-500">{t("noPayments")}</p>}</section>}
      {collection === "transactions" && !transfer && record && <TransactionAttachments key={record.id} entryId={record.id} editable={!readOnly}/>}
    </>}
  </SidePanel>;
}
