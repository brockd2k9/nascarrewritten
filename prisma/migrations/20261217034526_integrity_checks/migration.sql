-- Database-level integrity rules that Prisma's schema language cannot express.
-- These are a backstop: the domain layer validates first with friendly errors.

-- Universe settings is a singleton.
ALTER TABLE "UniverseSetting" ADD CONSTRAINT "UniverseSetting_singleton" CHECK ("id" = 1);

-- Seasons and years.
ALTER TABLE "Season" ADD CONSTRAINT "Season_year_range" CHECK ("year" BETWEEN 1900 AND 2200);
ALTER TABLE "Season" ADD CONSTRAINT "Season_scheduledRaceCount_nonneg" CHECK ("scheduledRaceCount" IS NULL OR "scheduledRaceCount" >= 0);
ALTER TABLE "Season" ADD CONSTRAINT "Season_lock_reason" CHECK (NOT "isLocked" OR ("lockReason" IS NOT NULL AND length(trim("lockReason")) > 0));
ALTER TABLE "SeriesName" ADD CONSTRAINT "SeriesName_years" CHECK ("endYear" IS NULL OR "endYear" >= "startYear");
ALTER TABLE "TrackName" ADD CONSTRAINT "TrackName_years" CHECK ("endYear" IS NULL OR "startYear" IS NULL OR "endYear" >= "startYear");
ALTER TABLE "TeamName" ADD CONSTRAINT "TeamName_years" CHECK ("endYear" IS NULL OR "startYear" IS NULL OR "endYear" >= "startYear");
ALTER TABLE "TrackLayout" ADD CONSTRAINT "TrackLayout_years" CHECK ("validTo" IS NULL OR "validFrom" IS NULL OR "validTo" >= "validFrom");
ALTER TABLE "TrackLayout" ADD CONSTRAINT "TrackLayout_length_pos" CHECK ("lengthMiles" IS NULL OR "lengthMiles" > 0);
ALTER TABLE "CarModel" ADD CONSTRAINT "CarModel_years" CHECK ("lastYear" IS NULL OR "firstYear" IS NULL OR "lastYear" >= "firstYear");

-- Races: counts are never negative; round numbers are positive.
ALTER TABLE "Race" ADD CONSTRAINT "Race_round_pos" CHECK ("round" IS NULL OR "round" > 0);
ALTER TABLE "Race" ADD CONSTRAINT "Race_counts_nonneg" CHECK (
  ("scheduledLaps" IS NULL OR "scheduledLaps" > 0) AND
  ("actualLaps" IS NULL OR "actualLaps" >= 0) AND
  ("cautions" IS NULL OR "cautions" >= 0) AND
  ("cautionLaps" IS NULL OR "cautionLaps" >= 0) AND
  ("leadChanges" IS NULL OR "leadChanges" >= 0) AND
  ("leaders" IS NULL OR "leaders" >= 0) AND
  ("attendance" IS NULL OR "attendance" >= 0) AND
  ("durationSeconds" IS NULL OR "durationSeconds" > 0) AND
  ("totalPurse" IS NULL OR "totalPurse" >= 0)
);
-- A points race must have a round number.
ALTER TABLE "Race" ADD CONSTRAINT "Race_points_round" CHECK (NOT "countsForPoints" OR "round" IS NOT NULL);

-- Entries: an entry names a driver, or records the unresolved name a source gave.
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_driver_identified" CHECK ("driverId" IS NOT NULL OR ("recordedDriverName" IS NOT NULL AND length(trim("recordedDriverName")) > 0));
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_positions_pos" CHECK (
  ("qualifyingPosition" IS NULL OR "qualifyingPosition" > 0) AND
  ("startPosition" IS NULL OR "startPosition" > 0) AND
  ("finishPosition" IS NULL OR "finishPosition" > 0)
);
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_counts_nonneg" CHECK (
  ("lapsCompleted" IS NULL OR "lapsCompleted" >= 0) AND
  ("lapsLed" IS NULL OR "lapsLed" >= 0) AND
  ("prizeMoney" IS NULL OR "prizeMoney" >= 0) AND
  ("qualifyingSpeedMph" IS NULL OR "qualifyingSpeedMph" > 0) AND
  ("qualifyingTimeSec" IS NULL OR "qualifyingTimeSec" > 0)
);
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_laps_led_le_completed" CHECK ("lapsLed" IS NULL OR "lapsCompleted" IS NULL OR "lapsLed" <= "lapsCompleted");
-- Cars that never started cannot have a start or finishing position.
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_nonstarter_positions" CHECK (
  "entryOutcome" NOT IN ('DID_NOT_QUALIFY', 'WITHDRAWN', 'DID_NOT_START')
  OR ("startPosition" IS NULL AND "finishPosition" IS NULL AND "lapsCompleted" IS NULL AND "lapsLed" IS NULL)
);
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_substitute_not_self" CHECK ("substituteForId" IS NULL OR "substituteForId" <> "driverId");

ALTER TABLE "ReliefDriver" ADD CONSTRAINT "ReliefDriver_laps" CHECK (
  ("fromLap" IS NULL OR "fromLap" > 0) AND
  ("toLap" IS NULL OR "fromLap" IS NULL OR "toLap" >= "fromLap") AND
  ("lapsDriven" IS NULL OR "lapsDriven" >= 0)
);

-- Points adjustments must be documented and must name who they apply to.
ALTER TABLE "PointsAdjustment" ADD CONSTRAINT "PointsAdjustment_reason" CHECK (length(trim("reason")) > 0);
ALTER TABLE "PointsAdjustment" ADD CONSTRAINT "PointsAdjustment_target" CHECK (
  ("championship" = 'DRIVER' AND "personId" IS NOT NULL) OR
  ("championship" = 'OWNER' AND "teamId" IS NOT NULL)
);

-- People: death cannot precede birth.
ALTER TABLE "Person" ADD CONSTRAINT "Person_life_dates" CHECK ("deathDate" IS NULL OR "birthDate" IS NULL OR "deathDate" >= "birthDate");
ALTER TABLE "TeamOwnership" ADD CONSTRAINT "TeamOwnership_dates" CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "TeamOwnership" ADD CONSTRAINT "TeamOwnership_share" CHECK ("sharePercent" IS NULL OR ("sharePercent" > 0 AND "sharePercent" <= 100));

-- Content: an approval needs an approver.
ALTER TABLE "ContentRevision" ADD CONSTRAINT "ContentRevision_approval" CHECK ("approvedAt" IS NULL OR "approvedById" IS NOT NULL);
-- An AI-assisted revision can only be PUBLISHED with a recorded human approval.
ALTER TABLE "ContentRevision" ADD CONSTRAINT "ContentRevision_ai_requires_approval" CHECK (
  "origin" <> 'AI_ASSISTED' OR "status" NOT IN ('PUBLISHED', 'SUPERSEDED') OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL)
);
