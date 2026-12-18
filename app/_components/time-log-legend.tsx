// The key under a Time log: what the colors and marks on each day mean.
// `full` = the admin / client views (they show Undertime and Late marks); the VP's own page shows the shorter key.
export function TimeLogLegend({ full = true }: { full?: boolean }) {
  const dot = (c: string) => <span aria-hidden className={`mr-1 inline-block h-2.5 w-2.5 rounded-full align-middle ${c}`} />;
  return (
    <p className="border-t border-slate-100 px-5 py-3 text-xs leading-relaxed text-gray-600">
      {full && (
        <>
          <b className="font-semibold text-gray-800">{dot("bg-orange-500")}Orange</b> = under a full day (08:00 on a standard shift): undertime
          {" · "}
        </>
      )}
      <b className="font-semibold text-gray-800">{dot("bg-red-600")}Red</b> = {full ? "no hours or no clock-out" : "no clock-out"}
      {full && (
        <>
          {" · "}
          <b className="font-semibold text-gray-800">Late</b> = clocked in after the shift start
          {" · "}
          <b className="font-semibold text-gray-800">Working</b> = still clocked in
        </>
      )}
      {" · "}
      <b className="font-semibold text-gray-800">Break</b> time is not counted
      {" · "}
      <b className="font-semibold text-gray-800">PTO</b> = paid time off
      {" · "}
      <b className="font-semibold text-gray-800">UTO</b> = unpaid time off
    </p>
  );
}
