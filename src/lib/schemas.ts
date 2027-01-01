import { z } from "zod";
import { isValidTimezone } from "./time";

const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .max(254, "Email is too long.")
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address.");

const passwordSchema = z.string().min(8, "Password must be at least 8 characters.").max(128, "Password is too long.");

const timezoneSchema = z
  .string()
  .trim()
  .refine((value) => isValidTimezone(value), "Choose a valid timezone.");

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80, "Name must be 80 characters or fewer."),
  email: emailSchema,
  password: passwordSchema,
  timezone: z.string().optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(128),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10, "Reset token is missing."),
  password: passwordSchema,
});

export const onboardingSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80, "Name must be 80 characters or fewer."),
  timezone: timezoneSchema,
  focus: z.enum(["Internship", "Placement / Full-time", "Both"]),
});

export const profilePatchSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80, "Name must be 80 characters or fewer.").optional(),
  timezone: timezoneSchema.optional(),
  focus: z.enum(["Internship", "Placement / Full-time", "Both"]).optional(),
  followUpDays: z
    .number()
    .int("Follow-up window must be a whole number of days.")
    .min(1, "Follow-up window must be at least 1 day.")
    .max(60, "Follow-up window can be at most 60 days.")
    .optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().max(128).nullable().optional(),
  newPassword: passwordSchema,
});
