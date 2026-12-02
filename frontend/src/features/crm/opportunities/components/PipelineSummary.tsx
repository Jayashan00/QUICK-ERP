import { Target, Banknote, PieChart, CheckCircle2, CircleDot, XCircle } from 'lucide-react';
import type { Opportunity } from '@/features/crm/opportunities/types/opportunity';
import { useTenantCurrency } from '@/features/settings/finance/currency';
import { resolveCrmValueCurrency } from '@/features/crm/valueCurrency';

interface PipelineSummaryProps {
  opportunities: Opportunity[];
}

export function PipelineSummary({ opportunities }: PipelineSummaryProps) {
  const {
    currencyCode,
    convertToBaseAmount,
    formatWholeMoneyInCurrency,
    isLoading: isCurrencyLoading,
    rateDate,
  } = useTenantCurrency();
  const totalCount = opportunities.length;
  const baseTotals = opportunities.reduce(
    (totals, opportunity) => {
      const sourceCurrency = resolveCrmValueCurrency(opportunity.expectedCurrency);
      const baseValue = convertToBaseAmount(opportunity.expectedValue || 0, sourceCurrency);
      if (baseValue === null) {
        totals.unavailableCurrencies.add(sourceCurrency ?? 'unknown');
        return totals;
      }
      totals.total += baseValue;
      totals.weighted += (baseValue * (opportunity.probability || 0)) / 100;
      return totals;
    },
    { total: 0, weighted: 0, unavailableCurrencies: new Set<string>() },
  );
  const hasForeignCurrency = opportunities.some(
    (opportunity) => resolveCrmValueCurrency(opportunity.expectedCurrency) !== currencyCode,
  );
  const isWaitingForRates = isCurrencyLoading && hasForeignCurrency;
  const missingRates = [...baseTotals.unavailableCurrencies].filter((code) => code !== 'unknown');
  const hasMissingRates = baseTotals.unavailableCurrencies.size > 0;
  const formatBaseTotal = (amount: number) => {
    if (isWaitingForRates) return 'Converting…';
    if (hasMissingRates) return 'Rate unavailable';
    return formatWholeMoneyInCurrency(amount, currencyCode);
  };
  const conversionDescription = isWaitingForRates
    ? `Converting to company base currency${currencyCode ? ` (${currencyCode})` : ''}`
    : hasMissingRates
      ? `Missing ${missingRates.join(', ') || 'currency'} exchange rate`
      : `Converted to company base currency${currencyCode ? ` (${currencyCode})` : ''}${rateDate && hasForeignCurrency ? ` using ${rateDate} rates` : ''}`;

  const openCount = opportunities.filter((opp) => opp.status === 'open').length;
  const wonCount = opportunities.filter(
    (opp) => opp.stage === 'closed_won' || opp.status === 'won'
  ).length;
  const lostCount = opportunities.filter(
    (opp) => opp.stage === 'closed_lost' || opp.status === 'lost'
  ).length;

  const cards = [
    { title: 'Total Opportunities', value: totalCount, desc: 'Filtered opportunity records', icon: Target, bg: 'bg-[#6d28d9]' },
    { title: 'Open', value: openCount, desc: 'Currently active deals', icon: CircleDot, bg: 'bg-[#0284c7]' },
    { title: 'Won', value: wonCount, desc: 'Successfully closed', icon: CheckCircle2, bg: 'bg-[#00b85c]' },
    { title: 'Lost', value: lostCount, desc: 'Closed without a sale', icon: XCircle, bg: 'bg-[#e11d48]' },
    { title: 'Pipeline Value', value: formatBaseTotal(baseTotals.total), desc: conversionDescription, icon: Banknote, bg: 'bg-[#7c3aed]' },
    { title: 'Weighted Forecast', value: formatBaseTotal(baseTotals.weighted), desc: conversionDescription, icon: PieChart, bg: 'bg-[#f97316]' },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.title} className="glass-card flex items-start gap-4 rounded-2xl p-5">
            <div className={`flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-sm ${item.bg}`}>
              <Icon size={22} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                {item.title}
              </span>
              <div className="mt-1 truncate text-2xl font-bold tracking-tight text-slate-900">
                {item.value}
              </div>
              <div className="mt-1.5 truncate text-xs font-medium text-slate-600">{item.desc}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
