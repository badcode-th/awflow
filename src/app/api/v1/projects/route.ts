import { methodNotAllowed, projects, v1 } from "@/server/v1";
export const GET = (req: Request) => v1(req, (access, url) => projects(access, url));
export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
