-- Main departments get a code. Sections are their own master, linked to departments many to many,
-- and a ticket can carry one (deptSectionId).
ALTER TABLE "Department" ADD COLUMN "code" TEXT;
CREATE UNIQUE INDEX "Department_code_key" ON "Department"("code");

CREATE TABLE "Section" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Section_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Section_name_key" ON "Section"("name");

CREATE TABLE "DepartmentSection" (
    "departmentId" INTEGER NOT NULL,
    "sectionId" INTEGER NOT NULL,
    CONSTRAINT "DepartmentSection_pkey" PRIMARY KEY ("departmentId", "sectionId")
);
ALTER TABLE "DepartmentSection" ADD CONSTRAINT "DepartmentSection_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DepartmentSection" ADD CONSTRAINT "DepartmentSection_sectionId_fkey"
  FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Ticket" ADD COLUMN "deptSectionId" INTEGER;
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_deptSectionId_fkey"
  FOREIGN KEY ("deptSectionId") REFERENCES "Section"("id") ON DELETE SET NULL ON UPDATE CASCADE;
