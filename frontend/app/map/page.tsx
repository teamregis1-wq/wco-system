import { redirect } from "next/navigation";

/** The old map page moved into the workspace as the GIS Explorer; keep old links working. */
export default function MapRedirect() {
  redirect("/explorer");
}
