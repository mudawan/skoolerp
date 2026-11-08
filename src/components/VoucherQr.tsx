import React, { useMemo } from 'react';
import { qrRuns, qrModules } from '../utils/voucherQr';

/** QR code of a voucher number, drawn as one SVG path so it prints crisply at any size. */
export const VoucherQr: React.FC<{ value: string; sizeMm?: number; className?: string }> = ({ value, sizeMm = 24, className }) => {
  const { n, d } = useMemo(() => {
    const n = qrModules(value).length;
    const d = qrRuns(value)
      .map((r) => `M${r.col} ${r.row}h${r.len}v1h${-r.len}z`)
      .join('');
    return { n, d };
  }, [value]);
  return (
    <svg
      viewBox={`0 0 ${n} ${n}`}
      width={`${sizeMm}mm`}
      height={`${sizeMm}mm`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code for voucher ${value}`}
      className={className}
    >
      <path d={d} fill="#000" />
    </svg>
  );
};
