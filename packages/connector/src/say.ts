/** ข้อความในเทอร์มินัลตามภาษาของเครื่อง ตั้งเองได้ด้วย AWFLOW_LANG=th หรือ en */
const th = (process.env.AWFLOW_LANG || Intl.DateTimeFormat().resolvedOptions().locale).startsWith("th");
export const say = (thai: string, english: string) => (th ? thai : english);
