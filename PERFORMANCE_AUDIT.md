> **[SUPERSEDED — 2026-12-04]**  
> Performance findings and index recommendations in this historical audit have been superseded by Phase 3 Stage B (`PR #96`), Stage C ([docs/PHASE3_STAGE_C_INDEX_OPTIMIZATION_AUDIT.md](docs/PHASE3_STAGE_C_INDEX_OPTIMIZATION_AUDIT.md)), and [docs/DB_001_TO_DB_042_POST_PR88_FINAL_AUDIT.md](docs/DB_001_TO_DB_042_POST_PR88_FINAL_AUDIT.md). Live index DDL (`DB-020`) remains pending database approval.

# Performance Audit Report — sst-erp

**Date:** November 27, 2026  
**Auditor:** Senior Next.js / Prisma Performance Engineer  
**System Scope:** Multi-tenant School ERP (Next.js 16, React 19, Prisma 7.10 with `@prisma/adapter-pg`, Supabase PostgreSQL via connection pooler).  
**Portals Audited:** Super Admin (`/super-admin`), Institution Admin (`/admin`), Teacher (`/campus/[slug]/teacher`), Student (`/student`), Parent (`/parent`).

---

## Executive Summary

The audit identified several architectural, database, and client-side bottlenecks causing high latency, unresponsive buttons, slow initial page loads, and multi-hop navigation delays:

1. **Client Bundle Bloat & Re-render Cascades (High):**  
   `lib/store.tsx` (7,308 lines) statically imports the entire `lib/mock-data.ts` (234.7 KB) at the top level and instantiates an unmemoized context object literal on every render. Because `AdminLayout` wraps all admin routes in `<InstitutionProvider>`, every single admin page downloads 234+ KB of initial mock data and triggers full-tree re-renders on any state change.

2. **N+1 Database Queries on Critical Write Paths (High):**  
   In `lib/services/teacher.service.ts` (`saveIAMarks`), saving student marks loops sequentially through up to 60 students, executing `assessment_records.findFirst` on each iteration inside a transaction.

3. **Frontend Multi-hop Redirect Waterfalls (High):**  
   `/student/dashboard` and `/parent/dashboard` are client-side components that render a blank spinner and wait for `useEffect` to trigger `router.replace("/dashboard")`. Combined with `/student` and `/parent` server redirects, users experience multi-hop redirect chains and layout flashes.

4. **Duplicate API Fetch Waterfalls (`/api/auth/me`) (High):**  
   Multiple components (`AdminLayout`, `MustChangePasswordBanner`, page-level guards) independently trigger concurrent `fetch('/api/auth/me')` requests on initial render, each executing 4–5 database queries against the connection pool.

5. **Missing Database Indexes on Hot Filter Columns (High):**  
   High-frequency WHERE predicates on `timetable_slots(teacherId, institutionId)`, `attendance_records(institutionId, date, subjectId)`, and `students(institutionId, currentSemester, currentSection)` lack covering indexes, forcing table and index range scans.

6. **Sequential Validation Awaits (Medium):**  
   Action paths such as `submitAttendance` execute 5 independent database checks sequentially before beginning batch writes.

7. **Search Inputs Without Debounce (Medium):**  
   Search filters across Student, Staff, Guardian, Admission, and Attendance rosters update state on every keystroke without debouncing, recalculating derived lists on every letter.

---

## Detailed Findings Matrix

