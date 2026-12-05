import ApiClient from "./client";

/** One part of the app the user can export (e.g. "Pantry"). */
export type ExportModule = {
  key: string;
  label: string;
  description: string;
  /** How many items the user has in it; null if it couldn't be counted. */
  count: number | null;
};

export type ExportFormat = "pdf" | "json";

/** pdf: the report as base64. json: the raw data. */
export type DownloadedExport =
  | { file_name: string; format: "pdf"; content_base64: string }
  | { file_name: string; format?: "json"; export: unknown };

export type EmailedExport = {
  delivered: true;
  sent_to: string;
  file_name: string;
};

export const dataExportApi = {
  /** The categories shown in the picker, with item counts. */
  getModules: async (): Promise<ExportModule[]> => {
    const response = await ApiClient.get<{ modules: ExportModule[] }>("/data-export/modules");
    return response.data.modules;
  },

  /** Returns the export so the app can save it as a file. */
  download: async (modules: string[], format: ExportFormat = "pdf"): Promise<DownloadedExport> => {
    const response = await ApiClient.post<DownloadedExport>("/data-export", {
      modules,
      delivery: "download",
      format,
    });
    return response.data;
  },

  /** Emails the export to the account's own email address. */
  email: async (modules: string[], format: ExportFormat = "pdf"): Promise<EmailedExport> => {
    const response = await ApiClient.post<EmailedExport>("/data-export", {
      modules,
      delivery: "email",
      format,
    });
    return response.data;
  },
};
