# Change 10 (no database change)
- Instant search on the VP and Client lists: the browser filters while you type (no server trip). URL keeps ?q= and ?page=.
- Faster loading: the VP list reads its 4 tables at the same time; the admin layout checks the admin and the bell count at the same time.
- Upload limits (item 14): next.config.ts serverActions.bodySizeLimit 4.5mb (default was 1 MB, which blocked photos); photos max 4 MB, leave files max 4 MB each and 4 MB in total; clear messages in the browser before upload.
- Loading skeletons (loading.tsx) and error pages with "Try again" (error.tsx) for admin, VP and client pages.
