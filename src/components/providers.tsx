"use client";
import { useState, useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 2_000, refetchInterval: 5_000,
        retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status < 500),
      },
    },
  }));
  // ภาษาอยู่ที่ <html lang> ซึ่งอ่านได้เฉพาะในเบราว์เซอร์ ข้อมูลทุกหน้าก็โหลดจากเบราว์เซอร์อยู่แล้ว
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);
  if (!ready) return null;
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{children}</TooltipProvider>
      <Toaster position="bottom-right" theme="light" toastOptions={{ style: { fontFamily: "inherit" } }} />
    </QueryClientProvider>
  );
}
