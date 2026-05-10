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
  const ext = uri.split(".").pop()?.toLowerCase() ?? "";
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

  const formData = new FormData();
  formData.append(fieldName, {
    uri,
    name: `upload.${uri.split(".").pop() ?? (mediaType === "video" ? "mp4" : "jpg")}`,
    type: guessMimeType(uri, mediaType),
  } as any);

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Upload failed (${response.status}): ${body}`);
  }

  return response.json();
}

export const uploadApi = {
  uploadImage: async (imageUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/image", imageUri, "image");
  },

  uploadVideo: async (videoUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/video", videoUri, "video");
  },

  uploadProfileImage: async (imageUri: string): Promise<UploadResponse> => {
    return uploadFile("/upload/profile", imageUri, "image");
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
