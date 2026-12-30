import { escapeHtml } from './views.js';

const COPY = {
  signin: { subject: 'Your Multiport sign-in link', title: 'Sign in to Multiport', intro: 'Press the button to finish signing in.', button: 'Sign in' },
  signup: { subject: 'Confirm your email for Multiport', title: 'Confirm your email', intro: 'Press the button to finish creating your account.', button: 'Confirm email' },
};

// The logo's three bars as coloured cells: no image, which spam filters weigh against short emails.
const BARS = `<table role="presentation" cellpadding="0" cellspacing="0"><tr>${[[12, '#3ddc5c'], [21, '#f7e64c'], [28, '#3730d1']]
  .map(([h, c], i) => `<td valign="bottom" style="padding-left:${i ? 3 : 0}px"><div style="width:7px;height:${h}px;border-radius:4px;background:${c};font-size:0;line-height:0">&nbsp;</div></td>`).join('')}</tr></table>`;

// Email apps ignore stylesheets and SVG, so this uses tables and inline styles.
export function linkEmail(kind, link) {
  const { subject, title, intro, button } = COPY[kind];
  const url = escapeHtml(link);
  const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  return {
    subject,
    text: `${title}\n\n${intro}\n\n${link}\n\nThe link expires in 15 minutes and works once. If you didn't ask for it, ignore this email.`,
    html: `<!doctype html><html><body style="margin:0;padding:0;background:#eef3fb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3fb;padding:32px 12px;${font}"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="height:8px;background:#0071e3;background-image:linear-gradient(90deg,#0071e3,#00c896,#3730d1);font-size:0">&nbsp;</td></tr>
<tr><td style="padding:32px 36px 36px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:10px">${BARS}</td>
<td style="font-size:19px;font-weight:700;color:#0f172a">Multiport</td></tr></table>
<h1 style="margin:24px 0 8px;font-size:26px;line-height:1.25;color:#0f172a">${title}</h1>
<p style="margin:0 0 28px;font-size:16px;line-height:1.5;color:#475569">${intro}</p>
<a href="${url}" style="display:inline-block;background:#0071e3;color:#ffffff;text-decoration:none;font-size:16px;font-weight:700;padding:14px 34px;border-radius:999px">${button}</a>
<p style="margin:28px 0 0;font-size:13px;line-height:1.5;color:#64748b">The link expires in 15 minutes and works once. If the button doesn’t work, copy this address:<br><a href="${url}" style="color:#0071e3;word-break:break-all">${url}</a></p>
</td></tr></table>
<p style="margin:20px 0 0;font-size:12px;color:#64748b">If you didn’t ask for this, you can ignore this email.<br>© Multiport · <a href="https://multiportllc.com" style="color:#64748b">multiportllc.com</a></p>
</td></tr></table></body></html>`,
  };
}

export async function sendLink(env, to, kind, link) {
  // RESEND_URL is only set by the tests.
  const res = await fetch(env.RESEND_URL || 'https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: 'Multiport <noreply@multiportllc.com>', to: [to], ...linkEmail(kind, link) }),
  });
  if (!res.ok) console.error('Email not sent', res.status);
  return res.ok;
}
