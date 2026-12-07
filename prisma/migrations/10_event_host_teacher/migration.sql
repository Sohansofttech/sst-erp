-- Add hostTeacherId to Event table
ALTER TABLE "events" ADD COLUMN "hostTeacherId" TEXT;

-- Add index on hostTeacherId
CREATE INDEX "events_hostTeacherId_idx" ON "events"("hostTeacherId");

-- Add foreign key constraint to Teacher table
ALTER TABLE "events" ADD CONSTRAINT "events_hostTeacherId_fkey" FOREIGN KEY ("hostTeacherId") REFERENCES "teachers"("id") ON DELETE SET NULL;
