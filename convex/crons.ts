import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// At night in Europe and America. Convex picks a minute when it is not busy.
crons.daily("remove quiet families", { hourUTC: 3 }, internal.cleanup.sweep, {});

export default crons;
