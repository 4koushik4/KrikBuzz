-- Store the settled over total for predictions so live provider matches keep their result.
ALTER TABLE "predictions" ADD COLUMN "actualRuns" INTEGER;
