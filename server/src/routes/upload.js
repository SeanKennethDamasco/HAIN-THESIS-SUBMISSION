import { Router } from "express";
import multer from "multer";
import cloudinary from "../config/cloudinary.js";
import { authMiddleware } from "../middleware/auth.js";

const router = Router();

// Configure multer for memory storage (files stored in buffer)
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB max file size
  },
  fileFilter: (req, file, cb) => {
    // Accept images and videos
    if (file.mimetype.startsWith("image/") || file.mimetype.startsWith("video/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image and video files are allowed"), false);
    }
  },
});

// Helper function to upload to Cloudinary
const uploadToCloudinary = (buffer, options) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      }
    );
    uploadStream.end(buffer);
  });
};

// POST /upload/image - Upload a single image
router.post("/image", authMiddleware, upload.single("file"), async (req, res) => {
  try {
    console.log("Upload request received");
    console.log("File:", req.file ? { name: req.file.originalname, size: req.file.size, type: req.file.mimetype } : "No file");

    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    console.log("Uploading to Cloudinary...");
    const result = await uploadToCloudinary(req.file.buffer, {
      folder: "hain/posts",
      resource_type: "image",
      transformation: [
        { width: 1080, height: 1080, crop: "limit" }, // Max dimensions
        { quality: "auto" }, // Auto quality optimization
        { fetch_format: "auto" }, // Auto format (webp, etc.)
      ],
    });

    console.log("Cloudinary upload success:", result.secure_url);

    res.json({
      url: result.secure_url,
      public_id: result.public_id,
      width: result.width,
      height: result.height,
    });
  } catch (error) {
    console.error("Image upload error:", error);
    res.status(500).json({ error: "Failed to upload image", details: error.message });
  }
});

// POST /upload/video - Upload a single video
router.post("/video", authMiddleware, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const result = await uploadToCloudinary(req.file.buffer, {
      folder: "hain/videos",
      resource_type: "video",
      transformation: [
        { width: 720, crop: "limit" }, // Max width 720p
        { quality: "auto" },
      ],
    });

    res.json({
      url: result.secure_url,
      public_id: result.public_id,
      duration: result.duration,
      width: result.width,
      height: result.height,
    });
  } catch (error) {
    console.error("Video upload error:", error);
    res.status(500).json({ error: "Failed to upload video" });
  }
});

// POST /upload/profile - Upload profile image (smaller, circular crop friendly)
router.post("/profile", authMiddleware, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const result = await uploadToCloudinary(req.file.buffer, {
      folder: "hain/profiles",
      resource_type: "image",
      transformation: [
        { width: 400, height: 400, crop: "fill", gravity: "face" }, // Square, face-focused
        { quality: "auto" },
        { fetch_format: "auto" },
      ],
    });

    res.json({
      url: result.secure_url,
      public_id: result.public_id,
    });
  } catch (error) {
    console.error("Profile upload error:", error);
    res.status(500).json({ error: "Failed to upload profile image" });
  }
});

// POST /upload/cover - Upload a profile cover photo (wide 3:1 banner)
router.post("/cover", authMiddleware, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const result = await uploadToCloudinary(req.file.buffer, {
      folder: "hain/covers",
      resource_type: "image",
      transformation: [
        { width: 1500, height: 500, crop: "fill", gravity: "auto" },
        { quality: "auto" },
        { fetch_format: "auto" },
      ],
    });

    res.json({
      url: result.secure_url,
      public_id: result.public_id,
    });
  } catch (error) {
    console.error("Cover upload error:", error);
    res.status(500).json({ error: "Failed to upload cover photo" });
  }
});

// DELETE /upload/:public_id - Delete an uploaded file
router.delete("/:public_id", authMiddleware, async (req, res) => {
  try {
    const { public_id } = req.params;
    const { resource_type = "image" } = req.query;

    await cloudinary.uploader.destroy(public_id, { resource_type });

    res.json({ success: true });
  } catch (error) {
    console.error("Delete upload error:", error);
    res.status(500).json({ error: "Failed to delete file" });
  }
});

export default router;
