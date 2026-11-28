import { useState } from "react";
import { useTranslation } from "react-i18next";
import SidePanel, { SidePanelDetails } from "@/components/Modal/SidePanel";
import Button from "@/shared/ui/Button";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { formatCurrency, formatDateFromISO } from "@/lib";
import type { PersonalSettledActivity } from "../types";

export default function PersonalSettledActivityPreview({ item, currency, onClose, onReverse }: {
  item: PersonalSettledActivity | null; currency: string; onClose(): void; onReverse?(item: PersonalSettledActivity): Promise<void>;
}) {
  const { t } = useTranslation("personal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!item) return <SidePanel isOpen={false} title="" onClose={onClose}><></></SidePanel>;
  const transfer = item.kind === "transfer";
  const itemCurrency = (item.currency || currency || "").toUpperCase();
  const baseCurrency = (item.base_currency || currency || "").toUpperCase();
  const bankCurrency = (item.bank_currency || "").toUpperCase();
  const receivedCurrency = (item.bank_amount != null ? bankCurrency : itemCurrency) || undefined;
  const originalCurrency = (item.original_currency || itemCurrency).toUpperCase();
  const originalAmount = item.original_amount ?? item.transaction_amount;
  const crossCurrency = Boolean(
    originalCurrency && receivedCurrency && originalCurrency !== receivedCurrency
  );
  const fields = [
    { label: t("kind"), value: t(item.kind) },
    { label: t("value_date"), value: formatDateFromISO(item.value_date) },
    { label: t("settlementAmount"), value: formatCurrency(item.bank_amount ?? item.amount, transfer ? baseCurrency : receivedCurrency) },
    { label: t("balance"), value: item.running_balance != null ? formatCurrency(item.running_balance, baseCurrency || undefined) : "—" },
    ...(transfer ? [
      { label: t("source_bank_id"), value: item.source_bank_name || "—" },
      { label: t("destination_bank_id"), value: item.destination_bank_name || "—" },
    ] : [
      { label: t("bank_name"), value: item.bank_name || "—" },
      { label: t("due_date"), value: formatDateFromISO(item.due_date) },
      { label: t("transactionAmount"), value: formatCurrency(originalAmount, originalCurrency || undefined) },
      ...(crossCurrency ? [
        { label: t("exchangeRate"), value: item.exchange_rate ? `${item.exchange_rate} (${originalCurrency} → ${receivedCurrency})` : "—" },
      ] : []),
      { label: t("remaining"), value: formatCurrency(item.open_amount, itemCurrency || undefined) },
      { label: t("category_name"), value: item.category_name || "—" },
      ...(item.installment_count && item.installment_count > 1 ? [{ label: t("installment_index"), value: `${item.installment_index || 1} / ${item.installment_count}` }] : []),
    ]),
    { label: t("status"), value: t("settled") },
  ];
  return <SidePanel isOpen title={item.description || t("untitledTransaction")} eyebrow={t(transfer ? "transfer" : "settlement")} onClose={onClose} footer={onReverse ? <Button variant="secondary" isLoading={busy} disabled={busy} onClick={() => { setBusy(true); setError(""); void onReverse(item).then(onClose).catch(cause => setError(apiErrorMessage(cause, t("error")))).finally(() => setBusy(false)); }}>{t("reverseActivity")}</Button> : undefined}>
    <SidePanelDetails fields={fields}/>
    {error && <p role="alert" className="mt-4 text-xs text-red-700">{error}</p>}
    {!transfer && item.notes && <section className="mt-6"><h3 className="mb-2 text-xs font-semibold text-gray-800">{t("notes")}</h3><p className="whitespace-pre-wrap text-sm leading-6 text-gray-600">{item.notes}</p></section>}
  </SidePanel>;
}
