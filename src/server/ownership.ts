import "server-only";

/** ใช้ alias w ของ works ด้านนอกเสมอ และเริ่มจาก works เพื่อไม่ให้ชื่อเจ้าของหายเมื่อไม่มีเครื่อง */
export const WORK_OWNER_IDS_SQL = `(select coalesce(array_agg(distinct owner_user.id) filter (where owner_user.id is not null),'{}')
  from works owner_work cross join users owner_user
  where owner_work.id=w.id and (
    owner_user.id=(select owner_machine.owner_id from machines owner_machine where owner_machine.id=owner_work.session_machine_id)
    or owner_user.id=owner_work.responsible_id
    or lower(trim(owner_user.username))=lower(trim(owner_work.data->>'owner'))
    or lower(trim(owner_user.name))=lower(trim(owner_work.data->>'owner'))
  ))`;
