// Default notification wording. Organizations can override any of these in Notifications > Templates.
export const TEMPLATES = {
  booking_confirmed: { label: 'Booking confirmed (to customer)', title: 'Booking confirmed', body: '{{service}} with {{staff}}: {{when}}' },
  booking_pending: { label: 'Request received (to customer)', title: 'Request received', body: '{{service}} with {{staff}}: {{when}}. The team will confirm it soon.' },
  booking_new: { label: 'New booking (to team)', title: 'New booking', body: '{{customer}} booked {{service}} on {{when}}' },
  booking_approval: { label: 'Needs approval (to team)', title: 'Booking needs approval', body: '{{customer}} requested {{service}} on {{when}}' },
  status_changed: { label: 'Status changed', title: 'Booking {{status}}', body: '{{service}} on {{when}}' },
  rescheduled: { label: 'Rescheduled', title: 'Appointment rescheduled', body: '{{service}} moved to {{when}}' },
  reminder: { label: 'Reminder before the visit', title: 'Reminder: appointment coming up', body: '{{service}} with {{staff}} at {{when}}' },
  followup: { label: 'Follow-up after the visit', title: 'How was {{service}}?', body: 'Thanks for visiting {{org}}. Please tell us how it went by leaving a review.' },
  waitlist_open: { label: 'Waitlist: a time opened up', title: 'A time just opened up', body: 'A slot is free on {{date}}. Book it before someone else does.' },
};
export const VARIABLES = ['service', 'staff', 'when', 'customer', 'org', 'status', 'date'];
export function render(org, key, vars) {
  const t = { ...TEMPLATES[key], ...(org?.templates?.[key] || {}) };
  const fill = (s) => String(s).replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
  return { title: fill(t.title), body: fill(t.body) };
}
