"use client";
import { Suspense, use } from "react";
import { Wiki } from "@/components/wiki";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense><Wiki key={id} project={id} /></Suspense>;
}
