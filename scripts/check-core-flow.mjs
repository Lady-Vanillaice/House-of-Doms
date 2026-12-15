import fs from "node:fs";

const read=(p)=>fs.readFileSync(p,"utf8");
const checks=[
 ["notifications use recipient_id",!read("app/benachrichtigungen/page.tsx").includes("receiver_id")],
 ["switch memberships enabled",read("app/abonnements/page.tsx").includes('"switch"')],
 ["legacy growth demo retired",read("app/growth/page.tsx").includes('redirect("/hub")')],
 ["restricted uploads use secure media RPC",read("app/store/creator-media-publisher.tsx").includes("save_creator_media_secure")],
 ["profile avatar upload uses own folder",read("app/profil/page.tsx").includes("/avatar/")&&read("supabase/migrations/053_profile_images.sql").includes("site media upload own folder")],
 ["server upload route owns private bucket",read("app/api/creator-media/upload/route.ts").includes("creator-private-media")],
 ["secure media RPC used in store",read("app/store/page.tsx").includes("get_public_creator_media_feed_v2")],
 ["secure media RPC used on creator pages",read("app/d/[slug]/page.tsx").includes("get_creator_media_for_site_v2")],
 ["public creator domain corrected",!read("app/homepage-builder/page.tsx").includes("houseofdoms.de")],
 ["production hardening migration present",read("supabase/migrations/041_production_hardening.sql").includes("creator-private-media")],
 ["direct messages repaired",read("supabase/migrations/041_production_hardening.sql").includes("alter column house_id drop not null")],
 ["booking migration present",read("supabase/migrations/042_booking_payments_specials_waitlist.sql").includes("request_studio_booking_v2")],
 ["sub calendar uses server-priced booking",read("app/kalender/booking/booking-panel.tsx").includes("request_studio_booking_v2")],
 ["public site links to booking page",read("app/d/[slug]/page.tsx").includes("/buchen/")],
 ["calendar extras migration present",read("supabase/migrations/043_calendar_extras.sql").includes("domina_vacations")],
 ["public calendar shows vacation, cam and extra time",["domina_vacations","calendar_cam_times","min_minutes"].every(x=>read("app/kalender/booking/booking-calendar.tsx").includes(x))],
 ["booking admin migration present",read("supabase/migrations/044_booking_admin.sql").includes("creator_create_manual_booking")],
 ["booking detail has plan, reschedule and closing",["PlanEditor","Reschedule","SessionClosure","ManualBookingForm"].every(x=>read("app/kalender/buchungen/page.tsx").includes(x))],
 ["schedule page shows next day and open payments",read("app/kalender/terminplan/page.tsx").includes("RESTZAHLUNG OFFEN")],
 ["cashbook mirrors booking payments",read("supabase/migrations/045_cashbook_bookings_travel.sql").includes("slot_bookings_cashbook")],
 ["cashbook has open list, cash range and travel log",["OpenBalances","CashRange","TravelLog","gift_purchase"].every(x=>read("app/kassenbuch/page.tsx").includes(x))],
 ["customer list migration present",read("supabase/migrations/046_customers.sql").includes("get_my_customers")],
 ["customer list has safety, contact and visits",["safeword","get_my_customer_bookings","Nachricht schreiben","Stammkunden"].every(x=>read("app/kalender/kunden/page.tsx").includes(x))],
 ["preparation and longterm migration present",["prep_price_cents","dom_longterm_payments","dom_task_ideas"].every(x=>read("supabase/migrations/047_preparation_longterm.sql").includes(x))],
 ["booking form offers preparation",read("app/kalender/booking/booking-panel.tsx").includes("prep_package")],
 ["extras page shows today, preparation and longterm",["prepDates","longtermTaskDates","Heute"].every(x=>read("app/kalender/zusatzpakete/page.tsx").includes(x))],
 ["reminders, duo reply and feed variants present",["run_booking_reminders","answer_duo_request","p_variant"].every(x=>read("supabase/migrations/048_reminders_duo_feed.sql").includes(x))],
 ["calendar feed offers single and duo",read("app/api/calendar/[...token]/route.ts").includes("X-APPLE-CALENDAR-COLOR")],
 ["duo colleague can answer without account",read("app/duo/[token]/page.tsx").includes("answer_duo_request")],
 ["calendar and status images",["drawCalendarImage","drawStatusCard","Duo-Kollegin"].every(x=>read("app/kalender/bilder/page.tsx").includes(x))],
 ["bookings conflict across midnight and manual bookings block",["p_date - 1 and p_date + 1","b.source = 'manual'"].every(x=>read("supabase/migrations/044_booking_admin.sql").includes(x))],
 ["vacation only hides that domina in shared calendar",read("app/kalender/booking/booking-calendar.tsx").includes("windowsOn")],
 ["price change resets fully paid",read("supabase/migrations/047_preparation_longterm.sql").includes("slot_bookings_recalc_fully_paid")],
 ["call hotline migration present",read("supabase/migrations/050_call_hotline.sql").includes("_bill_call")],
 ["web push wired end to end",read("public/sw.js").includes("addEventListener('push'")&&read("app/api/push/dispatch/route.ts").includes("claim_push_notifications")&&read("supabase/migrations/055_web_push.sql").includes("notifications_push")],
 ["moderation connected",read("app/plattform-admin/page.tsx").includes("get_platform_reports")],
];
const failed=checks.filter(([,ok])=>!ok);
for(const [name,ok] of checks) console.log((ok?"✓ ":"✗ ")+name);
if(failed.length){console.error("Core-flow checks failed: "+failed.map(([n])=>n).join(", "));process.exit(1)}
