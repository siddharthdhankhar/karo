import type { Metadata } from "next";
import { AuthForms } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  const google = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  return <AuthForms mode="register" googleEnabled={google} />;
}
