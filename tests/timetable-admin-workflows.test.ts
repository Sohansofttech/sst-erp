import assert from "node:assert/strict";
import { test } from "node:test";
import { DayOfWeek } from "@prisma/client";
import { NextRequest } from "next/server";
import { DELETE as clearDayRoute } from "../app/api/admin/timetable/clear-day/route";
import {
  clearTimetableDay,
  type ClearTimetableDayWhere,
} from "../lib/timetable/clear-day";
import {
  persistPeriodSchedule,
  validatePeriodSchedule,
  type PeriodScheduleEntry,
  type PeriodScheduleScope,
  type PeriodScheduleWrite,
} from "../lib/timetable/period-schedule";

const validPeriods: PeriodScheduleEntry[] = [
  {
    id: "period-1",
    periodNumber: 1,
    label: "Period 1",
    startTime: "09:00",
    endTime: "09:45",
    type: "Teaching",
    durationMinutes: 45,
    isBreak: false,
  },
  {
    id: "break-1",
    periodNumber: 0,
    label: "Morning Tea",
    startTime: "09:45",
    endTime: "10:00",
    type: "Break",
    durationMinutes: 15,
    isBreak: true,
  },
];

test("bell schedule rejects invalid ranges and overlapping periods", () => {
  assert.deepEqual(validatePeriodSchedule(validPeriods), { valid: true });
  assert.equal(
    validatePeriodSchedule([
      ...validPeriods,
      { ...validPeriods[1], id: "period-2", label: "Period 2", startTime: "09:59", endTime: "10:30" },
    ]).valid,
    false
  );
  assert.equal(
    validatePeriodSchedule([{ ...validPeriods[0], startTime: "09:60" }]).valid,
    false
  );
});

test("bell schedule persistence updates scoped rows without deleting omitted records", async () => {
  const scope: PeriodScheduleScope = { institutionId: "institution-1", academicYearId: "year-1" };
  let saved: PeriodScheduleWrite[] | undefined;
  const repository = {
    findExisting: async (actualScope: PeriodScheduleScope) => {
      assert.deepEqual(actualScope, scope);
      return validPeriods.map(({ id, periodNumber }) => ({ id, periodNumber }));
    },
    save: async (actualScope: PeriodScheduleScope, writes: PeriodScheduleWrite[]) => {
      assert.deepEqual(actualScope, scope);
      saved = writes;
    },
  };

  await persistPeriodSchedule(repository, scope, [
    { ...validPeriods[0], startTime: "09:05", endTime: "09:45" },
    validPeriods[1],
  ]);
  assert.equal(saved?.length, 2);
  assert.equal(saved?.[0].startTime, "09:05");
  assert.equal(saved?.[0].durationMinutes, 40);

  await assert.rejects(
    persistPeriodSchedule(repository, scope, [validPeriods[0]]),
    /schedule is incomplete/
  );
  assert.equal(saved?.length, 2);
});

test("Clear Day passes exact tenant, division, class, section, year, term and day scope", async () => {
  let deletedWhere: ClearTimetableDayWhere | undefined;
  const result = await clearTimetableDay(
    {
      findClass: async (input) => {
        assert.deepEqual(input, {
          institutionId: "institution-1",
          divisionId: "division-1",
          classId: "class-1",
        });
        return { id: "class-1" };
      },
      findSection: async (input) => {
        assert.deepEqual(input, {
          institutionId: "institution-1",
          classId: "class-1",
          sectionId: "section-1",
        });
        return { id: "section-1" };
      },
      deleteSlots: async (where) => {
        deletedWhere = where;
        return { count: 2 };
      },
    },
    {
      institutionId: "institution-1",
      divisionId: "division-1",
      classId: "class-1",
      sectionId: "section-1",
      dayOfWeek: DayOfWeek.MONDAY,
      academicYearId: "year-1",
      academicTermId: "term-1",
    }
  );

  assert.deepEqual(result, { success: true, deletedCount: 2 });
  assert.deepEqual(deletedWhere, {
    institutionId: "institution-1",
    sectionId: "section-1",
    dayOfWeek: DayOfWeek.MONDAY,
    academicYearId: "year-1",
    academicTermId: "term-1",
    sectionRel: { is: { id: "section-1", classId: "class-1", institutionId: "institution-1" } },
  });
});

test("Clear Day refuses mismatched classes without deleting sessions", async () => {
  let deleteCalled = false;
  const result = await clearTimetableDay(
    {
      findClass: async () => null,
      findSection: async () => {
        throw new Error("Section lookup should not run after class scope fails.");
      },
      deleteSlots: async () => {
        deleteCalled = true;
        return { count: 0 };
      },
    },
    {
      institutionId: "institution-1",
      divisionId: "division-1",
      classId: "other-class",
      sectionId: "section-1",
      dayOfWeek: DayOfWeek.MONDAY,
      academicYearId: "year-1",
      academicTermId: null,
    }
  );

  assert.deepEqual(result, {
    success: false,
    status: 404,
    error: "Class not found in this institution or division.",
  });
  assert.equal(deleteCalled, false);
});

test("Clear Day rejects unauthenticated requests before performing deletions", async () => {
  const response = await clearDayRoute(
    new NextRequest("http://localhost/api/admin/timetable/clear-day", { method: "DELETE" })
  );
  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});
