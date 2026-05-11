import type { ReportReason } from "../api/feedApi";

export type ReportReasonOption = {
  key: ReportReason;
  label: string;
  sublabel: string;
};

export const POST_REPORT_REASONS: ReportReasonOption[] = [
  {
    key: "harassment_bullying",
    label: "Harassment & Bullying",
    sublabel: "e.g., Posts targeting or mocking specific individuals",
  },
  {
    key: "inappropriate_content",
    label: "Inappropriate Content",
    sublabel: "e.g., Using profanity or vulgarity in titles or descriptions",
  },
  {
    key: "offensive_content",
    label: "Offensive Content",
    sublabel: "e.g., Racism, religious disrespect, or cultural appropriation",
  },
  {
    key: "dangerous_cooking_advice",
    label: "Dangerous Cooking Advice",
    sublabel: "e.g., Instructions that risk food poisoning or fire",
  },
  {
    key: "false_information",
    label: "False Information",
    sublabel: "e.g., Fake ingredients or steps",
  },
  {
    key: "misleading_metadata",
    label: "Misleading Metadata",
    sublabel: "e.g., False spice levels, prep times, or meal types",
  },
  {
    key: "spam_scams",
    label: "Spam & Scams",
    sublabel: "e.g., Low-quality repetitive posts or fraudulent links",
  },
  {
    key: "intellectual_property",
    label: "Intellectual Property",
    sublabel: "e.g., Stolen recipes or photos used without credit",
  },
  {
    key: "promotional_content",
    label: "Promotional Content",
    sublabel: "e.g., Posts meant only for selling or commercial ads",
  },
  {
    key: "irrelevant_content",
    label: "Irrelevant Content",
    sublabel: "e.g., Posting non-food items or unrelated personal blogs",
  },
  {
    key: "other",
    label: "Others",
    sublabel: "",
  },
];

export const USER_REPORT_REASONS: ReportReasonOption[] = [
  {
    key: "harassment_bullying",
    label: "Harassment & Bullying",
    sublabel: "e.g., Targeted stalking or persistent abuse of others",
  },
  {
    key: "hate_speech",
    label: "Hate Speech",
    sublabel: "e.g., Using the profile to promote racism or discrimination",
  },
  {
    key: "impersonation",
    label: "Impersonation",
    sublabel: "e.g., Pretending to be a famous chef or another user",
  },
  {
    key: "scammer_fraud",
    label: "Scammer / Fraud",
    sublabel: "e.g., Profiles created to steal data or trick users",
  },
  {
    key: "inappropriate_username",
    label: "Inappropriate Username",
    sublabel: "e.g., Profiles using profanity or offensive names",
  },
  {
    key: "spam_account",
    label: "Spam Account",
    sublabel: "e.g., Accounts dedicated to posting repetitive links or ads",
  },
  {
    key: "dangerous_behavior",
    label: "Dangerous Behavior",
    sublabel: "e.g., Promoting self-harm or physical violence",
  },
  {
    key: "underage_user",
    label: "Underage User",
    sublabel: "e.g., Reporting an account that does not meet the age requirement",
  },
  {
    key: "fake_account",
    label: "Fake Account",
    sublabel: "e.g., Bot-generated profiles or non-human entities",
  },
  {
    key: "other",
    label: "Others",
    sublabel: "e.g., Any other account-level violation",
  },
];
