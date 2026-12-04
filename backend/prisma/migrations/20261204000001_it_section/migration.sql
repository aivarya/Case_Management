-- IT section (ERP, E-Com, Infra, Retail). Additive only.

ALTER TABLE "User" ADD COLUMN "section" TEXT,
ADD COLUMN "sectionFixed" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Ticket" ADD COLUMN "section" TEXT;

-- Home sections. Thahir and Santhosh: default, can be changed per ticket.
-- Naseef and Visakh: fixed, their tickets always take their section.
UPDATE "User" SET "section" = 'ECOM',   "sectionFixed" = false WHERE "id" = 3 AND "name" = 'Thahir';
UPDATE "User" SET "section" = 'ERP',    "sectionFixed" = false WHERE "id" = 4 AND "name" = 'Santhosh';
UPDATE "User" SET "section" = 'INFRA',  "sectionFixed" = true  WHERE "id" = 6 AND "name" = 'Naseef';
UPDATE "User" SET "section" = 'RETAIL', "sectionFixed" = true  WHERE "id" = 5 AND "name" = 'Visakh';

-- Existing tickets take the section of whoever they are assigned to.
UPDATE "Ticket" t SET "section" = u."section"
FROM "User" u
WHERE t."assignedToId" = u."id" AND u."section" IS NOT NULL AND t."section" IS NULL;
