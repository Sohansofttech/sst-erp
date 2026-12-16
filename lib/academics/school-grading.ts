export interface DbGradingScaleBand {
  grade: string;
  minPercentage: number;
  maxPercentage: number;
  gradePoint: number;
  isPassing: boolean;
  description?: string | null;
}

export interface GradeMatchResult {
  grade: string;
  gradePoint: number;
  isPassing: boolean;
  description: string | null;
}

const DEFAULT_CBSE_BANDS: DbGradingScaleBand[] = [
  { grade: "A1", minPercentage: 91, maxPercentage: 100, gradePoint: 10, isPassing: true, description: "Outstanding" },
  { grade: "A2", minPercentage: 81, maxPercentage: 90.99, gradePoint: 9, isPassing: true, description: "Excellent" },
  { grade: "B1", minPercentage: 71, maxPercentage: 80.99, gradePoint: 8, isPassing: true, description: "Very Good" },
  { grade: "B2", minPercentage: 61, maxPercentage: 70.99, gradePoint: 7, isPassing: true, description: "Good" },
  { grade: "C1", minPercentage: 51, maxPercentage: 60.99, gradePoint: 6, isPassing: true, description: "Above Average" },
  { grade: "C2", minPercentage: 41, maxPercentage: 50.99, gradePoint: 5, isPassing: true, description: "Average" },
  { grade: "D", minPercentage: 33, maxPercentage: 40.99, gradePoint: 4, isPassing: true, description: "Pass" },
  { grade: "E", minPercentage: 0, maxPercentage: 32.99, gradePoint: 0, isPassing: false, description: "Needs Improvement" },
];

export function calculateGradeLetter(percentage: number): string {
  if (percentage >= 91) return "A1";
  if (percentage >= 81) return "A2";
  if (percentage >= 71) return "B1";
  if (percentage >= 61) return "B2";
  if (percentage >= 51) return "C1";
  if (percentage >= 41) return "C2";
  if (percentage >= 33) return "D";
  return "E";
}

export function resolveGradeFromScales(
  percentage: number,
  scales?: DbGradingScaleBand[] | null,
  minPassPercentage?: number
): GradeMatchResult {
  const passThreshold = Number.isFinite(minPassPercentage) ? Number(minPassPercentage) : 33;
  const bands =
    Array.isArray(scales) && scales.length > 0
      ? [...scales].sort((a, b) => Number(b.minPercentage) - Number(a.minPercentage))
      : DEFAULT_CBSE_BANDS;

  const pct = Math.max(0, Math.min(100, Math.round(percentage * 100) / 100));
  const matched =
    bands.find((b) => pct >= Number(b.minPercentage) && pct <= Number(b.maxPercentage)) ||
    bands.find((b) => pct >= Number(b.minPercentage)) ||
    bands[bands.length - 1];

  const isPassing =
    Array.isArray(scales) && scales.length > 0
      ? Boolean(matched.isPassing) && pct >= passThreshold
      : pct >= passThreshold && Boolean(matched.isPassing);

  return {
    grade: matched.grade,
    gradePoint: Number(matched.gradePoint ?? 0),
    isPassing,
    description: matched.description ?? null,
  };
}

export function computeWeightedAssessmentPercentage(params: {
  iaMarks?: number | null;
  iaMax?: number | null;
  examMarks?: number | null;
  examMax?: number | null;
  iaWeightage?: number;
  examWeightage?: number;
}): number | null {
  const iaW = Number.isFinite(params.iaWeightage) ? Number(params.iaWeightage) : 20;
  const exW = Number.isFinite(params.examWeightage) ? Number(params.examWeightage) : 80;
  const hasIa =
    params.iaMarks !== null &&
    params.iaMarks !== undefined &&
    params.iaMax !== null &&
    params.iaMax !== undefined &&
    params.iaMax > 0;
  const hasExam =
    params.examMarks !== null &&
    params.examMarks !== undefined &&
    params.examMax !== null &&
    params.examMax !== undefined &&
    params.examMax > 0;

  if (!hasIa && !hasExam) return null;
  if (hasIa && hasExam) {
    const totalWeight = iaW + exW > 0 ? iaW + exW : 100;
    const iaPct = (Number(params.iaMarks) / Number(params.iaMax)) * 100;
    const exPct = (Number(params.examMarks) / Number(params.examMax)) * 100;
    return Math.round(((iaPct * iaW + exPct * exW) / totalWeight) * 100) / 100;
  }
  if (hasExam) {
    return Math.round(((Number(params.examMarks) / Number(params.examMax)) * 100) * 100) / 100;
  }
  return Math.round(((Number(params.iaMarks) / Number(params.iaMax)) * 100) * 100) / 100;
}
