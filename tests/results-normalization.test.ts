import assert from "node:assert/strict";
import { formatResultNumber, normalizeResultBatches, resultNumber } from "../lib/results/normalize-results";
import { getResultsSummaryDestination } from "../lib/results/summary-card-actions";

assert.equal(resultNumber(undefined), null);
assert.equal(resultNumber(null), null);
assert.equal(resultNumber(Number.NaN), null);
assert.equal(resultNumber(""), null);
assert.equal(resultNumber(0), 0);
assert.equal(formatResultNumber(0), "0.00");
assert.equal(formatResultNumber(undefined), "—");
assert.deepEqual(normalizeResultBatches(undefined), []);
assert.deepEqual(normalizeResultBatches([]), []);

const [batch] = normalizeResultBatches([{
  id: "batch-1",
  studentResults: [{
    studentId: "student-1",
    subjectResults: [{ credits: 4, gradePoint: 0, internalMarks: 0, externalMarks: 0, totalMarks: 0, maxMarks: 100, isPassed: false }],
  }],
}]);
assert.equal(batch.batchAverageSgpa, 0, "zero SGPA is a valid value");
assert.equal(batch.studentResults[0].subjectResults[0].iaMarksObtained, 0, "zero internal marks are preserved");
assert.equal(batch.studentResults[0].subjectResults[0].totalWeightedScore, 0, "zero marks produce zero percent");
assert.equal(batch.studentResults[0].cgpa, null, "missing cumulative GPA remains unavailable");

const [noDenominator] = normalizeResultBatches([{
  studentResults: [{ studentId: "student-2", subjectResults: [{ credits: 0, gradePoint: 8, totalMarks: 5, maxMarks: 0 }] }],
}]);
assert.equal(noDenominator.studentResults[0].sgpa, null);
assert.equal(noDenominator.studentResults[0].subjectResults[0].totalWeightedScore, null);
assert.equal(noDenominator.passPercentage, null, "pass rate stays unavailable when result status fields are missing");
assert.equal(normalizeResultBatches({ data: [] }).length, 0);

assert.deepEqual(getResultsSummaryDestination("batches"), { tab: "dashboard", status: "ALL" });
assert.deepEqual(getResultsSummaryDestination("published"), { tab: "dashboard", status: "Published" });
assert.deepEqual(getResultsSummaryDestination("processed"), { tab: "processing" });
assert.deepEqual(getResultsSummaryDestination("passRate"), { tab: "reports", backlogsOnly: false });
assert.deepEqual(getResultsSummaryDestination("backlogs"), { tab: "reports", backlogsOnly: true });
assert.deepEqual(getResultsSummaryDestination("gradingScale"), { tab: "config" });

console.log("Results API normalization regression checks passed.");
