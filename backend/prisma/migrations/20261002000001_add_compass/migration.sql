-- CreateTable
CREATE TABLE "CompassTicket" (
    "id" TEXT NOT NULL,
    "ticketNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "category" TEXT,
    "requester" TEXT,
    "assignees" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL,
    "slaResolutionDue" TIMESTAMP(3),
    "resolution" TEXT,
    "open" BOOLEAN NOT NULL,
    "notesCount" INTEGER NOT NULL DEFAULT 0,
    "lastNoteAt" TIMESTAMP(3),
    "lastNoteBy" TEXT,
    "lastNote" TEXT,
    "waitingOn" TEXT,
    "syncedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompassTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompassSync" (
    "id" SERIAL NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "ticketCount" INTEGER,
    "openCount" INTEGER,

    CONSTRAINT "CompassSync_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompassTicket_open_idx" ON "CompassTicket"("open");
