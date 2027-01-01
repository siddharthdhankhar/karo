import type { Metadata } from "next";
import { AuthForms } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return <AuthForms mode="forgot" />;
}
