-- Department portal. Additive only: the legacy "requestor" column is kept.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'PORTAL';

-- CreateTable
CREATE TABLE "Department" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "mobile" TEXT NOT NULL,
    "email" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "departmentId" INTEGER NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "User" ADD COLUMN "departmentId" INTEGER,
ADD COLUMN "ownerMobile" TEXT;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN "departmentId" INTEGER,
ADD COLUMN "contactId" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "Department_name_key" ON "Department"("name");

-- CreateIndex
CREATE INDEX "Contact_departmentId_idx" ON "Contact"("departmentId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Data: old Requestor names move into Reported By as plain text.
UPDATE "Ticket" SET "reportedBy" = "requestor"
WHERE "reportedBy" IS NULL AND NULLIF(TRIM("requestor"), '') IS NOT NULL;

UPDATE "Ticket" SET "reportedBy" = TRIM("requestor") || ', ' || "reportedBy"
WHERE NULLIF(TRIM("requestor"), '') IS NOT NULL
  AND "reportedBy" IS NOT NULL
  AND LOWER(TRIM("reportedBy")) <> LOWER(TRIM("requestor"))
  AND POSITION(LOWER(TRIM("requestor")) IN LOWER("reportedBy")) = 0;
