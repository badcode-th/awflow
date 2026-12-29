/** ตัดค่าที่หน้าตาเป็นรหัสลับออกก่อนส่งขึ้นเว็บ */
export function redact(s: string) {
  return s
    .replace(/\b(sk-[\w-]{12,}|glpat-[\w-]{12,}|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{16}|xox[a-z]-[\w-]{10,})\b/g, "[ปิดบัง]")
    .replace(/\b(Bearer\s+)[\w.~+/-]{16,}=*/gi, "$1[ปิดบัง]")
    .replace(/((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*["']?)[^\s"',;]{6,}/gi, "$1[ปิดบัง]")
    .replace(/(\w+:\/\/[^\s:/@]+:)[^\s@/]+@/g, "$1[ปิดบัง]@");
}
