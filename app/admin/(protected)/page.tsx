import { redirect } from "next/navigation";

// The Clients list is the admin home screen for now
export default function AdminHomePage() {
  redirect("/admin/clients");
}
