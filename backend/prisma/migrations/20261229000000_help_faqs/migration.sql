-- Questions a platform admin adds on Help & Support.
CREATE TABLE "HelpFaq" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HelpFaq_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HelpFaq_createdAt_idx" ON "HelpFaq"("createdAt");
