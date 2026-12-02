"use client";

import { ErrorPanel } from "@/app/_components/error-panel";

export default function LinkPageError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <ErrorPanel error={error} retry={retry} help="This page could not be loaded. Check your internet connection and try again. If it keeps happening, tell VP Care." />;
}
