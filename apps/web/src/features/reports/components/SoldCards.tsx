import type { JSX } from 'react';
import type { DailyReportResponse } from '@nayaro/shared';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { RankedBars } from '@/components/charts/BarChart';
import { formatRupees } from '@/lib/money';

export function CategoriesCard({ report }: { readonly report: DailyReportResponse }): JSX.Element {
  return (
    <Card>
      <CardHeader title="Categories" />
      <CardBody>
        {report.categories.length === 0 ? (
          <p className="text-muted-3 text-body">Nothing sold.</p>
        ) : (
          <RankedBars
            quiet
            formatValue={formatRupees}
            rows={[...report.categories]
              .sort((a, b) => b.totalPaisa - a.totalPaisa)
              .map((category) => ({
                key: category.category,
                label: category.category,
                note: `${String(category.quantity)} sold`,
                value: category.totalPaisa,
              }))}
          />
        )}
      </CardBody>
    </Card>
  );
}

export function StaffCard({ report }: { readonly report: DailyReportResponse }): JSX.Element {
  return (
    <Card>
      <CardHeader title="Bills by staff" description="Who issued the bills, by value." />
      <CardBody>
        {report.staff.length === 0 ? (
          <p className="text-muted-3 text-body">No bills issued.</p>
        ) : (
          <RankedBars
            quiet
            formatValue={formatRupees}
            rows={[...report.staff]
              .sort((a, b) => b.grandTotalPaisa - a.grandTotalPaisa)
              .map((row) => ({
                key: row.staff.id,
                label: row.staff.name,
                note: `${String(row.invoiceCount)} bill${row.invoiceCount === 1 ? '' : 's'}`,
                value: row.grandTotalPaisa,
              }))}
          />
        )}
      </CardBody>
    </Card>
  );
}