| ID | Impact | Category | File & Line | Cause | Proposed Fix |
|---|---|---|---|---|---|
| **PERF-01** | **High** | Client Bundle & Context | [lib/store.tsx#L7077-L7298](file:///d:/sst-erp_1/sst-erp/lib/store.tsx#L7077-L7298) | `InstitutionContext.Provider` returns a new unmemoized object literal on every render. All consumers (`Header`, `Sidebar`, pages) re-render needlessly. | Wrap `value` in `useMemo` with proper state dependencies. |
| **PERF-02** | **High** | Client Bundle | [lib/store.tsx#L89-L130](file:///d:/sst-erp_1/sst-erp/lib/store.tsx#L89-L130) | Top-level static import of 234.7 KB `lib/mock-data.ts` bundled into every admin client chunk. | Lazy-load mock data fallbacks via dynamic imports so they are excluded from initial chunks. |
| **PERF-03** | **High** | Database N+1 | [lib/services/teacher.service.ts#L2180-L2215](file:///d:/sst-erp_1/sst-erp/lib/services/teacher.service.ts#L2180-L2215) | In `saveIAMarks`, sequential loop runs `tx.assessment_records.findFirst` for each student in the assessment. | Batch fetch all existing records with `findMany({ where: { studentId: { in: studentIds } } })` and map in memory before writing. |
| **PERF-04** | **High** | Redirect Waterfalls | [app/student/dashboard/page.tsx#L1-L21](file:///d:/sst-erp_1/sst-erp/app/student/dashboard/page.tsx#L1-L21), [app/parent/dashboard/page.tsx#L1-L21](file:///d:/sst-erp_1/sst-erp/app/parent/dashboard/page.tsx#L1-L21) | Client-side `useEffect` + `router.replace("/dashboard")` causes client boot delays and blank spinner flashes. | Replace client redirect components with server-side `redirect("/dashboard")`. |
| **PERF-05** | **High** | Network & DB Contention | [components/layout/AdminLayout.tsx#L126](file:///d:/sst-erp_1/sst-erp/components/layout/AdminLayout.tsx#L126), [components/shared/MustChangePasswordBanner.tsx#L24](file:///d:/sst-erp_1/sst-erp/components/shared/MustChangePasswordBanner.tsx#L24) | Concurrent duplicate requests to `/api/auth/me` on every admin page load, running 4-5 DB queries each. | Deduplicate in-flight requests on the client and pass session context down. |
| **PERF-06** | **High** | Database Query Hotspot | [prisma/schema.prisma#L1121](file:///d:/sst-erp_1/sst-erp/prisma/schema.prisma#L1121), [prisma/schema.prisma#L2435](file:///d:/sst-erp_1/sst-erp/prisma/schema.prisma#L2435) | Missing composite indexes on `timetable_slots(teacherId, institutionId)` and `attendance_records(institutionId, date, subjectId)`. | Formulate additive, non-blocking `CREATE INDEX CONCURRENTLY IF NOT EXISTS` statements for review. |
| **PERF-07** | **Medium** | Server Concurrency | [lib/services/teacher.service.ts#L1704-L1765](file:///d:/sst-erp_1/sst-erp/lib/services/teacher.service.ts#L1704-L1765) | `submitAttendance` runs 5 sequential awaits for section, subject, student enrollment, and existing session checks. | Parallelize independent validations using `Promise.all`. |
| **PERF-08** | **Medium** | Server Concurrency | [lib/services/teacher.service.ts#L731-L735](file:///d:/sst-erp_1/sst-erp/lib/services/teacher.service.ts#L731-L735) | `getTeacherDashboardOverview` runs `getSectionStudents` across all class allocations with repeated unindexed lookups. | Optimize roster aggregation and prune unnecessary guardian relation queries. |
| **PERF-09** | **Medium** | Build & Chunking | [next.config.ts#L1-L27](file:///d:/sst-erp_1/sst-erp/next.config.ts#L1-L27) | `next.config.ts` lacks `optimizePackageImports` for heavy icon (`lucide-react`) and component libraries (`radix-ui`). | Enable `optimizePackageImports: ['lucide-react', 'radix-ui', 'sonner']`. |
| **PERF-10** | **Medium** | UI Responsiveness | Search inputs across Admin Students, Staff, Guardians, Admissions & Teacher Attendance | Keystroke state updates execute un-debounced, causing CPU-intensive list filter re-computations. | Apply 300ms debounce to search filter inputs while keeping typing inputs immediately responsive. |
| **PERF-11** | **Medium** | Button Responsiveness | [app/campus/[slug]/teacher/attendance/page.tsx#L407](file:///d:/sst-erp_1/sst-erp/app/campus/[slug]/teacher/attendance/page.tsx#L407) | Attendance marking buttons and save actions lack immediate transition feedback / double-click protection. | Implement pending state spinners and disabled button states during async transitions. |
| **PERF-12** | **Low** | Database Payload | [app/api/student/attendance/route.ts#L64-L70](file:///d:/sst-erp_1/sst-erp/app/api/student/attendance/route.ts#L64-L70) | `include: { subject: true }` fetches all subject model columns instead of targeting `{ id, name, code }`. | Replace `include` with targeted `select` on `attendanceRecord.findMany`. |
| **PERF-13** | **Low** | Safe Tenant Caching | [lib/services/institution-admin.service.ts#L2742](file:///d:/sst-erp_1/sst-erp/lib/services/institution-admin.service.ts#L2742) | Rarely changing data (academic years, departments, courses) queried from DB on every page refresh. | Apply short-lived multi-tenant cache keys (`inst:${institutionId}:...`) with invalidation on writes. |

---

## Recommended Non-Blocking Database Indexes (For Approval)

> **Important:** As mandated by Rule 3, no index changes are applied to the live database. The SQL below is prepared for explicit review:

```sql
-- 1. Accelerates Teacher Timetable and Subject Allocation queries
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_timetable_slots_inst_teacher 
  ON timetable_slots ("institutionId", "teacherId", "status");

-- 2. Accelerates Attendance Sessions, Verification and Deletions
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_attendance_records_inst_date_subj 
  ON attendance_records ("institutionId", "date", "subjectId");

-- 3. Accelerates Student Section Roster Lookups
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_students_inst_sem_sec_status 
  ON students ("institutionId", "currentSemester", "currentSection", "status");

-- 4. Accelerates Internal Assessment marks lookups and saves
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_assessment_records_inst_subj 
  ON assessment_records ("institutionId", "subjectId");
```

---

## Phase 2 Remediation Plan

We proceed with the safest, highest-impact changes in the strictly ordered sequence:
1. **Database & Server Fixes**: Parallelize independent queries in `submitAttendance`, eliminate N+1 in `saveIAMarks`, and trim `include` to `select` on hot paths.
2. **Safe Multi-Tenant Caching**: Cache rarely-changing institution academic structures with `institutionId` tags.
3. **Frontend & Button Responsiveness**: Replace client-side redirect chains with server-side redirects, memoize `lib/store.tsx` context, lazy-load mock data in the store, and debounce search inputs.
4. **Next.js Config Optimization**: Enable `optimizePackageImports` for `lucide-react` and `radix-ui` in `next.config.ts`.
