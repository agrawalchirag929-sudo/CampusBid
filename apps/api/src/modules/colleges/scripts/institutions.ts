import mongoose from 'mongoose';
import { loadConfig } from '../../../config.js';
import { createCollegeModel } from '../model.js';
import { institution, requests } from '../onboarding.js';
async function run() {
  const uri = loadConfig().MONGO_URI;
  if (!uri) throw new Error('Set MONGO_URI');
  await mongoose.connect(uri);
  try {
    const [action, slug, name, ...domains] = process.argv.slice(2);
    const queue = requests(mongoose.connection);
    if (action === 'list') {
      console.log(
        JSON.stringify(
          await queue.find().sort({ createdAt: 1 }).toArray(),
          null,
          2,
        ),
      );
      return;
    }
    if (action !== 'approve' || !slug || !name || !domains.length)
      throw new Error(
        'Use list or approve <slug> "<verified name>" <verified domain> [...]',
      );
    const emailDomains = domains.map(
      (domain) => institution.parse({ name, domain }).domain,
    );
    const College = createCollegeModel(mongoose.connection);
    await College.init();
    await College.create({ name, slug, emailDomains, active: true });
    await queue.deleteMany({ _id: { $in: emailDomains } });
    console.info('Institution added');
  } finally {
    await mongoose.disconnect();
  }
}
void run().catch(() => {
  console.error(
    'Could not complete the operation. Check arguments, domain and slug uniqueness, and database connectivity.',
  );
  process.exitCode = 1;
});
