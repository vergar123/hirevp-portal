import { Bar } from "@/app/_components/skeleton";

export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading" className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <Bar className="mx-auto h-8 w-32" />
      <Bar className="h-40 rounded-2xl" />
      <Bar className="h-24 rounded-2xl" />
      <Bar className="h-56 rounded-2xl" />
      <span className="sr-only">Loading...</span>
    </div>
  );
}
