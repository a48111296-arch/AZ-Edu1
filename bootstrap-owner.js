import "dotenv/config";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import bcrypt from "bcryptjs";
import { pool } from "../src/db.js";

const rl = readline.createInterface({ input, output });
try {
  const fullName = process.env.OWNER_NAME || await rl.question("Owner full name: ");
  const phone = process.env.OWNER_PHONE || await rl.question("Owner phone: ");
  const password = await rl.question("Create owner password (min 14 chars): ");
  if (!fullName.trim() || !phone.trim() || password.length < 14) {
    throw new Error("Name/phone are required and owner password must be at least 14 characters.");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO users(full_name, phone) VALUES ($1,$2) RETURNING id`,
      [fullName.trim(), phone.trim()]
    );
    const userId = inserted.rows[0].id;
    const hash = await bcrypt.hash(password, 12);
    await client.query(
      `INSERT INTO user_credentials(user_id,password_hash) VALUES ($1,$2)
       ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()`,
      [userId, hash]
    );
    await client.query(
      "INSERT INTO user_roles(user_id,role) VALUES ($1,'owner') ON CONFLICT DO NOTHING",
      [userId]
    );
    await client.query("COMMIT");
    console.log("Owner account created/updated. Password was not printed or stored in this project.");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally { client.release(); }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  rl.close();
  await pool.end();
}
