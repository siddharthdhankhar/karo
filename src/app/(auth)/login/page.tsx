import type { Metadata } from "next";
import { AuthForms } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  const demo = process.env.KARO_ENABLE_DEMO !== "false" && process.env.NODE_ENV !== "production";
  const google = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  return <AuthForms mode="login" demoEnabled={demo} googleEnabled={google} />;
}
