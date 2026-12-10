# SST-ERP Warden Portal Architecture Audit Report

**Branch:** `feat/warden-portal-hostel-management`  
**HEAD:** `a08c3ab` (Merge PR #122)  
**Date:** 2026-12-09  
**Status:** READ-ONLY AUDIT — No implementation, no migrations, no schema changes

---

## Executive Summary

The Warden Portal (HOSTEL_WARDEN role) already exists as a departmental role with `/admin/hostel` landing page, API endpoints (`/api/admin/hostel`), and service layer in `lib/services/institution-admin.service.ts`. However, **hostel catalog and operations data are stored in `platformSetting` JSON blobs** rather than proper Prisma models. The Security Portal (`/security/*`) provides campus gate logs (`CampusInOutLog`) and visitor management (`VisitorPass`) with dedicated models. Notifications and Approval/Leave engines are reusable shared services. This audit identifies what to reuse, what to migrate, and what to build for Phase 1.

---

## 1. Security Portal Components & Services

### 1.1 Portal Pages (`/app/security/*`)

| File | Status | Notes |
|------|--------|-------|
| `dashboard/page.tsx` | **Functional** | KPI cards (entries/exits/net occupancy), recent campus movements table, recent visitors table. Uses demo data fallback. |
| `visitors/page.tsx` | **Functional** | Delegates to `VisitorManagement` component (client-side). |
| `student-movement/page.tsx` | **Placeholder** | "Coming Soon" — no backend integration yet. |
| `duty-shifts/page.tsx` | **Placeholder** | "Coming Soon" — no models or API. |
| `incidents/page.tsx` | **Placeholder** | Not inspected but likely similar. |
| `reports/page.tsx` | **Placeholder** | Not inspected. |
| `gate-pass-verification/page.tsx` | **Placeholder** | Not inspected. |
| `campus-logs/page.tsx` | **Placeholder** | Not inspected. |

### 1.2 API Routes

| Route | Auth Guard | Operations |
|-------|------------|------------|
| `/api/security/gate-management` | `resolveSecurityContext` (SECURITY_GUARD/SUPERVISOR only) | GET campus logs + visitors (paginated), POST create visitor pass, PUT checkout visitor |
| `/api/admin/gate-management` | `resolveAdminContext` + `PERMISSIONS.SECURITY_GATE_WRITE` | GET campus logs/visitors/security_staff, POST campus log/visitor/security_staff, PUT visitor checkout/security staff role/revoke, DELETE security staff |

### 1.3 Authorization Guards

- **`lib/security/security-page-guard.ts`** — Server-component guard for `/security/*` pages. Validates session, role ∈ {SECURITY_GUARD, SECURITY_SUPERVISOR}, institution binding.
- **`lib/security/security-api-guard.ts`** — API guard with full session verification: password signature match, live DB account ACTIVE check, role re-verification, strict tenant isolation (`session.institutionId === dbUser.institutionId`).

### 1.4 Data Models (Prisma)

```prisma
model CampusInOutLog {
  id            String   @id @default(uuid()) @db.Uuid
  institutionId String
  studentId     String
  logType       String   // ENTRY, EXIT
  timestamp     DateTime @default(now())
  gateName      String
  verifiedBy    String?
  @@index([institutionId, studentId, timestamp])
  @@map("campus_in_out_logs")
}

model VisitorPass {
  id             String   @id @default(uuid()) @db.Uuid
  institutionId  String
  passNumber     String   @unique(institutionId)
  visitorName    String
  phoneNumber    String
  idProofType    String?
  idProofNumber  String?
  organization   String?
  purpose        String
  hostName       String
  hostDepartment String?
  gateName       String?
  vehicleNumber  String?
  checkInTime    DateTime @default(now())
  checkOutTime   DateTime?
  status         String   @default("CHECKED_IN")
  issuedBy       String?
  checkedOutBy   String?
  @@unique([institutionId, passNumber])
  @@index([institutionId, status])
  @@index([institutionId, checkInTime])
  @@map("visitor_passes")
}
```

**Migration Draft:** `prisma/migrations_draft/batch_7_visitor_gate_management.sql` — creates `visitor_passes` table (not yet applied to production).

---

## 2. Visitor & Campus In/Out Implementations

### 2.1 CampusInOutLog
- **Source of truth:** Biometric/RFID hardware ingestion via `lib/services/biometric-attendance.service.ts::processBiometricBatch()`
- **VerifiedBy field:** Stores `BIO:<authMethod>:<deviceId>:<eventId>` for audit trail
- **Student access:** `/api/student/in-out` (GET) — returns logs for authenticated student/parent
- **Security portal:** Reads via `getCampusInOutLogs(institutionId, take, skip)` from `institution-admin.service.ts`
- **Admin API:** Can create manual logs via POST `type: "CAMPUS_STUDENT_LOG"`

### 2.2 VisitorPass
- **Created by:** Security Supervisor (security portal) or Admin (admin portal)
- **Fields:** Full visitor details + gateName, vehicleNumber, idProof, host info
- **Lifecycle:** CHECKED_IN → CHECKED_OUT (via PUT checkout)
- **Storage:** Prisma model (via migration draft batch_7)
- **Note:** Security dashboard currently shows "In-memory / demo data" badge for visitors — indicates Prisma model not yet migrated in this branch.

### 2.3 Biometric Integration (Reusable)
- **Service:** `lib/services/biometric-attendance.service.ts` (666 lines)
- **Device auth:** SHA-256 API key verification with timing-safe comparison
- **Credential resolution:** Dedicated `StudentBiometricCredential` table + legacy `studentUniqueId` fallback
- **Idempotency:** `BiometricEventReceipt` with UNIQUE(institutionId, eventId)
- **Unknown scans:** `BiometricUnknownScan` for admin review
- **CampusInOutLog persistence:** Atomic transaction with receipt creation

---

## 3. Notification & Approval/Leave APIs

### 3.1 Notification Service (`lib/services/notification.service.ts`)
| Function | Purpose |
|----------|---------|
| `sendNotification(params)` | Core: creates Notification + NotificationRecipient rows, triggers background email |
| `notifyStudentAndParents(params)` | Helper: resolves student userIds + verified guardian userIds, calls sendNotification |
| `getUserNotifications(userId, institutionId?)` | Fetches paginated notifications for a user |
| `markNotificationAsRead(recipientId, userId)` | Marks single notification read |
| `markAllNotificationsAsRead(userId, institutionId?)` | Marks all unread as read |
| `notifyAdmissionApplicant(params)` | Direct email to applicant (no user account) |
| `notifyTransportAssignment(params)` | Wrapper for transport allocation notifications |
| `notifySubjectAllocation(params)` | Wrapper for teacher subject allocation |

**Models:**
```prisma
model Notification {
  id            String @id @default(uuid()) @db.Uuid
  institutionId String @db.Uuid
  title         String
  message       String
  category      String @default("ANNOUNCEMENT") // ACADEMIC, EXAMINATION, FEE, ANNOUNCEMENT, SYSTEM, EVENT, GENERAL
  audienceRole  String @default("ALL")        // ALL, STUDENT, PARENT, TEACHER
  createdAt     DateTime @default(now())
  recipients    NotificationRecipient[]
}

model NotificationRecipient {
  id             String @id @default(uuid()) @db.Uuid
  notificationId String @db.Uuid
  userId         String @db.Uuid
  isRead         Boolean @default(false)
  readAt         DateTime?
  @@unique([notificationId, userId])
  @@index([userId, isRead])
}
```

### 3.2 Approval Service (`lib/services/approval.service.ts`)
| Function | Purpose |
|----------|---------|
| `submitRequest(params)` | Creates ApprovalRequest with JSON payload, status PENDING |
| `reviewRequest(params)` | Approves/Rejects; if PROFILE_CORRECTION approved, atomically applies changes; notifies student |

**Supported Request Types:**
- `PROFILE_CORRECTION` — auto-applies student profile changes on approval
- `ELECTIVE_SELECTION`
- `RESOURCE_BOOKING`
- `LEAVE_APPLICATION` — **usable for hostel leave/out-pass**
- `GENERAL_REQUEST`
- `STUDENT_LEAVE`

**Model:**
```prisma
model ApprovalRequest {
  id                String @id @default(uuid()) @db.Uuid
  institutionId     String @db.Uuid
  userId            String @db.Uuid
  requestType       String // PROFILE_CORRECTION, ELECTIVE_SELECTION, RESOURCE_BOOKING, LEAVE_APPLICATION, GENERAL_REQUEST, STUDENT_LEAVE
  title             String
  requestedDataJson String // JSON payload
  status            String @default("PENDING") // PENDING, APPROVED, REJECTED
  adminRemarks      String?
  reviewedByUserId  String? @db.Uuid
  reviewedAt        DateTime?
  @@index([institutionId, requestType, status])
  @@index([userId])
}
```

**Integration:** Uses `recordAudit` + `sendNotification` for audit trail and student notification.

---

## 4. Feature Flags & Migration Conventions

### 4.1 Feature Catalog (`lib/super-admin/feature-catalog.ts`)
- **Central registry** of billable features with categories: DIVISIONS, ACADEMICS, ADMISSIONS, ATTENDANCE, FEES, EXAMINATIONS, RESULTS, TIMETABLE, LIBRARY, **HOSTEL**, TRANSPORT, **GATE_MANAGEMENT**, COMMUNICATION, REPORTS, CREDENTIALS, CAMPUS_SERVICES
- **Idempotent initialization:** `initializeFeatureCatalog()` upserts by unique `code`, never overwrites `isAvailable` (admin control preserved)
- **Division feature codes** preserved from `lib/billing/division-entitlements.ts`

### 4.2 Migration Conventions
| Aspect | Convention |
|--------|------------|
| Draft migrations | Stored in `prisma/migrations_draft/` with descriptive names (e.g., `batch_7_visitor_gate_management.sql`) |
| Applied migrations | In `prisma/migrations/` with timestamped directories |
| Idempotency | `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS` |
| UUIDs | `@default(uuid()) @db.Uuid` for new tables |
| FKs | `onDelete: Cascade` for dependent data, `Restrict`/`SetNull` for references |
| Indexes | Compound indexes for common query patterns (institutionId + status/time) |

### 4.3 PlatformSetting JSON Usage (Technical Debt)
**Currently stored in `platformSetting` (should be Prisma models):**
- `hostel_catalog:{institutionId}` — Hostel rooms with capacity, warden
- `hostel_ops:{institutionId}` — Maintenance/attendance operation records
- `transport_catalog:{institutionId}` — Routes, vehicles, drivers
- `fee_structures:{institutionId}` — Fee structures
- `fee_refunds:{institutionId}` — Refund records
- `email_templates:{institutionId}` — Email templates

**Already proper Prisma models:**
- `HostelAllocation` — Student room assignments
- `TransportAllocation` — Student transport assignments
- `CampusInOutLog` — Gate logs
- `VisitorPass` — Visitor passes (pending migration)
- `Notification` / `NotificationRecipient` — Notifications
- `ApprovalRequest` — Approvals

---

## 5. Reusable Functionality Inventory

| Capability | Location | Reusable For Warden Portal? |
|------------|----------|----------------------------|
| **RBAC & Permissions** | `lib/security/rbac.ts` | ✅ Yes — HOSTEL_WARDEN has HOSTEL_READ, HOSTEL_WRITE, STUDENTS_READ |
| **Admin Auth Guard** | `lib/security/admin-auth.ts` | ✅ Yes — `resolveAdminContext`, `requireActiveSubscription`, `handleAdminApiError` |
| **Security Auth Guard** | `lib/security/security-api-guard.ts` | ⚠️ Reference only — different role set |
| **Pagination** | `lib/pagination.ts` | ✅ Yes — `parsePaginationParams`, `buildPaginationMeta` |
| **Audit Logging** | `lib/services/audit.service.ts` | ✅ Yes — `recordAudit` |
| **Notification Engine** | `lib/services/notification.service.ts` | ✅ Yes — `notifyStudentAndParents` for hostel alerts |
| **Approval Engine** | `lib/services/approval.service.ts` | ✅ Yes — `LEAVE_APPLICATION` for hostel out-passes |
| **Biometric Ingestion** | `lib/services/biometric-attendance.service.ts` | ⚠️ Reference — campus gate logs feed hostel occupancy |
| **Advisory Locks** | `institution-admin.service.ts::acquireAllocationLock` | ✅ Yes — prevents double-booking beds |
| **Transaction Wrapper** | `institution-admin.service.ts` | ✅ Yes — `db.$transaction` with timeout |
| **Email Service** | `lib/services/email.service.ts` | ✅ Yes — role-based email templates |
| **Session/Auth** | `lib/auth/session.ts`, `lib/auth/jwt.ts` | ✅ Yes — `requireAuth`, `getSession` |

---

## 6. Current Hostel Implementation Gap Analysis

### 6.1 What Exists (Good)
- ✅ `HOSTEL_WARDEN` role with permissions (HOSTEL_READ, HOSTEL_WRITE, STUDENTS_READ)
- ✅ `/admin/hostel` page with 5 tabs: overview, allocations, matrix, maintenance, team
- ✅ `/api/admin/hostel` CRUD API with permission checks
- ✅ `HostelAllocation` Prisma model (studentId @unique, institutionId, hostelName, roomNumber, bedNumber, wardenName, wardenContact)
- ✅ Service functions: `getHostelAllocations`, `createHostelAllocation`, `vacateHostelBed`, `transferHostelAllocation`, `getHostelOperations`, `createHostelOperationRecord`, `updateHostelOperationStatus`
- ✅ Advisory locks for concurrent allocation safety
- ✅ Notification integration (`notifyStudentAndParents`) on allocate/vacate/transfer
- ✅ Audit logging on all mutations

### 6.2 What's Missing / Technical Debt
| Gap | Impact | Location |
|-----|--------|----------|
| **Hostel catalog in platformSetting JSON** | No referential integrity, no FK, no queryability, no migrations | `saveHostelCatalogRoom`, `getHostelCatalog` |
| **Hostel operations in platformSetting JSON** | Same issues — maintenance/attendance logs not queryable | `createHostelOperationRecord`, `getHostelOperations` |
| **Hardcoded KPI values** in dashboard | "92% Full", "74/80 beds", "2 Pending" — not data-driven | `app/admin/hostel/page.tsx` lines 166-194 |
| **No Room/Bed catalog models** | Cannot enforce capacity at DB level, no room metadata | Prisma schema missing `HostelRoom`, `HostelBed` |
| **No Leave/Out-Pass model** | Students cannot request hostel leave; wardens cannot approve | Would use `ApprovalRequest` with `LEAVE_APPLICATION` |
| **No Warden staff model** | Warden assignments stored as strings on allocation | Should link to User with HOSTEL_WARDEN role |
| **No integration with CampusInOutLog** | Hostel gate entry/exit not correlated with room occupancy | Biometric service writes CampusInOutLog; hostel unaware |
| **No parent/student portal view** | Students/parents cannot see hostel allocation or request leave | Need `/student/hostel` or `/parent/hostel` pages |

---

## 7. Phase 1 Design Recommendation

### 7.1 Scope (MVP for Warden Portal)
**Goal:** Data-driven hostel management with proper models, warden dashboard with real KPIs, student leave/out-pass workflow, and parent visibility.

#### 7.1.1 Database Schema Additions (Prisma)
```prisma
// NEW: Hostel building/block
model HostelBlock {
  id            String   @id @default(uuid()) @db.Uuid
  institutionId String
  name          String   // "Kaveri Hostel Block A"
  type          String   // BOYS, GIRLS, COED
  wardenUserId  String?  // Link to User with HOSTEL_WARDEN role
  address       String?
  phone         String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  institution   Institution @relation(fields: [institutionId], references: [id], onDelete: Cascade)
  warden        User?       @relation("HostelBlockWarden", fields: [wardenUserId], references: [id], onDelete: SetNull)
  rooms         HostelRoom[]

  @@unique([institutionId, name])
  @@index([institutionId])
  @@map("hostel_blocks")
}

// NEW: Room within a block
model HostelRoom {
  id            String   @id @default(uuid()) @db.Uuid
  institutionId String
  blockId       String
  roomNumber    String   // "A-101"
  capacity      Int      // Number of beds
  floor         Int?
  notes         String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  institution   Institution    @relation(fields: [institutionId], references: [id], onDelete: Cascade)
  block         HostelBlock    @relation(fields: [blockId], references: [id], onDelete: Cascade)
  beds          HostelBed[]
  allocations   HostelAllocation[]

  @@unique([blockId, roomNumber])
  @@index([institutionId])
  @@index([blockId])
  @@map("hostel_rooms")
}

// NEW: Individual bed (for bed-level assignment)
model HostelBed {
  id            String   @id @default(uuid()) @db.Uuid
  institutionId String
  roomId        String
  bedNumber     String   // "Bed 1", "Bed 2"
  status        String   @default("VACANT") // VACANT, OCCUPIED, MAINTENANCE, RESERVED
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  institution   Institution        @relation(fields: [institutionId], references: [id], onDelete: Cascade)
  room          HostelRoom         @relation(fields: [roomId], references: [id], onDelete: Cascade)
  allocation    HostelAllocation?  // Reverse relation

  @@unique([roomId, bedNumber])
  @@index([institutionId])
  @@index([roomId])
  @@map("hostel_beds")
}

// EXTEND: HostelAllocation — link to room/bed instead of strings
model HostelAllocation {
  id            String   @id @default(uuid()) @db.Uuid
  institutionId String
  studentId     String   @unique
  bedId         String   @unique // FK to HostelBed
  allocatedDate DateTime @default(now())
  vacatedDate   DateTime?
  status        String   @default("ACTIVE") // ACTIVE, VACATED, TRANSFERRED

  institution   Institution  @relation(fields: [institutionId], references: [id], onDelete: Cascade)
  student       Student      @relation(fields: [studentId], references: [id], onDelete: Cascade)
  bed           HostelBed    @relation(fields: [bedId], references: [id], onDelete: Cascade)

  @@index([institutionId])
  @@index([institutionId, status])
  @@map("hostel_allocations")
}

// NEW: Hostel leave/out-pass requests (uses existing ApprovalRequest engine)
model HostelLeaveRequest {
  id               String   @id @default(uuid()) @db.Uuid
  institutionId    String
  studentId        String
  approvalRequestId String @unique // Links to ApprovalRequest
  leaveType        String   // OUT_PASS, NIGHT_STAY, VACATION, MEDICAL
  departureDate    DateTime
  returnDate       DateTime
  destination      String?
  purpose          String
  emergencyContact String?
  status           String   @default("PENDING") // PENDING, APPROVED, REJECTED, CANCELLED, EXPIRED
  approvedById     String?
  approvedAt       DateTime?
  actualDeparture  DateTime?
  actualReturn     DateTime?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  institution      Institution        @relation(fields: [institutionId], references: [id], onDelete: Cascade)
  student          Student            @relation(fields: [studentId], references: [id], onDelete: Cascade)
  approvalRequest  ApprovalRequest    @relation(fields: [approvalRequestId], references: [id], onDelete: Cascade)

  @@index([institutionId, studentId, status])
  @@index([institutionId, departureDate])
  @@index([approvalRequestId])
  @@map("hostel_leave_requests")
}

// NEW: Hostel maintenance tickets (replaces platformSetting ops)
model HostelMaintenanceTicket {
  id            String   @id @default(uuid()) @db.Uuid
  institutionId String
  blockId       String?
  roomId        String?
  bedId         String?
  reportedById  String   // User who reported (student/warden)
  title         String
  description   String
  category      String   // PLUMBING, ELECTRICAL, CARPENTRY, CLEANING, HVAC, OTHER
  priority      String   @default("MEDIUM") // LOW, MEDIUM, HIGH, URGENT
  status        String   @default("OPEN") // OPEN, ASSIGNED, IN_PROGRESS, RESOLVED, CLOSED
  assignedToId  String?  // Maintenance staff userId
  estimatedCost Float?
  actualCost    Float?
  resolvedAt    DateTime?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  institution   Institution @relation(fields: [institutionId], references: [id], onDelete: Cascade)
  block         HostelBlock? @relation(fields: [blockId], references: [id], onDelete: SetNull)
  room          HostelRoom?  @relation(fields: [roomId], references: [id], onDelete: SetNull)
  bed           HostelBed?   @relation(fields: [bedId], references: [id], onDelete: SetNull)
  reportedBy    User         @relation("MaintenanceReportedBy", fields: [reportedById], references: [id], onDelete: Cascade)
  assignedTo    User?        @relation("MaintenanceAssignedTo", fields: [assignedToId], references: [id], onDelete: SetNull)

  @@index([institutionId, status])
  @@index([institutionId, blockId])
  @@index([reportedById])
  @@index([assignedToId])
  @@map("hostel_maintenance_tickets")
}
```

#### 7.1.2 Migration Strategy
1. **Create migration** `batch_N_hostel_models.sql` with all new tables
2. **Backfill script** to migrate `platformSetting` JSON → new models:
   - `hostel_catalog` → `HostelBlock` + `HostelRoom` + `HostelBed`
   - `hostel_ops` → `HostelMaintenanceTicket` (type MAINTENANCE) + keep attendance in `HostelAllocation` or new `HostelAttendanceLog`
3. **Update `HostelAllocation`** to reference `bedId` (add column, backfill, drop string fields)
4. **Deploy migration** via standard Prisma migrate flow

#### 7.1.3 Service Layer Updates (`institution-admin.service.ts`)
| Function | Change |
|----------|--------|
| `getHostelCatalog` | Replace with `getHostelBlocks(institutionId)` returning blocks with rooms + bed occupancy counts |
| `saveHostelCatalogRoom` | Replace with `createHostelBlock`, `createHostelRoom`, `createHostelBeds` |
| `createHostelAllocation` | Accept `bedId` instead of strings; validate bed status = VACANT; update bed status to OCCUPIED |
| `vacateHostelBed` | Update bed status to VACANT; set allocation vacatedDate/status |
| `transferHostelAllocation` | Move between beds; update both bed statuses |
| `getHostelOperations` | Replace with `getMaintenanceTickets`, `getHostelAttendanceLogs` |
| `createHostelOperationRecord` | Split: `createMaintenanceTicket`, `recordHostelAttendance` |

#### 7.1.4 API Routes
| Route | Methods | Purpose |
|-------|---------|---------|
| `/api/admin/hostel/blocks` | GET, POST | Block CRUD |
| `/api/admin/hostel/rooms` | GET, POST, PUT | Room CRUD |
| `/api/admin/hostel/beds` | GET | Bed listing with occupancy |
| `/api/admin/hostel/allocations` | GET, POST, PUT, DELETE | Allocation CRUD (existing, updated) |
| `/api/admin/hostel/leave-requests` | GET, PUT | Warden reviews leave requests (approve/reject) |
| `/api/admin/hostel/maintenance` | GET, POST, PUT | Maintenance ticket CRUD |
| `/api/student/hostel` | GET | Student's allocation + leave history |
| `/api/student/hostel/leave` | POST | Submit leave/out-pass request |
| `/api/parent/hostel` | GET | Parent view of student's hostel info |

#### 7.1.5 Frontend Pages
| Page | Type | Purpose |
|------|------|---------|
| `/admin/hostel` | Server + Client | Warden dashboard with real KPIs (from DB) |
| `/admin/hostel/blocks` | Client | Block/room/bed management matrix |
| `/admin/hostel/leave-requests` | Client | Warden approval queue for leave requests |
| `/admin/hostel/maintenance` | Client | Maintenance ticket dashboard |
| `/security/hostel-gate` | Client | Security guard view: hostel-specific gate logs |
| `/student/hostel` | Client | Student view: my room, submit leave request |
| `/parent/hostel` | Server | Parent view: child's room, leave status |

#### 7.1.6 Reused Components
- `DepartmentStaffPanel` — already used for "Team" tab
- `TabParamSync` — already used for tab navigation
- `Modal`, `Card`, `Table`, `Badge`, `Button` — existing UI components
- `notifyStudentAndParents` — for allocation/leave notifications
- `approval.service.ts` — `submitRequest` (type: LEAVE_APPLICATION) + `reviewRequest` for warden approval
- `pagination.ts` — for all list endpoints
- `rbac.ts` — HOSTEL_WARDEN permissions enforced server-side

---

## 8. Estimated Files for Phase 1 Implementation

### 8.1 Database & Migration (3 files)
| File | Lines | Description |
|------|-------|-------------|
| `prisma/migrations_draft/batch_N_hostel_models.sql` | ~200 | New tables: HostelBlock, HostelRoom, HostelBed, HostelLeaveRequest, HostelMaintenanceTicket + HostelAllocation bedId FK |
| `prisma/migrations/N_migration_name/migration.sql` | ~200 | Applied migration (generated by Prisma) |
| `scripts/backfill-hostel-catalog.ts` | ~150 | One-time script to migrate platformSetting JSON → new models |

### 8.2 Service Layer (1 file, ~400 lines added)
| File | Change |
|------|--------|
| `lib/services/institution-admin.service.ts` | Add: `getHostelBlocks`, `createHostelBlock`, `createHostelRoom`, `createHostelBeds`, `getMaintenanceTickets`, `createMaintenanceTicket`, `updateMaintenanceTicket`, `recordHostelAttendance`, `getHostelAttendanceLogs`, `submitHostelLeaveRequest`, `reviewHostelLeaveRequest`; Modify: `createHostelAllocation`, `vacateHostelBed`, `transferHostelAllocation` to use bedId |

### 8.3 API Routes (7 files, ~600 lines)
| File | Lines | Methods |
|------|-------|---------|
| `app/api/admin/hostel/blocks/route.ts` | ~80 | GET, POST |
| `app/api/admin/hostel/rooms/route.ts` | ~100 | GET, POST, PUT |
| `app/api/admin/hostel/beds/route.ts` | ~60 | GET |
| `app/api/admin/hostel/allocations/route.ts` | ~120 | GET, POST, PUT, DELETE (refactor existing) |
| `app/api/admin/hostel/leave-requests/route.ts` | ~100 | GET, PUT |
| `app/api/admin/hostel/maintenance/route.ts` | ~80 | GET, POST, PUT |
| `app/api/student/hostel/route.ts` | ~60 | GET |
| `app/api/student/hostel/leave/route.ts` | ~60 | POST |
| `app/api/parent/hostel/route.ts` | ~40 | GET |

### 8.4 Frontend Pages (7 files, ~1,200 lines)
| File | Lines | Type |
|------|-------|------|
| `app/admin/hostel/page.tsx` | ~300 | Server + Client (refactor: remove hardcoded KPIs, use real data) |
| `app/admin/hostel/blocks/page.tsx` | ~200 | Client (block/room/bed matrix) |
| `app/admin/hostel/leave-requests/page.tsx` | ~150 | Client (approval queue) |
| `app/admin/hostel/maintenance/page.tsx` | ~150 | Client (ticket dashboard) |
| `app/security/hostel-gate/page.tsx` | ~100 | Client (hostel gate logs) |
| `app/student/hostel/page.tsx` | ~100 | Client (my room + leave form) |
| `app/parent/hostel/page.tsx` | ~100 | Server (child's hostel info) |

### 8.5 Supporting Files (4 files, ~200 lines)
| File | Lines | Purpose |
|------|-------|---------|
| `lib/security/hostel-auth.ts` | ~50 | Warden-specific auth helper (extends admin-auth) |
| `components/hostel/BlockRoomMatrix.tsx` | ~80 | Reusable matrix component |
| `components/hostel/LeaveRequestCard.tsx` | ~50 | Leave request display for warden/student |
| `types/hostel.ts` | ~20 | TypeScript interfaces for new models |

### 8.6 Tests (3 files, ~300 lines)
| File | Lines | Purpose |
|------|-------|---------|
| `tests/hostel-block-room.test.ts` | ~100 | Block/room/bed CRUD + occupancy |
| `tests/hostel-leave-approval.test.ts` | ~100 | Leave request submit/approve flow |
| `tests/hostel-maintenance.test.ts` | ~100 | Maintenance ticket lifecycle |

---

## 9. Security & Tenant Isolation Checklist (All Phases)

| Requirement | Implementation |
|-------------|----------------|
| **Institution-level isolation** | Every query filters `institutionId` from session; `resolveAdminContext`/`resolveSecurityContext` enforce |
| **Warden permissions** | `PERMISSIONS.HOSTEL_READ` / `HOSTEL_WRITE` checked in API via `requireActiveSubscription` |
| **Student/Parent access** | `authorizeStudentOrParentAccess` for `/api/student/*` and `/api/parent/*` |
| **Security guard access** | `SECURITY_GATE_READ` for hostel gate logs; separate portal `/security/*` |
| **No cross-tenant data** | All Prisma queries include `institutionId` in where clause; composite indexes support this |
| **Audit trail** | `recordAudit` on all mutations (allocation, leave, maintenance, bed status) |
| **Concurrency safety** | `pg_advisory_xact_lock` per room/bed during allocation/transfer |
| **Session revocation** | Password signature verification in both admin and security guards |

---

## 10. Migration Priority Order

1. **HostelBlock, HostelRoom, HostelBed models + migration** — Foundation for all else
2. **Backfill script** — Migrate existing JSON catalog to new models
3. **HostelAllocation.bedId FK + migration** — Link allocations to beds
4. **Service layer updates** — Replace JSON catalog ops with model ops
5. **Admin API for blocks/rooms/beds** — Warden manages catalog
6. **Warden dashboard with real KPIs** — Remove hardcoded values
7. **Leave request (ApprovalRequest integration)** — Student submit, warden approve
8. **Maintenance tickets** — Replace platformSetting ops
9. **Student/Parent portal views** — Visibility
10. **Security hostel gate view** — Integration with CampusInOutLog

---

## 11. Appendix: Key File References

| Area | Files |
|------|-------|
| Security Portal Pages | `app/security/dashboard/page.tsx`, `app/security/visitors/page.tsx`, `app/security/student-movement/page.tsx`, `app/security/duty-shifts/page.tsx` |
| Security API | `app/api/security/gate-management/route.ts`, `app/api/admin/gate-management/route.ts` |
| Auth Guards | `lib/security/security-page-guard.ts`, `lib/security/security-api-guard.ts`, `lib/security/admin-auth.ts` |
| Biometric Service | `lib/services/biometric-attendance.service.ts` |
| Hostel Service | `lib/services/institution-admin.service.ts` (lines 6650-7462) |
| Hostel API | `app/api/admin/hostel/route.ts` |
| Hostel Page | `app/admin/hostel/page.tsx` |
| Notification Service | `lib/services/notification.service.ts` |
| Approval Service | `lib/services/approval.service.ts` |
| Feature Catalog | `lib/super-admin/feature-catalog.ts` |
| RBAC | `lib/security/rbac.ts` |
| Prisma Models | `prisma/schema.prisma` (CampusInOutLog: 2491, VisitorPass: 2511, HostelAllocation: 3126, Notification: 3276, ApprovalRequest: 3311) |
| Migration Draft | `prisma/migrations_draft/batch_7_visitor_gate_management.sql` |

---

**End of Audit Report**  
*Awaiting approval to proceed with Phase 1 implementation.*