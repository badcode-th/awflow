"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, BookOpen, FolderOpen, KeyRound, ScrollText, Users, Scale, History, House, ChevronDown, Languages, LogOut, ShieldCheck, SquareCheckBig, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Bell } from "@/components/bell";
import { Logo } from "@/components/logo";
import { TwoStep } from "@/components/two-step";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem,
  SidebarProvider, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar";
import { api, post } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import { lang, switchLang, t } from "@/lib/i18n";
import { toAnswer } from "@/lib/questions";
import type { GateItem, Me, ProjectItem, QuestionItem, StatusView } from "@/lib/types";

const ProjectContext = createContext<{ project: string | null; keep: <T extends { projectId: string }>(xs: T[]) => T[] }>({ project: null, keep: (x) => x });
export const useProject = () => useContext(ProjectContext);

/** องค์กรบังคับยืนยันสองชั้น แต่คนนี้ยังไม่ได้ตั้ง */
function MustSetUp() {
  return <main className="mx-auto grid w-full max-w-lg gap-6 px-4 pt-[12vh] pb-10"><Logo height={44} /><p>{t("องค์กรให้ทุกคนยืนยันตัวตนสองชั้น ตั้งค่าก่อนจึงจะใช้งานต่อได้", "Your organisation requires two-step sign-in. Set it up to continue")}</p><TwoStep /></main>;
}
export function Shell({ me, children }: { me: ShellMe; children: React.ReactNode }) {
  const live = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/me"), enabled: me.mustSetupTotp });
  return me.mustSetupTotp && live.data?.mustSetupTotp !== false ? <MustSetUp /> : <Frame me={me}>{children}</Frame>;
}
export type ShellMe = Pick<Me, "id" | "name" | "username" | "isAdmin" | "isAuditor" | "mustSetupTotp">;
function Frame({ me, children }: { me: ShellMe; children: React.ReactNode }) {
  const [project, setProject] = useState<string | null>(null);
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const router = useRouter();
  const names: Record<string, string> = { all: t("ทุกโปรเจกต์", "All projects"), ...Object.fromEntries((projects.data ?? []).map((p) => [p.id, p.name])) };
  const adminOf = (projects.data ?? []).filter((p) => p.isAdmin);
  return (
    <ProjectContext value={{ project, keep: (xs) => (project ? xs.filter((x) => x.projectId === project) : xs) }}>
      <SidebarProvider>
        <Menu system={me.isAdmin} auditor={me.isAuditor} settings={(adminOf.find((p) => p.id === project) ?? adminOf[0])?.id ?? null} />
        <SidebarInset className="min-w-0">
          <header className="flex items-center gap-3 border-b px-3 py-1 md:px-6">
            <SidebarTrigger className="size-11 md:hidden" aria-label={t("เปิดเมนู", "Open menu")} />
            <Select value={project ?? "all"} onValueChange={(v) => setProject(v === "all" ? null : (v as string))} items={names}>
              <SelectTrigger aria-label={t("เลือกโปรเจกต์", "Choose project")} className="h-11! min-w-48 max-md:min-w-0 max-md:flex-1 border-0 bg-transparent px-2 text-base font-medium shadow-none hover:bg-muted"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(names).map(([id, n]) => <SelectItem key={id} value={id} className="min-h-10 text-base">{n}</SelectItem>)}</SelectContent>
            </Select>
            <span className={`ml-auto text-sm max-md:sr-only ${projects.isError ? "text-bad" : "text-muted-foreground"}`}>{projects.isError ? t("ติดต่อระบบไม่ได้ ", "Cannot reach the server ") : ""}{projects.dataUpdatedAt ? t(`ล่าสุด ${fmtTime(new Date(projects.dataUpdatedAt).toISOString())}`, `Updated ${fmtTime(new Date(projects.dataUpdatedAt).toISOString())}`) : ""}</span>
            <Bell />
            <DropdownMenu>
              <DropdownMenuTrigger className=" flex min-h-11 items-center gap-1.5 rounded-md px-2 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                <span className="max-w-32 truncate">{me.name}</span><ChevronDown className="size-4 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuItem className="min-h-10 text-base" render={<Link href="/account" />}><KeyRound />{t("บัญชีของฉัน", "My account")}</DropdownMenuItem>
                <DropdownMenuItem className="min-h-10 text-base" onClick={switchLang}><Languages />{lang() === "th" ? "English" : "ไทย"}</DropdownMenuItem>
                <DropdownMenuItem className="min-h-10 text-base" onClick={async () => { await post("/auth/logout"); router.replace("/login"); router.refresh(); }}><LogOut />{t("ออกจากระบบ", "Sign out")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </header>
          <div className="flex w-full max-w-[1200px] flex-col gap-8 px-4 pt-7 pb-14 md:px-8">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </ProjectContext>
  );
}

