"use client";

import { ErrorPanel } from "@/app/_components/error-panel";

export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <ErrorPanel error={error} retry={retry} />;
}
