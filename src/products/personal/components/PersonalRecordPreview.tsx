import TransactionAttachments from "./TransactionAttachments";
import { useEffect, useState } from "react";
import { personalApi } from "../services/api";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { useTranslation } from "react-i18next";
import SidePanel, { SidePanelDetails } from "@/components/Modal/SidePanel";
import Button from "@/shared/ui/Button";
import DataTable, { type Column } from "@/shared/ui/DataTable";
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
  const [selectedContribution, setSelectedContribution] = useState<PersonalGoalContribution | null>(null);
  useEffect(() => {
    setContribPage(1);
    setContribPageSize(20);
  }, [goalId]);
  useEffect(() => {
    setContributions([]);
    setContribTotal(0);
    setContribError("");
    setSelectedContribution(null);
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
  const contributionPager = {
    index: contribPage - 1,
    pageSize: contribPageSize,
    setPageSize: changePageSize,
    totalCount: contribTotal,
    items: contributions,
    canPrev: !contribLoading && contribPage > 1,
    canNext: !contribLoading && contribEnd < contribTotal,
    loading: contribLoading,
    prev: () => setContribPage(page => Math.max(1, page - 1)),
    next: () => setContribPage(page => page + 1),
  };
  const contributionColumns: Column<PersonalGoalContribution>[] = [
    {
      key: "created_at",
      label: t("value_date"),
      render: contribution => <div className="min-w-0"><p className="whitespace-nowrap text-xs tabular-nums">{formatDateTimeFromISO(contribution.created_at)}</p>{contribution.actor_name && <p className="mt-0.5 text-[10px] text-gray-400">{contribution.actor_name}</p>}</div>,
    },
    {
      key: "note",
      label: t("notes"),
      render: contribution => <span className="text-xs text-gray-600">{contribution.note || t("noNote")}</span>,
    },
    {
      key: "amount",
      label: t("amount"),
      mobile: true,
      render: contribution => <span className={`block text-right text-xs font-medium tabular-nums ${Number(contribution.amount) < 0 ? "text-rose-700" : "text-emerald-700"}`}>{formatCurrency(contribution.amount, currency)}</span>,
    },
  ];
  return <><SidePanel isOpen={!!record} loading={!!id && !loaded && !error} skeletonRows={fields.length} title={collection === "categories" ? String(values.name || "") : String(values.description || values.name || "")} eyebrow={t(transfer ? "transfer" : collection)} onClose={onClose} footer={loaded && !readOnly ? <>
    {!transfer && <Button variant="secondary" onClick={() => { onClose(); onEdit(loaded); }}>{t("edit")}</Button>}
    {collection === "transactions" && !transfer && values.status !== "settled" && <Button onClick={() => { onClose(); onSettle(loaded); }}>{t("settle")}</Button>}
    {collection === "goals" && <Button onClick={() => { onClose(); onContribute(loaded); }}>{t("contribute")}</Button>}
  </> : undefined}>
    {error ? <div role="alert" className="space-y-3 text-xs text-red-700"><p>{error}</p><Button variant="secondary" onClick={() => setRetry(value => value + 1)}>{t("retry")}</Button></div> : loaded && <>
      <SidePanelDetails fields={fields.map(key => ({ label: t(key === "saved" ? "savedAmount" : key), value: format(key) }))}/>
      {collection === "goals" && <section className="mt-6">
        <h3 className="text-xs font-semibold text-gray-800">{t("savingsHistory")}</h3>
        <div className="mt-3">
          <DataTable<PersonalGoalContribution>
            items={contributions}
            columns={contributionColumns}
            pager={contributionPager}
            pagination={contribTotal > 20}
            frame={false}
            fitContent
            initialWidths={[38, 44, 18]}
            rowHeight={40}
            emptyLabel={t("noSavingsHistory")}
            busy={contribLoading}
            error={contribError}
            editLabel={t("edit")}
            deleteLabel={t("delete")}
            deleteConfirmText={() => t("deleteContributionConfirm")}
            deleteConfirmLabel={t("delete")}
            canEdit={!readOnly && !!onEditContribution}
            canDelete={!readOnly && !!onDeleteContribution}
            selectable={false}
            onInspect={setSelectedContribution}
            onEdit={contribution => onEditContribution?.(goal!, contribution)}
            onDelete={contribution => onDeleteContribution ? onDeleteContribution(goal!, contribution) : Promise.resolve()}
          />
        </div>
      </section>}
      {collection === "transactions" && !transfer && detail && <section className="mt-6"><h3 className="text-xs font-semibold text-gray-800">{t("paymentHistory")}</h3>{detail.payments?.length ? <ul className="mt-3 divide-y divide-gray-100">{detail.payments.map(payment => <li key={payment.id} className="flex items-center justify-between gap-4 py-3 text-xs"><div><p className="font-medium text-gray-700">{payment.bank_name}</p><p className="mt-1 text-gray-500">{formatDateFromISO(payment.value_date)}</p></div><span className="tabular-nums text-gray-800">{formatCurrency(payment.amount, currency)}</span></li>)}</ul> : <p className="mt-3 text-xs text-gray-500">{t("noPayments")}</p>}</section>}
      {collection === "transactions" && !transfer && record && <TransactionAttachments key={record.id} entryId={record.id} editable={!readOnly}/>}
    </>}
  </SidePanel>
  {selectedContribution && goal && <SidePanel
    isOpen
    stackDepth={1}
    onClose={() => setSelectedContribution(null)}
    title={selectedContribution.note || t("savingEntry")}
    eyebrow={t("savingsHistory")}
    footer={<div className="flex w-full items-center justify-between gap-2"><Button type="button" variant="secondary" onClick={() => setSelectedContribution(null)}>{t("back")}</Button>{!readOnly && onEditContribution && <Button type="button" onClick={() => { const contribution = selectedContribution; setSelectedContribution(null); onEditContribution(goal, contribution); }}>{t("edit")}</Button>}</div>}
  >
    <SidePanelDetails fields={[
      { label: t("amount"), value: <span className={Number(selectedContribution.amount) < 0 ? "text-rose-700" : "text-emerald-700"}>{formatCurrency(selectedContribution.amount, currency)}</span> },
      { label: t("value_date"), value: formatDateTimeFromISO(selectedContribution.created_at) },
      { label: t("goal"), value: goal.name },
      { label: t("notes"), value: selectedContribution.note || "—" },
      { label: t("recordedBy"), value: selectedContribution.actor_name || "—" },
    ]}/>
  </SidePanel>}
  </>;
}
