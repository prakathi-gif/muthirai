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
  /** The signed data behind this result, holding only the shared fields. */
  proof?: SignedProof;
  /** The seal matches, but the college reported this key as stolen. */
  keyCompromised?: boolean;
};

// Signed data anyone can check without trusting our website.
export type SignedProof = {
  sdJwt: string;
  mlDsaSignature: string;
  ed25519PublicKey: string;
  mlDsaPublicKey: string;
};

// What the API sends to the website. Dates are ISO text.
export type CurrentUser = { name: string; email: string; role: Role; collegeName: string | null };
export type CollegeStatus = "pending" | "approved" | "suspended";
export type Person = { id: string; name: string; email: string; canLogIn: boolean };
export type AdminCollege = {
  id: string;
  name: string;
  status: CollegeStatus;
  createdAt: string;
  certificates: number;
  staff: Person[];
};
export type CollegeOverview = {
  name: string;
  status: CollegeStatus;
  certificates: number;
  revoked: number;
  students: number;
};
export type CollegeCertificate = {
  id: string;
  email: string;
  fields: CertificateFields;
  issuedAt: string;
  revokedAt: string | null;
  revocationReason: string | null;
};
export type CsvRow = {
  line: number;
  email: string;
  fields: Partial<Record<FieldName, string>>;
  errors: string[];
};
export type CollegeKey = {
  id: string;
  status: "active" | "retired" | "compromised";
  createdAt: string;
  certificates: number;
};
export type Activity = {
  id: number;
  action: string;
  actor: string | null;
  collegeName: string | null;
  result: string | null;
  createdAt: string;
};
export type StudentCertificate = {
  id: string;
  collegeName: string;
  fields: CertificateFields;
  issuedAt: string;
  revokedAt: string | null;
  links: { id: string; fields: FieldName[]; expiresAt: string }[];
};
/** A path on the website. The secret part is after the "#". */
export type SecretLink = { path: string; expiresAt: string };
