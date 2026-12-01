HireVP Portal - Add VP / Edit VP
================================

FILES (5)
   lib\data.ts                                  (changed: VP records now include status)
   app\admin\(protected)\vps\page.tsx           (changed: "+ Add new VP" button)
   app\admin\(protected)\vps\[id]\page.tsx      (changed: Edit button works, status badge)
   app\admin\(protected)\vps\vp-actions.ts      (new: saves the VP)
   app\admin\(protected)\vps\vp-modal.tsx       (new: the Add / Edit window)

HOW TO INSTALL
   1) Copy the "app" and "lib" folders into C:\Users\hirev\Projects\hirevp-portal
      and choose "Replace the files in the destination".
   2) No database change needed (uses the columns from migration 3).
   3) npm run dev

WHAT IT DOES
   Add VP:  Virtual professionals tab -> "+ Add new VP" (opens the VP's profile after saving)
   Edit VP: open a VP -> Edit (name, email, WhatsApp number, time zone, shift, work days, status)

RULES
   - Email is required and must be unique.
   - Phone: + and country code, e.g. +639171234567 (spaces and dashes are removed automatically).
   - Shift: set both start and end, or leave both empty. End earlier than start = crosses midnight.
   - Shift times are in the VP's OWN time zone.
   - Paused / offboarded VPs disappear from the list (open them by their link to set them back to Active).