function Menu({ settings, system, auditor }: { settings: string | null; system: boolean; auditor: boolean }) {
  const { keep } = useProject();
  const inbox = useQuery({ queryKey: ["inbox"], queryFn: () => api<GateItem[]>("/inbox") });
  const asked = useQuery({ queryKey: ["questions"], queryFn: () => api<QuestionItem[]>("/questions") });
  const status = useQuery({ queryKey: ["status"], queryFn: () => api<StatusView>("/status") });
  const mine = keep(inbox.data ?? []).filter((g) => g.mine).length + keep(asked.data ?? []).filter(toAnswer).length;
  return (
    <Sidebar>
      <SidebarHeader className="px-4 pt-4 pb-1"><Link href="/" className="flex min-h-11 items-center px-2"><Logo /></Link></SidebarHeader>
      <SidebarContent>
        <Group items={[["/", t("ภาพรวม", "Overview"), House], ["/inbox", t("รออนุมัติ", "Approvals"), SquareCheckBig, mine], ["/projects", t("โปรเจกต์", "Projects"), FolderOpen], ["/docs", t("เอกสาร", "Documents"), BookOpen], ["/history", t("ประวัติการอนุมัติ", "Approval history"), History]]} />
        {(settings || system || auditor) && <Group label={auditor ? t("ตรวจสอบ", "Audit") : t("ผู้ดูแล", "Admin")} items={[
          ...(settings ? [["/status", t("สถานะระบบ", "System status"), Activity, status.data?.stuck.length], [`/settings/${settings}`, t("สิทธิ์และเครื่อง", "Access and machines"), ShieldCheck]] satisfies Item[] : []),
          ...(system ? [["/people", t("บัญชีผู้ใช้", "Accounts"), Users], ["/org", t("กฎกลาง", "Organisation rules"), Scale]] satisfies Item[] : []),
          ...(system || auditor ? [["/audit", t("บันทึกตรวจสอบ", "Audit log"), ScrollText]] satisfies Item[] : []),
        ]} />}
      </SidebarContent>
    </Sidebar>
  );
}
type Item = [href: string, text: string, icon: LucideIcon, count?: number];
function Group({ label, items }: { label?: string; items: Item[] }) {
  const path = usePathname();
  const { setOpenMobile } = useSidebar();
  const under: Record<string, string[]> = { "/inbox": ["/gates", "/questions"], "/projects": ["/works"] };
  return (
    <SidebarGroup className="px-3 py-1">
      {label && <SidebarGroupLabel className="mt-3 text-[13px]">{label}</SidebarGroupLabel>}
      <SidebarMenu>
        {items.map(([href, text, Icon, count]) => (
          <SidebarMenuItem key={href}>
            <SidebarMenuButton isActive={href === "/" ? path === "/" : [href, ...(under[href] ?? [])].some((h) => path.startsWith(h))}
              className="h-11 gap-3 rounded-md px-3 text-base md:h-10 [&_svg]:size-4.5 [&_svg]:text-muted-foreground" render={<Link href={href} onClick={() => setOpenMobile(false)} />}>
              <Icon /><span>{text}</span>
            </SidebarMenuButton>
            {count ? <SidebarMenuBadge className="top-1/2! right-2 h-5 min-w-5 -translate-y-1/2 rounded-sm bg-wait-bg text-sm font-semibold text-wait">{count}</SidebarMenuBadge> : null}
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}
