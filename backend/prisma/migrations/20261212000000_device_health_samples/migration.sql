-- Per-phone step totals for a calendar day (same account, multi-device merge).
CREATE TABLE "DeviceHealthSample" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "steps" INTEGER NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceHealthSample_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeviceHealthSample_userId_day_deviceId_key" ON "DeviceHealthSample"("userId", "day", "deviceId");
CREATE INDEX "DeviceHealthSample_userId_day_idx" ON "DeviceHealthSample"("userId", "day");

ALTER TABLE "DeviceHealthSample" ADD CONSTRAINT "DeviceHealthSample_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
