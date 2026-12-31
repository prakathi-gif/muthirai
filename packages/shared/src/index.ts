import { z } from "zod";

// The details printed on every certificate. A student can hide any of them.
const text = (max: number) => z.string().trim().min(1, "is empty").max(max, `is longer than ${max} letters`);

export const certificateFieldsSchema = z.object({
  studentName: text(100),
  registerNumber: text(40),
  degree: text(100),
  branch: text(100),
  graduationYear: z.coerce
    .number("must be a year, like 2026")
    .int("must be a year, like 2026")
    .min(1950, "must be 1950 or later")
    .max(2100, "must be 2100 or earlier"),
  marks: z.coerce
    .number("must be a number from 0 to 100")
    .min(0, "must be a number from 0 to 100")
    .max(100, "must be a number from 0 to 100"),
});

export type CertificateFields = z.infer<typeof certificateFieldsSchema>;
export type FieldName = keyof CertificateFields;

export const fieldLabels: Record<FieldName, string> = {
  studentName: "Student name",
  registerNumber: "Register number",
  degree: "Degree",
  branch: "Branch",
  graduationYear: "Year of passing",
  marks: "Marks (%)",
};

export const fieldNames = Object.keys(fieldLabels) as FieldName[];
export const fieldNameSchema = z.enum(fieldNames as [FieldName, ...FieldName[]]);

export type Role = "platform_admin" | "college_staff" | "student";

// Results of a public check, in the order the checks run.
export type VerificationResult =
  | "link-not-found"
  | "link-expired"
  | "unknown-issuer"
  | "signature-mismatch"
  | "fields-mismatch"
  | "revoked"
  | "valid";

export type Verification = {
  result: VerificationResult;
  /** Only filled in after both signatures and the shared fields have passed. */
  certificate?: {
    collegeName: string;
    issuedAt: string;
    fields: Partial<CertificateFields>;
    someFieldsHidden: boolean;
  };
  revokedAt?: string;
  /** The seal matches, but the college reported this key as stolen. */
  keyCompromised?: boolean;
};
