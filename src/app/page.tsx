import { redirect } from "next/navigation";
import { hasDevelopmentSession } from "@/lib/auth/dev-access";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  redirect((await hasDevelopmentSession()) ? "/dashboard" : "/sign-in");
}
