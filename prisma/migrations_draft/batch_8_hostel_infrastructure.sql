-- ============================================================================
-- SST-ERP MIGRATION DRAFT: BATCH 8 - HOSTEL BLOCKS, ROOMS, BEDS, LEAVE & MAINTENANCE
-- ============================================================================
-- Author: SST-ERP Development Team
-- Created: 2026-12-09
-- Note: Draft migration for architectural review. DO NOT apply to shared Supabase directly.
-- This migration creates new hostel infrastructure models and extends HostelAllocation.

-- ============================================================================
-- 1. HOSTEL BLOCKS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.hostel_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(32) NOT NULL DEFAULT 'COED', -- BOYS, GIRLS, COED
    warden_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    address TEXT,
    phone VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_blocks_inst_name ON public.hostel_blocks(institution_id, name);
CREATE INDEX IF NOT EXISTS idx_hostel_blocks_institution ON public.hostel_blocks(institution_id);

-- ============================================================================
-- 2. HOSTEL ROOMS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.hostel_rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
    block_id UUID NOT NULL REFERENCES public.hostel_blocks(id) ON DELETE CASCADE,
    room_number VARCHAR(64) NOT NULL,
    capacity INT NOT NULL DEFAULT 2,
    floor INT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_rooms_block_number ON public.hostel_rooms(block_id, room_number);
CREATE INDEX IF NOT EXISTS idx_hostel_rooms_institution ON public.hostel_rooms(institution_id);
CREATE INDEX IF NOT EXISTS idx_hostel_rooms_block ON public.hostel_rooms(block_id);

-- ============================================================================
-- 3. HOSTEL BEDS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.hostel_beds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
    room_id UUID NOT NULL REFERENCES public.hostel_rooms(id) ON DELETE CASCADE,
    bed_number VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'VACANT', -- VACANT, OCCUPIED, MAINTENANCE, RESERVED
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_beds_room_number ON public.hostel_beds(room_id, bed_number);
CREATE INDEX IF NOT EXISTS idx_hostel_beds_institution ON public.hostel_beds(institution_id);
CREATE INDEX IF NOT EXISTS idx_hostel_beds_room ON public.hostel_beds(room_id);

-- ============================================================================
-- 4. HOSTEL ALLOCATIONS - ADD bed_id COLUMN AND NEW FIELDS
-- ============================================================================
-- Add new columns to existing hostel_allocations table
ALTER TABLE public.hostel_allocations
    ADD COLUMN IF NOT EXISTS bed_id UUID,
    ADD COLUMN IF NOT EXISTS vacated_date TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE';

-- Add foreign key constraint for bed_id
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_name = 'hostel_allocations_bed_id_fkey'
        AND table_name = 'hostel_allocations'
    ) THEN
        ALTER TABLE public.hostel_allocations
            ADD CONSTRAINT hostel_allocations_bed_id_fkey
            FOREIGN KEY (bed_id) REFERENCES public.hostel_beds(id) ON DELETE RESTRICT;
    END IF;
END $$;

-- Add unique constraint on bed_id (one allocation per bed at a time)
CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_allocations_bed_id_unique ON public.hostel_allocations(bed_id) WHERE bed_id IS NOT NULL;

-- Add index on status
CREATE INDEX IF NOT EXISTS idx_hostel_allocations_inst_status ON public.hostel_allocations(institution_id, status);

-- ============================================================================
-- 5. HOSTEL LEAVE REQUESTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.hostel_leave_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    approval_request_id UUID NOT NULL REFERENCES public.approval_requests(id) ON DELETE CASCADE,
    leave_type VARCHAR(64) NOT NULL, -- OUT_PASS, NIGHT_STAY, VACATION, MEDICAL
    departure_date TIMESTAMPTZ NOT NULL,
    return_date TIMESTAMPTZ NOT NULL,
    destination VARCHAR(255),
    purpose TEXT NOT NULL,
    emergency_contact VARCHAR(255),
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING', -- PENDING, APPROVED, REJECTED, CANCELLED, EXPIRED
    approved_by_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    actual_departure TIMESTAMPTZ,
    actual_return TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_leave_requests_approval ON public.hostel_leave_requests(approval_request_id);
CREATE INDEX IF NOT EXISTS idx_hostel_leave_requests_inst_student_status ON public.hostel_leave_requests(institution_id, student_id, status);
CREATE INDEX IF NOT EXISTS idx_hostel_leave_requests_inst_departure ON public.hostel_leave_requests(institution_id, departure_date);

