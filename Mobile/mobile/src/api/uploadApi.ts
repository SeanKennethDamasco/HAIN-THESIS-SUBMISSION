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

function guessMimeType(uri: string, mediaType: "image" | "video"): string {
  // Use only the filename portion to avoid false matches on package name dots
  const filename = uri.split("/").pop() ?? "";
  const ext = filename.includes(".") ? filename.split(".").pop()?.toLowerCase() ?? "" : "";
  if (mediaType === "video") {
    if (ext === "mov") return "video/quicktime";
    return "video/mp4";
  }
  if (ext === "png") return "image/png";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  return "image/jpeg";
}

async function uploadFile(
  endpoint: string,
  uri: string,
  mediaType: "image" | "video" = "image",
  fieldName: string = "file",
): Promise<UploadResponse> {
  const token = await getAccessToken();

  // FileSystem.uploadAsync uses the native upload path and reliably handles
  // Android file:// URIs — fetch + FormData can fail on certain Android versions
  const result = await FileSystem.uploadAsync(`${API_BASE_URL}${endpoint}`, uri, {
    httpMethod: "POST",
    uploadType: 1, // FileSystemUploadType.MULTIPART
    fieldName,
    mimeType: guessMimeType(uri, mediaType),
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Upload failed (${result.status}): ${result.body}`);
  }

  return JSON.parse(result.body);
}

export const uploadApi = {
  uploadImage: async (imageUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/image", imageUri, "image");
  },

  uploadVideo: async (videoUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/video", videoUri, "video");
  },

  // Same native upload path as post images — fetch + FormData failed to
  // send the picked photo from an iPhone, so profile pictures never uploaded.
  uploadProfileImage: async (imageUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/profile", imageUri, "image");
  },

  uploadCoverImage: async (imageUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/cover", imageUri, "image");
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
