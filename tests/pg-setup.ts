import { randomBytes } from "node:crypto";
import pg from "pg";
// แต่ละไฟล์เทสต์ได้ schema ของตัวเอง จึงรันพร้อมกันได้โดยข้อมูลไม่ปน
const url = process.env.AWFLOW_TEST_DATABASE_URL;
if (!url) throw new Error("ตั้ง AWFLOW_TEST_DATABASE_URL ก่อน");
const schema = `t_${randomBytes(6).toString("hex")}`;
const c = new pg.Client({ connectionString: url });
await c.connect(); await c.query(`create schema ${schema}`); await c.end();
const u = new URL(url); u.searchParams.set("options", `-csearch_path=${schema}`);
process.env.DATABASE_URL = u.toString();
