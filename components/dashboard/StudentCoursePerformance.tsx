"use client";

import React, { useState } from "react";

type StudentProgressTab = "overview" | "attendance" | "coursework" | "marks" | "credits";

type StudentCourse = {
  code: string;
  name: string;
  faculty: string;
  credits: number;
  marks: number;
  grade: string;
  theoryPct: number;
  labPct: number;
  pendingTasks: number;
  attendanceLabel: string;
};

const STUDENT_PROGRESS_TABS: { id: StudentProgressTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "attendance", label: "Attendance Health" },
  { id: "coursework", label: "Coursework & Labs" },
  { id: "marks", label: "Internal Marks" },
  { id: "credits", label: "Credit Distribution" },
];

export const StudentCoursePerformance = React.memo(function StudentCoursePerformance({
  courses,
  currentSemester,
}: {
  courses: StudentCourse[];
  currentSemester: number;
}) {
  const [activeTab, setActiveTab] = useState<StudentProgressTab>("overview");
  const enrolledCourses = courses;

  return (
          <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs mb-6 overflow-hidden">
            {/* Header with Title & Tab Filter Switcher */}
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-[#1E293B]">
                    Course Progress & Academic Performance
                  </h2>
                </div>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Semester {currentSemester || 1} • Enrolled subjects, attendance health & syllabus coverage
                </p>
              </div>

              {/* Interactive Tab Switcher */}
              <div
                role="tablist"
                aria-label="Course and Academic Information"
                className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0"
              >
                {STUDENT_PROGRESS_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    id={`tab-${tab.id}`}
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    aria-controls={`tabpanel-${tab.id}`}
                    tabIndex={activeTab === tab.id ? 0 : -1}
                    onClick={() => setActiveTab(tab.id as StudentProgressTab)}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all shrink-0 cursor-pointer ${
                      activeTab === tab.id
                        ? "bg-[#F5A000] text-white shadow-xs"
                        : "text-[#64748B] hover:text-[#1E293B] hover:bg-[#EEF1F5]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tab Contents: Course Progress Grid */}
            <div
              id={`tabpanel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTab}`}
              className="p-6"
            >
              {enrolledCourses.length === 0 ? (
                <div className="py-12 text-center border-2 border-dashed border-[#E2E8F0] rounded-xl bg-[#F8FAFC]">
                  <p className="text-xs font-semibold text-[#1E293B]">No enrolled courses or subject attendance records found.</p>
                  <p className="text-[11px] text-[#64748B] mt-1">Course progress, internal marks, and attendance metrics will appear once academic subjects are assigned.</p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {enrolledCourses.map((course, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#123B5A]/30 transition-all shadow-xs space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#D97706] uppercase inline-block mb-1">
                              {course.code}
                            </span>
                            <h4 className="text-xs font-bold text-[#1E293B] truncate" title={course.name}>
                              {course.name}
                            </h4>
                          </div>
                          <span className="text-[11px] font-bold text-[#123B5A] shrink-0 bg-[#EEF1F5] px-2 py-0.5 rounded-md">
                            {activeTab === "attendance"
                              ? course.attendanceLabel
                              : activeTab === "marks"
                              ? `${course.marks}/100 (${course.grade})`
                              : activeTab === "coursework"
                              ? course.pendingTasks > 0
                                ? "1 Due"
                                : "Submitted"
                              : activeTab === "credits"
                              ? `${course.credits} Credits`
                              : course.attendanceLabel}
                          </span>
                        </div>

                        {/* Dual-Color Segmented Progress Bar */}
                        <div className="w-full h-2 rounded-full bg-[#EEF1F5] overflow-hidden flex">
                          <div
                            style={{ width: `${course.theoryPct}%` }}
                            className="h-full bg-[#123B5A]"
                            title={`Lecture Attendance: ${course.theoryPct}%`}
                          />
                          <div
                            style={{ width: `${course.labPct}%` }}
                            className="h-full bg-[#F5A000]"
                            title={`Lab & Practical: ${course.labPct}%`}
                          />
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-[#64748B] pt-0.5">
                          <span className="truncate">Faculty: {course.faculty}</span>
                          <span className="font-semibold text-[#1E293B] shrink-0">{course.credits} Credits</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Bottom Summary Strip */}
                  <div className="mt-5 pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between text-xs text-[#64748B]">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#123B5A]" />
                      <span>Lecture Attendance (Theory)</span>
                      <span className="w-2 h-2 rounded-full bg-[#F5A000] ml-2" />
                      <span>Practical Labs & Coursework</span>
                    </div>
                    <span className="font-semibold text-[#1E293B]">
                      Semester Load: {enrolledCourses.length} Enrolled Subject{enrolledCourses.length === 1 ? "" : "s"} • {enrolledCourses.reduce((acc, c) => acc + (c.credits || 0), 0)} Total Credits
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

  );
});
