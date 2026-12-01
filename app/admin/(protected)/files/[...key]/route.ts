import { adminSession } from "@/lib/admin-auth";
import { getStore } from "@/lib/files";

const IMAGE_KEY = /^(vp|client)\/[0-9a-f-]{36}\/\d{10,16}\.webp$/;
const LEAVE_KEY = /^leave\/[0-9a-f-]{36}\/[0-9a-f]{16}-[A-Za-z0-9._-]{1,110}$/;

// VP photos, client logos and time-off attachments, for admins only.
export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params;
  const path = key.join("/");
  const isLeave = LEAVE_KEY.test(path);
  if (!IMAGE_KEY.test(path) && !isLeave) return new Response("Not found", { status: 404 });

  const admin = await adminSession();
  if (!admin) return new Response("Unauthorized", { status: 401 });

  let fileName: string | null = null;
  if (isLeave) {
    // only files that really belong to a request (stops probing the storage)
    const { data } = await admin.supabase.from("leave_attachments").select("file_name").eq("storage_path", path).maybeSingle();
    if (!data) return new Response("Not found", { status: 404 });
    fileName = String(data.file_name);
  }

  try {
    const file = await getStore().get(path);
    if (!file) return new Response("Not found", { status: 404 });
    const inline = file.contentType.startsWith("image/");
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": file.contentType,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        ...(fileName ? { "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${fileName.replace(/"/g, "")}"` } : {}),
      },
    });
  } catch (error) {
    console.error("File read failed:", error);
    return new Response("Not found", { status: 404 });
  }
}