-- ============================================================================
-- 6. HOSTEL MAINTENANCE TICKETS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.hostel_maintenance_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
    block_id UUID REFERENCES public.hostel_blocks(id) ON DELETE SET NULL,
    room_id UUID REFERENCES public.hostel_rooms(id) ON DELETE SET NULL,
    bed_id UUID REFERENCES public.hostel_beds(id) ON DELETE SET NULL,
    reported_by_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(64) NOT NULL, -- PLUMBING, ELECTRICAL, CARPENTRY, CLEANING, HVAC, OTHER
    priority VARCHAR(32) NOT NULL DEFAULT 'MEDIUM', -- LOW, MEDIUM, HIGH, URGENT
    status VARCHAR(32) NOT NULL DEFAULT 'OPEN', -- OPEN, ASSIGNED, IN_PROGRESS, RESOLVED, CLOSED
    assigned_to_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    estimated_cost NUMERIC(12,2),
    actual_cost NUMERIC(12,2),
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hostel_maintenance_inst_status ON public.hostel_maintenance_tickets(institution_id, status);
CREATE INDEX IF NOT EXISTS idx_hostel_maintenance_inst_block ON public.hostel_maintenance_tickets(institution_id, block_id);
CREATE INDEX IF NOT EXISTS idx_hostel_maintenance_reported_by ON public.hostel_maintenance_tickets(reported_by_id);
CREATE INDEX IF NOT EXISTS idx_hostel_maintenance_assigned_to ON public.hostel_maintenance_tickets(assigned_to_id);

-- ============================================================================
-- 7. HOSTEL ATTENDANCE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.hostel_attendance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    status VARCHAR(32) NOT NULL, -- PRESENT, ABSENT, ON_LEAVE, OUT_PASS
    marked_by_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_attendance_inst_student_date ON public.hostel_attendance(institution_id, student_id, date);
CREATE INDEX IF NOT EXISTS idx_hostel_attendance_inst_date ON public.hostel_attendance(institution_id, date);
CREATE INDEX IF NOT EXISTS idx_hostel_attendance_inst_student ON public.hostel_attendance(institution_id, student_id);

-- ============================================================================
-- 8. UPDATE TRIGGERS FOR updated_at
-- ============================================================================
-- Hostel Blocks
CREATE OR REPLACE FUNCTION update_hostel_blocks_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_hostel_blocks_updated_at ON public.hostel_blocks;
CREATE TRIGGER trigger_update_hostel_blocks_updated_at
    BEFORE UPDATE ON public.hostel_blocks
    FOR EACH ROW EXECUTE FUNCTION update_hostel_blocks_updated_at();

-- Hostel Rooms
CREATE OR REPLACE FUNCTION update_hostel_rooms_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_hostel_rooms_updated_at ON public.hostel_rooms;
CREATE TRIGGER trigger_update_hostel_rooms_updated_at
    BEFORE UPDATE ON public.hostel_rooms
    FOR EACH ROW EXECUTE FUNCTION update_hostel_rooms_updated_at();

-- Hostel Beds
CREATE OR REPLACE FUNCTION update_hostel_beds_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_hostel_beds_updated_at ON public.hostel_beds;
CREATE TRIGGER trigger_update_hostel_beds_updated_at
    BEFORE UPDATE ON public.hostel_beds
    FOR EACH ROW EXECUTE FUNCTION update_hostel_beds_updated_at();

-- Hostel Leave Requests
CREATE OR REPLACE FUNCTION update_hostel_leave_requests_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_hostel_leave_requests_updated_at ON public.hostel_leave_requests;
CREATE TRIGGER trigger_update_hostel_leave_requests_updated_at
    BEFORE UPDATE ON public.hostel_leave_requests
    FOR EACH ROW EXECUTE FUNCTION update_hostel_leave_requests_updated_at();

-- Hostel Maintenance Tickets
CREATE OR REPLACE FUNCTION update_hostel_maintenance_tickets_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_hostel_maintenance_tickets_updated_at ON public.hostel_maintenance_tickets;
CREATE TRIGGER trigger_update_hostel_maintenance_tickets_updated_at
    BEFORE UPDATE ON public.hostel_maintenance_tickets
    FOR EACH ROW EXECUTE FUNCTION update_hostel_maintenance_tickets_updated_at();

-- Hostel Attendance
CREATE OR REPLACE FUNCTION update_hostel_attendance_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_update_hostel_attendance_updated_at ON public.hostel_attendance;
CREATE TRIGGER trigger_update_hostel_attendance_updated_at
    BEFORE UPDATE ON public.hostel_attendance
    FOR EACH ROW EXECUTE FUNCTION update_hostel_attendance_updated_at();