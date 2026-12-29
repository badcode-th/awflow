import { methodNotAllowed, openapi } from "@/server/v1";

export function GET() { return Response.json(openapi); }
export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
