// Shown instead of crashing the page when the database can't be read.
export function LoadError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : "Unknown error";
  const outOfDate = /does not exist|schema cache|Could not find/i.test(message);
  console.error("Could not load admin data:", error); // full detail stays in the server log

  return (
    <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
      <h2 className="font-semibold">Couldn&apos;t load the data</h2>
      <p className="mt-1">
        {outOfDate
          ? "The database looks out of date. Run `npx supabase db push` to apply the latest migration, then reload."
          : "Something went wrong while reading from the database. Reload the page; if it keeps happening, check the terminal for details."}
      </p>
      {process.env.NODE_ENV !== "production" && (
        <p className="mt-2 break-words font-mono text-xs text-red-700">{message}</p>
      )}
    </div>
  );
}
