require("dotenv").config();

const mongoose = require("mongoose");

const { indexPending } = require("../services/SearchIndexService");

/**
 * Builds or refreshes the vector index by hand:
 *
 *   npm run search:index
 *   npm run search:index -- 100
 *   npm run search:index -- 100 --force
 *
 * Without --force only records that are missing, changed, or embedded with a
 * different provider/model are processed.
 */
const main = async () => {
  const args = process.argv.slice(2);
  const limitArg = args.find((arg) => /^\d+$/.test(arg));
  const limit = limitArg ? Number(limitArg) : 100;
  const force = args.includes("--force");

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not set");
  }

  await mongoose.connect(process.env.MONGO_URI);

  try {
    if (force) {
      const summary = await indexPending({ limit: 5000, force: true });
      console.log(
        `Rebuilt ${summary.indexed} of ${summary.scanned} records with ${summary.provider}/${summary.model}`,
      );
      return;
    }

    let total = 0;
    let rounds = 0;
    let summary;

    do {
      summary = await indexPending({ limit });
      total += summary.indexed;
      rounds += 1;
      console.log(
        `Pass ${rounds}: indexed ${summary.indexed}, queued ${summary.queued - summary.indexed}, provider ${summary.provider}/${summary.model}`,
      );
    } while (summary.indexed > 0 && summary.queued - summary.indexed > 0 && rounds < 100);

    console.log(`Done: ${total} records embedded.`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error(`Search indexing failed: ${error.message}`);
  process.exitCode = 1;
});
