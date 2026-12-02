// Vercel refuses a request body over 4.5 MB (HTTP 413, before our code runs), so the limits stay under it.
// Shared by the server checks and the browser checks, so people see a clear message instead of a failed upload.
export const MAX_IMAGE_MB = 4; // a photo or logo
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;
export const MAX_ATTACHMENT_MB = 4; // one leave file
export const MAX_ATTACHMENT_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024;
export const MAX_ATTACHMENTS_TOTAL_MB = 4; // all the files of one request together (they travel in one request)
export const MAX_ATTACHMENTS_TOTAL_BYTES = MAX_ATTACHMENTS_TOTAL_MB * 1024 * 1024;
export const MAX_ATTACHMENTS = 5;
