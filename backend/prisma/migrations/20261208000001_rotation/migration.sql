-- Agent rotation: department owners in Plan A and Plan B, the active plan, and a switch log.
ALTER TABLE "Department" ADD COLUMN "userCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "DeptRotation" (
    "departmentId" INTEGER NOT NULL,
    "planAId" INTEGER,
    "planBId" INTEGER,
    CONSTRAINT "DeptRotation_pkey" PRIMARY KEY ("departmentId")
);
ALTER TABLE "DeptRotation" ADD CONSTRAINT "DeptRotation_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeptRotation" ADD CONSTRAINT "DeptRotation_planAId_fkey" FOREIGN KEY ("planAId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DeptRotation" ADD CONSTRAINT "DeptRotation_planBId_fkey" FOREIGN KEY ("planBId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "RotationState" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "activePlan" TEXT NOT NULL DEFAULT 'A',
    "switchDays" INTEGER[] DEFAULT ARRAY[1, 15]::INTEGER[],
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "skipNext" BOOLEAN NOT NULL DEFAULT false,
    "lastBoundary" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RotationState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RotationLog" (
    "id" SERIAL NOT NULL,
    "action" TEXT NOT NULL,
    "fromPlan" TEXT,
    "toPlan" TEXT,
    "note" TEXT,
    "performedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RotationLog_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "RotationLog" ADD CONSTRAINT "RotationLog_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Starting data from the Rotation Plan sheet (Department_Section_Master.xlsx). Starts on Plan A.
-- lastBoundary stays empty: the switch job fills it on first run without switching.
INSERT INTO "RotationState" ("id", "activePlan") VALUES (1, 'A');

WITH plan(dept, users, a, b) AS (VALUES
  ('Administration', 6, 'visakh', 'naseef'),
  ('Al Barsha', 4, 'naseef', 'visakh'),
  ('City Land', 6, 'naseef', 'visakh'),
  ('Finance', 10, 'naseef', 'naseef'),
  ('Golden Mile', 5, 'naseef', 'visakh'),
  ('Greens', 7, 'naseef', 'visakh'),
  ('HR', 8, 'naseef', 'naseef'),
  ('Information Technology', 0, 'naseef', 'naseef'),
  ('Marketing', 13, 'visakh', 'naseef'),
  ('Mirdif', 3, 'naseef', 'visakh'),
  ('Nation Tower', 5, 'naseef', 'visakh'),
  ('Operations', 6, 'visakh', 'naseef'),
  ('Production', 8, 'naseef', 'naseef'),
  ('Purchase', 15, 'visakh', 'naseef'),
  ('Rapid', 15, 'naseef', 'visakh'),
  ('Retail', 3, 'naseef', 'visakh'),
  ('SZR', 7, 'naseef', 'visakh'),
  ('Warehouse', 11, 'visakh', 'naseef')
), agents AS (
  SELECT DISTINCT ON (lower(name)) id, lower(name) AS lname FROM "User"
  WHERE role IN ('ADMIN', 'AGENT') AND disabled = false ORDER BY lower(name), id
), upd AS (
  UPDATE "Department" d SET "userCount" = p.users FROM plan p WHERE d.name = p.dept RETURNING d.id
)
INSERT INTO "DeptRotation" ("departmentId", "planAId", "planBId")
SELECT d.id, ua.id, ub.id
FROM plan p
JOIN "Department" d ON d.name = p.dept
LEFT JOIN agents ua ON ua.lname = p.a
LEFT JOIN agents ub ON ub.lname = p.b;
