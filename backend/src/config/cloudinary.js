import { v2 as cloudinary } from 'cloudinary';
import crypto from 'crypto';
import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');

export const isCloudinaryConfigured = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

/**
 * Upload a multer file buffer to Cloudinary when configured, or fall back to local disk under /api/uploads.
 */
export const uploadBuffer = async (file, options = {}) => {
  if (isCloudinaryConfigured()) {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(options, (error, result) => {
        if (error) return reject(error);
        resolve(result);
      });
      uploadStream.end(file.buffer);
    });
  }

  const safeFolder = (options.folder || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
  const rawExt = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '');
  const filename = `${crypto.randomUUID()}${rawExt}`;
  const targetDir = path.join(UPLOADS_ROOT, safeFolder);

  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(path.join(targetDir, filename), file.buffer);

  return { secure_url: `/api/uploads/${safeFolder}/${filename}` };
};

export default cloudinary;
