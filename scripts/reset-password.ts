// npm run reset-password -- someone@example.com
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../server/guard.ts';
import { dbPath, fail } from './common.ts';

const email = (process.argv[2] ?? fail('Say whose password to change: npm run reset-password -- someone@example.com')).trim().toLowerCase();
if (!existsSync(dbPath)) fail('There is no database yet.');
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 10000');
const user = db.prepare('SELECT id, name FROM users WHERE email = ?').get(email) as { id: number; name: string } | undefined;
if (!user) fail(`There is no account for ${email}.`);
const ask = createInterface({ input: process.stdin, output: process.stdout });
const password = await ask.question(`New password for ${user!.name}: `);
ask.close();
if (password.length < 8 || password.length > 200) fail('Use at least 8 characters.');
db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(await hashPassword(password), user!.id);
db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user!.id);
db.close();
console.log('Password changed. They have been signed out everywhere and can sign in with the new one.');
