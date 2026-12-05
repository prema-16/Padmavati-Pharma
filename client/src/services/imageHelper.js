import { BASE_URL } from "./api";

// Handles Cloudinary full URLs, data URIs, and local /uploads/ paths across proxy or split origins
export const imgUrl = (image) => {
  if (!image || typeof image !== "string") return null;
  const trimmed = image.trim();
  if (!trimmed) return null;

  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }

  // Normalize Windows paths / legacy "public/uploads/..." into "/uploads/<file>"
  let normalized = trimmed.replace(/\\/g, "/");
  normalized = normalized.replace(/^\/?public\/uploads\//i, "/uploads/");
  if (!normalized.startsWith("/")) {
    normalized = normalized.startsWith("uploads/") ? `/${normalized}` : `/uploads/${normalized}`;
  }

  if (BASE_URL.startsWith("http://") || BASE_URL.startsWith("https://")) {
    const origin = BASE_URL.replace(/\/api\/?$/i, "");
    return `${origin}${normalized}`;
  }

  return normalized;
};
