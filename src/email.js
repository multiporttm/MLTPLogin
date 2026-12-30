export async function sendCode(env, to, code) {
  // RESEND_URL is only set by the tests.
  const res = await fetch(env.RESEND_URL || 'https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: 'Multiport <noreply@multiportllc.com>',
      to: [to],
      subject: `${code} is your Multiport verification code`,
      text: `Your Multiport verification code is ${code}. It expires in 10 minutes.\n\nIf you didn't request it, ignore this email.`,
    }),
  });
  if (!res.ok) console.error('Email not sent', res.status);
  return res.ok;
}
