import type { TFunction } from "i18next";

/**
 * Standard P&L template lines are stored with English names. Custom line names
 * must remain untouched, so map only the known template labels to locale keys.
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

export function pnlLineLabel(label: string, t: TFunction): string {
  const key = LINE_LABEL_KEYS[label];
  return key ? t(`report.lines.${key}`, { defaultValue: label }) : label;
}
