// Accepts `hello@example.com` or `HeartLink <hello@example.com>`.
export function readSender(from) {
  const [, name, email] = /^(.*?)\s*<([^>]+)>$/.exec(from) ?? [null, '', from];
  return { name: name.replaceAll('"', '').trim() || 'HeartLink', email: email.trim() };
}

export function createMailer(config) {
  return async (to, code, purpose = 'verify') => {
    const ending = 'It expires in 10 minutes. If you did not ask for it, ignore this email.';
    const [subject, text] = {
      verify: ['Your HeartLink code', `Your code is ${code}. ${ending}`],
      reset: ['Reset your HeartLink password', `Your password reset code is ${code}. ${ending}`],
    }[purpose];
    if (!config.brevoKey) {
      // Real members' codes must never reach the logs, so this is only for local work with no database.
      if (config.mongoUri) throw new Error('Email is off');
      return console.log(`DEV ONLY code: ${code}`);
    }
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': config.brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: readSender(config.emailFrom), to: [{ email: to }], subject, textContent: text }),
    });
    if (!res.ok) throw new Error(`Email failed with status ${res.status}`);
  };
}
