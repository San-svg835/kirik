import bcrypt from 'bcryptjs';
import { assertRequiredEnv, env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { User } from '../models/User.js';

async function seedAdmin() {
  assertRequiredEnv(['MONGODB_URI', 'ADMIN_EMAIL', 'ADMIN_PASSWORD']);

  const email = env.adminEmail.trim().toLowerCase();
  const name = env.adminName.trim() || 'Krikbuzz Admin';
  const password = env.adminPassword;

  if (password.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters long.');
  }

  await connectDB(env.mongodbUri);

  const passwordHash = await bcrypt.hash(password, 12);
  const existing = await User.findOne({ email });

  if (existing) {
    existing.name = name;
    existing.role = 'admin';
    existing.passwordHash = passwordHash;
    await existing.save();
    console.log(`Updated existing admin user: ${email}`);
  } else {
    await User.create({
      name,
      email,
      passwordHash,
      role: 'admin',
    });
    console.log(`Created admin user: ${email}`);
  }

  await disconnectDB();
}

seedAdmin().catch(async (err) => {
  console.error('Failed to seed admin:', err.message);
  await disconnectDB();
  process.exit(1);
});
