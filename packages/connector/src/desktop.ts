/** เตือนบนเครื่องของ dev ส่งข้อความเป็นอาร์กิวเมนต์ ไม่ผ่าน shell ถ้าเครื่องไม่มีโปรแกรมเตือนก็ข้าม เว็บยังบอกอยู่ */
import { execFile } from "node:child_process";

export function desktopNotice(text: string) {
  const done = () => {};
  if (process.platform === "darwin") execFile("osascript", ["-e", "on run argv", "-e", 'display notification (item 1 of argv) with title "awflow"', "-e", "end run", text], done);
  else if (process.platform === "linux") execFile("notify-send", ["--", "awflow", text], done);
}
