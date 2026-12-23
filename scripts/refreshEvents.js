/**
 * Moves the seeded SkillHub events to upcoming dates so they stay visible.
 *
 * Usage: npm run events:refresh
 *
 * Only events created by the seed scripts are touched (their banner carries
 * the seed mark). Dates are read from the current day and spread from two
 * days ahead, so the upcoming filter in the API keeps showing them.
 */
require("dotenv").config();

const mongoose = require("mongoose");
const Event = require("../models/EventsModel");

const SEED_BANNER = /picsum\.photos\/seed\/skillhub-(demo|seed)-event-/i;
const START_IN_DAYS = 2;
const STEP_IN_DAYS = 5;

// The demo seed keeps one past recording on purpose; leave it in the past.
const PAST_TITLES = new Set(["Workspace tour: courses, tracks and progress"]);

const upcomingDate = (offsetDays, hour = 18) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, 0, 0, 0);
  return date;
};

async function main() {
  await mongoose.connect(process.env.MONGO_URI);

  const events = await Event.find({ banner: SEED_BANNER }).sort({ date: 1 });
  const upcoming = events.filter((event) => !PAST_TITLES.has(event.title));

  if (upcoming.length === 0) {
    console.log("No seeded events found. Run `npm run seed:demo` first.");
    return;
  }

  for (const [index, event] of upcoming.entries()) {
    const date = upcomingDate(START_IN_DAYS + index * STEP_IN_DAYS);
    await Event.updateOne({ _id: event._id }, { $set: { date } });
    console.log(`${event.title} -> ${date.toISOString()}`);
  }

  console.log(`Rescheduled ${upcoming.length} seeded events.`);
}

main()
  .catch((error) => {
    console.error("Event refresh failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
