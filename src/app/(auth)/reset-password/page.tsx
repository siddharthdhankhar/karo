import type { Metadata } from "next";
import { AuthForms } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return <AuthForms mode="reset" />;
}
