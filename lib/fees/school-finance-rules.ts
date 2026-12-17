export interface FeeInstalmentScheduleItem {
  label: string;
  percentage: number;
  dueDate?: string;
}

export interface FeeLineItemInput {
  description: string;
  amount: number;
}

export interface InstalmentInvoiceDraft {
  instalmentNumber: number;
  instalmentLabel: string;
  title: string;
  totalAmount: number;
  dueDate: Date;
  items: FeeLineItemInput[];
}

export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function buildInstalmentInvoiceDrafts(params: {
  title: string;
  baseTotalAmount: number;
  defaultDueDate: Date;
  baseItems?: FeeLineItemInput[];
  instalments?: FeeInstalmentScheduleItem[];
  transportFeeAmount?: number;
  transportRouteLabel?: string | null;
  hostelFeeAmount?: number;
  hostelRoomLabel?: string | null;
}): InstalmentInvoiceDraft[] {
  const effectiveItems: FeeLineItemInput[] =
    params.baseItems && params.baseItems.length > 0
      ? params.baseItems.map((it) => ({
          description: it.description,
          amount: roundMoney(Number(it.amount) || 0),
        }))
      : [{ description: params.title, amount: roundMoney(params.baseTotalAmount) }];

  if (params.transportFeeAmount && params.transportFeeAmount > 0) {
    effectiveItems.push({
      description: params.transportRouteLabel
        ? `Transport Fee (${params.transportRouteLabel})`
        : "Transport Fee",
      amount: roundMoney(params.transportFeeAmount),
    });
  }

  if (params.hostelFeeAmount && params.hostelFeeAmount > 0) {
    effectiveItems.push({
      description: params.hostelRoomLabel
        ? `Hostel Fee (${params.hostelRoomLabel})`
        : "Hostel Fee",
      amount: roundMoney(params.hostelFeeAmount),
    });
  }

  const combinedTotal = roundMoney(
    effectiveItems.reduce((sum, it) => sum + Number(it.amount || 0), 0)
  );

  const validInstalments = (params.instalments || []).filter(
    (inst) => Number.isFinite(Number(inst.percentage)) && Number(inst.percentage) > 0
  );

  if (validInstalments.length <= 1) {
    const singleDueDate =
      validInstalments[0]?.dueDate && !Number.isNaN(new Date(validInstalments[0].dueDate).getTime())
        ? new Date(validInstalments[0].dueDate)
        : params.defaultDueDate;
    return [
      {
        instalmentNumber: 1,
        instalmentLabel: validInstalments[0]?.label || "Full Payment",
        title: params.title,
        totalAmount: combinedTotal,
        dueDate: singleDueDate,
        items: effectiveItems,
      },
    ];
  }

  const pctSum = validInstalments.reduce((s, i) => s + Number(i.percentage), 0) || 100;
  let allocatedTotal = 0;

  return validInstalments.map((inst, index) => {
    const isLast = index === validInstalments.length - 1;
    const ratio = Number(inst.percentage) / pctSum;
    const shareTotal = isLast
      ? roundMoney(combinedTotal - allocatedTotal)
      : roundMoney(combinedTotal * ratio);
    allocatedTotal = roundMoney(allocatedTotal + shareTotal);

    const parsedDue =
      inst.dueDate && !Number.isNaN(new Date(inst.dueDate).getTime())
        ? new Date(inst.dueDate)
        : new Date(params.defaultDueDate.getTime() + index * 30 * 86400000);

    // Split items proportionally and adjust rounding delta on last item
    let itemRunning = 0;
    const instItems = effectiveItems.map((it, itIdx) => {
      const isLastItem = itIdx === effectiveItems.length - 1;
      const itAmount = isLastItem
        ? roundMoney(shareTotal - itemRunning)
        : roundMoney(it.amount * (shareTotal / (combinedTotal || 1)));
      itemRunning = roundMoney(itemRunning + itAmount);
      return {
        description: `${it.description} (${inst.label || `Instalment ${index + 1}`})`,
        amount: Math.max(0, itAmount),
      };
    });

    const label = inst.label?.trim() || `Instalment ${index + 1}`;
    return {
      instalmentNumber: index + 1,
      instalmentLabel: label,
      title: `${params.title} — ${label}`,
      totalAmount: shareTotal,
      dueDate: parsedDue,
      items: instItems,
    };
  });
}

export function calculateOverdueLateFee(params: {
  outstandingAmount: number;
  dueDate: Date | string;
  asOfDate?: Date;
  graceDays?: number;
  lateFeePerDay?: number;
  lateFeeMaxAmount?: number | null;
  alreadyAppliedLateFee?: number;
}): {
  overdueDays: number;
  chargeableDays: number;
  targetLateFee: number;
  incrementalLateFee: number;
} {
  const outstanding = Number(params.outstandingAmount || 0);
  if (outstanding <= 0) {
    return { overdueDays: 0, chargeableDays: 0, targetLateFee: 0, incrementalLateFee: 0 };
  }

  const perDay = Number(params.lateFeePerDay || 0);
  if (perDay <= 0) {
    return { overdueDays: 0, chargeableDays: 0, targetLateFee: 0, incrementalLateFee: 0 };
  }

  const due = new Date(params.dueDate);
  const asOf = params.asOfDate ? new Date(params.asOfDate) : new Date();
  const dueUtc = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  const asOfUtc = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());

  const overdueDays = Math.max(0, Math.floor((asOfUtc - dueUtc) / 86400000));
  const grace = Math.max(0, Math.floor(Number(params.graceDays || 0)));
  const chargeableDays = Math.max(0, overdueDays - grace);

  if (chargeableDays <= 0) {
    return { overdueDays, chargeableDays: 0, targetLateFee: 0, incrementalLateFee: 0 };
  }

  const rawTarget = roundMoney(chargeableDays * perDay);
  const cap =
    params.lateFeeMaxAmount !== null &&
    params.lateFeeMaxAmount !== undefined &&
    Number(params.lateFeeMaxAmount) > 0
      ? Number(params.lateFeeMaxAmount)
      : Infinity;
  const targetLateFee = Math.min(cap, rawTarget);
  const already = Math.max(0, Number(params.alreadyAppliedLateFee || 0));
  const incrementalLateFee = Math.max(0, roundMoney(targetLateFee - already));

  return {
    overdueDays,
    chargeableDays,
    targetLateFee,
    incrementalLateFee,
  };
}
