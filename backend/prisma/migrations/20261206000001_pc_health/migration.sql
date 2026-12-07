-- PC Health: PCs enrolled by APC_Health.ps1 and their daily reports. Additive only.

CREATE TABLE "Pc" (
    "id" SERIAL NOT NULL,
    "machineGuid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "serial" TEXT,
    "model" TEXT,
    "windows" TEXT,
    "ip" TEXT,
    "signedIn" TEXT,
    "keyHash" TEXT NOT NULL,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enrolledBy" TEXT,
    "lastReportAt" TIMESTAMP(3),
    "lastResult" TEXT,
    "lastFails" INTEGER NOT NULL DEFAULT 0,
    "lastWarns" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "departmentId" INTEGER,
    CONSTRAINT "Pc_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Pc_machineGuid_key" ON "Pc"("machineGuid");
ALTER TABLE "Pc" ADD CONSTRAINT "Pc_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "PcReport" (
    "id" SERIAL NOT NULL,
    "pcId" INTEGER NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" TEXT NOT NULL,
    "fails" INTEGER NOT NULL,
    "warns" INTEGER NOT NULL,
    "proof" TEXT,
    "version" TEXT,
    "checks" JSONB NOT NULL,
    CONSTRAINT "PcReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PcReport_pcId_receivedAt_idx" ON "PcReport"("pcId", "receivedAt");
ALTER TABLE "PcReport" ADD CONSTRAINT "PcReport_pcId_fkey" FOREIGN KEY ("pcId") REFERENCES "Pc"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Ticket" ADD COLUMN "pcId" INTEGER, ADD COLUMN "pcCheck" TEXT,
    ADD COLUMN "pcVerify" TEXT, ADD COLUMN "pcVerifyAt" TIMESTAMP(3), ADD COLUMN "pcVerifyNote" TEXT;
CREATE INDEX "Ticket_pcId_idx" ON "Ticket"("pcId");
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_pcId_fkey" FOREIGN KEY ("pcId") REFERENCES "Pc"("id") ON DELETE SET NULL ON UPDATE CASCADE;
