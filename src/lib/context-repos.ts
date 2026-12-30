import type { ContextRepo } from "../../packages/connector/src/context-list";

/** repo ที่ agent ดึงมาอ่านประกอบงาน web คือหน้าเว็บของ repo ถ้าเดาได้ */
export interface ContextRepoItem extends ContextRepo { web: string | null }
