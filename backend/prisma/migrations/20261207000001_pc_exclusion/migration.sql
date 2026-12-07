-- PC Health exclusions: a flagged check the admin accepts on one PC. Additive only.

CREATE TABLE "PcExclusion" (
    "id" SERIAL NOT NULL,
    "pcId" INTEGER NOT NULL,
    "checkKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'CHANGE',
    "detail" TEXT,
    "status" TEXT,
    "reason" TEXT NOT NULL,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PcExclusion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PcExclusion_pcId_checkKey_key" ON "PcExclusion"("pcId", "checkKey");
ALTER TABLE "PcExclusion" ADD CONSTRAINT "PcExclusion_pcId_fkey" FOREIGN KEY ("pcId") REFERENCES "Pc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PcExclusion" ADD CONSTRAINT "PcExclusion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
