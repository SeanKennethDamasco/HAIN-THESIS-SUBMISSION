import * as FileSystem from "expo-file-system/legacy";
import { API_BASE_URL } from "./client";
import { getAccessToken } from "./tokenStorage";

export interface UploadResponse {
  url: string;
  public_id: string;
  width?: number;
  height?: number;
  duration?: number;
}

async function uploadFile(
  endpoint: string,
  uri: string,
  fieldName: string = "file",
  timeoutMs: number = 60000,
): Promise<UploadResponse> {
  const token = await getAccessToken();
  const uploadType = ((FileSystem as any).FileSystemUploadType?.MULTIPART ?? "multipart") as any;

  const result = await FileSystem.uploadAsync(
    `${API_BASE_URL}${endpoint}`,
    uri,
    {
      fieldName,
      httpMethod: "POST",
      uploadType,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    },
  );

  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Upload failed (${result.status}): ${result.body}`);
  }

  return JSON.parse(result.body);
}

export const uploadApi = {
  uploadImage: async (imageUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/image", imageUri);
  },

  uploadVideo: async (videoUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/video", videoUri);
  },

  uploadProfileImage: async (imageUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/profile", imageUri);
  },

  deleteUpload: async (publicId: string, resourceType: "image" | "video" = "image"): Promise<void> => {
    const token = await getAccessToken();
    const response = await fetch(
      `${API_BASE_URL}/upload/${encodeURIComponent(publicId)}?resource_type=${resourceType}`,
      {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (!response.ok) throw new Error(`Delete failed (${response.status})`);
  },
};

export default uploadApi;
