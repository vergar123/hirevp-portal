// A photo when there is one, otherwise the blue initials tile used across the portal.
// Initials from the real words of a name. Bracketed parts like "(seed)" or "(Mimi)" are labels or nicknames,
// not part of the name, so they are skipped: "Ben Santos (seed)" -> BS, "Maria (Mimi) Cruz" -> MC.
export function initialsOf(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+/u, "")) // drop leading symbols such as "(" or "-"
    .filter(Boolean);
  if (words.length === 0) return (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase(); // a name that is only a bracket
  const first = [...words[0]][0];
  const last = words.length > 1 ? [...words[words.length - 1]][0] : "";
  return (first + last).toUpperCase();
}

export function Avatar({
  name,
  photoUrl,
  size = "md",
  className = "",
}: {
  name: string;
  photoUrl?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const box = { sm: "h-10 w-10 text-sm rounded-lg", md: "h-14 w-14 text-base rounded-xl", lg: "h-20 w-20 text-2xl rounded-2xl", xl: "h-40 w-40 text-5xl rounded-3xl" }[size];
  if (photoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={photoUrl} alt="" className={`${box} shrink-0 bg-slate-100 object-cover shadow-sm ${className}`} />
    );
  }
  return (
    <div aria-hidden="true" className={`flex ${box} shrink-0 items-center justify-center bg-blue-500 font-semibold text-white shadow-sm ${className}`}>
      {initialsOf(name)}
    </div>
  );
}
