require("dotenv").config();

const mongoose = require("mongoose");

const { sweepResources } = require("../services/LinkHealthService");

/**
 * One manual sweep, for an operator who does not want to wait for the next
 * scheduled tick:
 *
 *   npm run links:check
 *   npm run links:check -- 100
 *   npm run links:check -- 100 --force
 */
const main = async () => {
  const args = process.argv.slice(2);
  const limitArg = args.find((arg) => /^\d+$/.test(arg));
  const limit = limitArg
    ? Number(limitArg)
    : Number(process.env.LINK_HEALTH_BATCH_SIZE) || 50;
  const force = args.includes("--force");

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not set");
  }

  await mongoose.connect(process.env.MONGO_URI);

  try {
    const summary = await sweepResources({ limit, force });

    console.log(
      `Checked ${summary.checked}: ${summary.byStatus.ok} ok, ` +
        `${summary.byStatus.broken} broken, ${summary.byStatus.restricted} restricted, ` +
        `${summary.byStatus.unreachable} unreachable`,
    );

    if (summary.brokenLinks.length > 0) {
      console.log("\nBroken links:");
      summary.brokenLinks.forEach((link) => {
        console.log(`- ${link.url} (HTTP ${link.statusCode ?? "none"})`);
      });
    }

    process.exitCode = 0;
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error(`Link check failed: ${error.message}`);
  process.exitCode = 1;
});
