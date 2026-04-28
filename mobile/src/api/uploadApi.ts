import ApiClient from "./client";

export interface UploadResponse {
  url: string;
  public_id: string;
  width?: number;
  height?: number;
  duration?: number;
}

export const uploadApi = {
  /**
   * Upload an image for posts
   */
  uploadImage: async (imageUri: string): Promise<UploadResponse> => {
    const formData = new FormData();

    // Get filename and type from URI
    const filename = imageUri.split("/").pop() || "photo.jpg";
    const match = /\.(\w+)$/.exec(filename);
    const type = match ? `image/${match[1]}` : "image/jpeg";

    formData.append("file", {
      uri: imageUri,
      name: filename,
      type,
    } as any);

    const response = await ApiClient.post<UploadResponse>("/upload/image", formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
      timeout: 120000,
    });

    return response.data;
  },

  /**
   * Upload a video
   */
  uploadVideo: async (videoUri: string): Promise<UploadResponse> => {
    const formData = new FormData();

    const filename = videoUri.split("/").pop() || "video.mp4";
    const match = /\.(\w+)$/.exec(filename);
    const type = match ? `video/${match[1]}` : "video/mp4";

    formData.append("file", {
      uri: videoUri,
      name: filename,
      type,
    } as any);

    const response = await ApiClient.post<UploadResponse>("/upload/video", formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
      timeout: 180000,
    });

    return response.data;
  },

  /**
   * Upload a profile image
   */
  uploadProfileImage: async (imageUri: string): Promise<UploadResponse> => {
    const formData = new FormData();

    const filename = imageUri.split("/").pop() || "profile.jpg";
    const match = /\.(\w+)$/.exec(filename);
    const type = match ? `image/${match[1]}` : "image/jpeg";

    formData.append("file", {
      uri: imageUri,
      name: filename,
      type,
    } as any);

    const response = await ApiClient.post<UploadResponse>("/upload/profile", formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });

    return response.data;
  },

  /**
   * Delete an uploaded file
   */
  deleteUpload: async (publicId: string, resourceType: "image" | "video" = "image"): Promise<void> => {
    await ApiClient.delete(`/upload/${encodeURIComponent(publicId)}`, {
      params: { resource_type: resourceType },
    });
  },
};

export default uploadApi;
