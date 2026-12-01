import type { ReactNode } from 'react';

export function InfoTable({
  rows,
}: {
  rows: Array<{ label: string; value: ReactNode }>;
}) {
  return (
    <div className="border-ink/10 overflow-hidden border border-dashed">
      <table className="w-full border-collapse text-xs leading-5">
        <tbody className="divide-ink/10 divide-y">
          {rows.map((row) => (
            <tr key={row.label}>
              <th className="text-ink-secondary w-24 px-3 py-1.5 text-left font-medium">
                {row.label}
              </th>
              <td className="text-ink px-3 py-1.5 text-right">{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
